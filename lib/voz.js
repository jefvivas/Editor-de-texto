// Voz natural offline (Piper): baixa o programa e as vozes uma vez e lê sem internet.
// Programa: https://github.com/rhasspy/piper (MIT). Vozes pt-BR: CC0 (Cadu, Faber, Jeff).
const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const { spawn } = require('child_process');

const PROGRAMA_URL = 'https://github.com/rhasspy/piper/releases/download/2023.11.14-2/piper_windows_amd64.zip';
const HF = 'https://huggingface.co/rhasspy/piper-voices/resolve/main/';

const VOZES = [
  { id: 'pt_BR-faber-medium', nome: 'Faber', desc: 'masculina, português do Brasil', caminho: 'pt/pt_BR/faber/medium/pt_BR-faber-medium' },
  { id: 'pt_BR-cadu-medium', nome: 'Cadu', desc: 'masculina, português do Brasil', caminho: 'pt/pt_BR/cadu/medium/pt_BR-cadu-medium' },
  { id: 'pt_BR-jeff-medium', nome: 'Jeff', desc: 'masculina, português do Brasil', caminho: 'pt/pt_BR/jeff/medium/pt_BR-jeff-medium' },
];

const base = () => path.join(app.getPath('userData'), 'voz-natural');
const exe = () => path.join(base(), 'piper', 'piper.exe');
const modelo = (id) => path.join(base(), 'vozes', `${id}.onnx`);
const existe = (f) => { try { return fs.statSync(f).size > 0; } catch { return false; } };

function status() {
  return {
    programa: existe(exe()),
    vozes: VOZES.map((v) => ({ id: v.id, nome: v.nome, desc: v.desc, instalada: existe(modelo(v.id)) && existe(modelo(v.id) + '.json') })),
  };
}

/** Baixa um arquivo mostrando o progresso; grava em .part e só renomeia no fim. */
async function baixarArquivo(url, destino, onBytes) {
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`Falha ao baixar (${res.status})`);
  await fsp.mkdir(path.dirname(destino), { recursive: true });
  const tmp = destino + '.part';
  const out = fs.createWriteStream(tmp);
  const reader = res.body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!out.write(Buffer.from(value))) await new Promise((r) => out.once('drain', r));
      onBytes(value.length);
    }
  } finally {
    await new Promise((r) => out.end(r));
  }
  await fsp.rename(tmp, destino);
}

async function tamanho(url) {
  try {
    const r = await fetch(url, { method: 'HEAD', redirect: 'follow' });
    return Number(r.headers.get('content-length')) || 0;
  } catch { return 0; }
}

/** Instala o programa (se faltar) e a voz escolhida. `progresso({ etapa, pct })`. */
async function baixar(id, progresso) {
  const v = VOZES.find((x) => x.id === id);
  if (!v) throw new Error('Voz desconhecida');
  const tarefas = [];
  if (!existe(exe())) tarefas.push({ url: PROGRAMA_URL, destino: path.join(os.tmpdir(), `piper-${Date.now()}.zip`), zip: true, etapa: 'programa de voz' });
  if (!existe(modelo(id))) tarefas.push({ url: HF + v.caminho + '.onnx', destino: modelo(id), etapa: `voz ${v.nome}` });
  tarefas.push({ url: HF + v.caminho + '.onnx.json', destino: modelo(id) + '.json', etapa: `voz ${v.nome}`, json: true });

  const tamanhos = await Promise.all(tarefas.map((t) => tamanho(t.url)));
  const total = tamanhos.reduce((a, b) => a + b, 0) || 1;
  let recebido = 0;
  let ultimo = -1;
  for (const t of tarefas) {
    await baixarArquivo(t.url, t.destino, (n) => {
      recebido += n;
      const pct = Math.min(99, Math.round((recebido / total) * 100));
      if (pct !== ultimo) { ultimo = pct; progresso({ etapa: t.etapa, pct }); }
    });
    if (t.zip) {
      progresso({ etapa: 'instalando', pct: Math.round((recebido / total) * 100) });
      const JSZip = require('jszip');
      const zip = await JSZip.loadAsync(await fsp.readFile(t.destino));
      for (const [nome, entrada] of Object.entries(zip.files)) {
        const alvo = path.join(base(), nome);
        if (!alvo.startsWith(base())) continue; // nada fora da pasta
        if (entrada.dir) { await fsp.mkdir(alvo, { recursive: true }); continue; }
        await fsp.mkdir(path.dirname(alvo), { recursive: true });
        await fsp.writeFile(alvo, await entrada.async('nodebuffer'));
      }
      await fsp.rm(t.destino, { force: true });
    }
    if (t.json) {
      // As vozes novas trazem 5 ditongos do inglês ("aɪ", "oʊ"…) que o programa de 2023 não aceita.
      // O português não usa esses símbolos, então eles podem sair sem mudar a pronúncia.
      const j = JSON.parse(await fsp.readFile(t.destino, 'utf8'));
      for (const k of Object.keys(j.phoneme_id_map || {})) if ([...k].length > 1) delete j.phoneme_id_map[k];
      await fsp.writeFile(t.destino, JSON.stringify(j));
    }
  }
  progresso({ etapa: 'pronto', pct: 100 });
  return status();
}

// ---------- leitura: um processo por voz, aberto enquanto o programa roda ----------
const motores = new Map(); // id -> { proc, fila, buf }
let contador = 0;
const pastaAudio = () => path.join(os.tmpdir(), 'escrivaninha-voz');

function motor(id) {
  let m = motores.get(id);
  if (m && !m.proc.killed && m.proc.exitCode == null) return m;
  for (const [outro, mm] of motores) if (outro !== id) { mm.proc.kill(); motores.delete(outro); } // uma voz por vez
  fs.mkdirSync(pastaAudio(), { recursive: true });
  const proc = spawn(exe(), ['--model', modelo(id), '--json-input', '--output_dir', pastaAudio(), '--sentence_silence', '0.15'], {
    stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true,
  });
  m = { proc, fila: [], buf: '', erro: '' };
  proc.stdout.on('data', (d) => {
    m.buf += d;
    let i;
    while ((i = m.buf.indexOf('\n')) >= 0) {
      m.buf = m.buf.slice(i + 1);
      const p = m.fila.shift();
      if (p) fsp.readFile(p.arquivo).then((wav) => { fsp.rm(p.arquivo, { force: true }).catch(() => {}); p.resolve(wav); }, p.reject);
    }
  });
  proc.stderr.on('data', (d) => { const s = String(d); if (/error/i.test(s)) m.erro = s.trim().slice(-300); });
  proc.on('exit', () => {
    for (const p of m.fila) p.reject(new Error(m.erro || 'O programa de voz fechou.'));
    m.fila = [];
    motores.delete(id);
  });
  motores.set(id, m);
  return m;
}

/** Gera o áudio (WAV) de uma frase. */
function falar(id, texto) {
  if (!existe(exe()) || !existe(modelo(id))) return Promise.reject(new Error('Voz não instalada'));
  const m = motor(id);
  return new Promise((resolve, reject) => {
    const arquivo = path.join(pastaAudio(), `f${process.pid}-${++contador}.wav`);
    m.fila.push({ arquivo, resolve, reject });
    m.proc.stdin.write(JSON.stringify({ text: texto.replace(/\s+/g, ' ').trim(), output_file: arquivo }) + '\n');
  });
}

async function apagar(id) {
  const m = motores.get(id);
  if (m) m.proc.kill();
  await fsp.rm(modelo(id), { force: true });
  await fsp.rm(modelo(id) + '.json', { force: true });
  return status();
}

function encerrar() {
  for (const m of motores.values()) m.proc.kill();
  motores.clear();
  fsp.rm(pastaAudio(), { recursive: true, force: true }).catch(() => {});
}

module.exports = { status, baixar, falar, apagar, encerrar, VOZES };

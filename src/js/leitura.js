// Ler em voz alta: lê o texto frase por frase, destacando a frase.
// Duas vozes possíveis: a voz natural offline (Piper) ou as vozes do Windows.
import { h, textBlocks, rangeFor } from './util.js';
import { S, on, emit, walkGen, docWords, findNode } from './store.js';
import { icon, toast, modal, confirmar } from './ui.js';

const FRASE = /[^.!?…]+(?:[.!?…]+["”’»)]*|$)/gu;
const st = {
  ativo: false, // tocador aberto
  tocando: false,
  itens: [],
  idx: 0,
  editor: null,
  docId: null,
  seq: 0, // muda a cada frase/parada: respostas atrasadas são ignoradas
  audio: null,
  escolha: '', // 'piper:<id>' ou 'win:<nome>'
  piper: { programa: false, vozes: [] },
  baixando: null, // { id, pct, etapa }
  carregando: false,
  velocidade: 1,
  continuar: true,
  volume: 1,
  avancando: false,
};
const cache = new Map(); // `${voz}|${texto}` -> Promise<url>
let bar;
let getEditor;

export function initLeitura(barEl, editorGetter) {
  bar = barEl;
  getEditor = editorGetter;
  Promise.all([api.prefs.get(), api.voz.status()]).then(([p, s]) => {
    st.velocidade = p.leituraVelocidade || 1;
    st.continuar = p.leituraContinuar !== false;
    st.piper = s;
    st.escolha = p.leituraEscolha || '';
    if (!st.escolha) {
      const instalada = s.vozes.find((v) => v.instalada);
      st.escolha = instalada ? `piper:${instalada.id}` : `win:${p.leituraVoz || ''}`;
    }
  });
  api.voz.onProgresso((p) => { st.baixando = p.etapa === 'pronto' ? null : p; render(); });
  speechSynthesis.addEventListener?.('voiceschanged', () => { if (st.ativo) render(); });
  on('doc-open', ({ editor }) => {
    if (editor.lado || !st.ativo || st.avancando) return;
    parar();
    st.itens = [];
    render();
  });
  // clicar numa frase enquanto lê: pula para ela
  document.addEventListener('click', (e) => {
    if (!st.ativo || !st.editor || !st.editor.page.contains(e.target)) return;
    setTimeout(() => {
      const i = indiceNoCursor();
      if (i >= 0 && i !== st.idx) { st.idx = i; if (st.tocando) falar(); else destacar(); render(); }
    }, 0);
  });
}

// ---------- vozes ----------
export function vozes() {
  const all = speechSynthesis.getVoices();
  const pt = all.filter((v) => /^pt/i.test(v.lang));
  const br = pt.filter((v) => /BR/i.test(v.lang));
  return { all, pt: [...br, ...pt.filter((v) => !br.includes(v))] };
}

const usandoPiper = () => st.escolha.startsWith('piper:') && st.piper.vozes.some((v) => v.instalada && `piper:${v.id}` === st.escolha);
const piperId = () => st.escolha.slice(6);

function vozWindows() {
  const { all, pt } = vozes();
  const nome = st.escolha.startsWith('win:') ? st.escolha.slice(4) : '';
  return all.find((v) => v.name === nome) || pt[0] || null;
}

// ---------- frases ----------
/** Junta as frases do texto aberto, com as posições na página. */
export function coletar(editor) {
  const itens = [];
  for (const b of textBlocks(editor.page)) {
    FRASE.lastIndex = 0;
    for (const m of b.text.matchAll(FRASE)) {
      const raw = m[0];
      if (!/[\p{L}\p{N}]/u.test(raw)) continue;
      const lead = raw.length - raw.trimStart().length;
      const r = rangeFor(b, m.index + lead, m.index + raw.trimEnd().length);
      const last = itens.at(-1);
      // "— Você viu? — perguntou Ana." é uma frase só: junta o comentário do narrador
      if (last && last.b === b && /^[—–-]\s*\p{Ll}/u.test(raw.trimStart())) {
        last.r.setEnd(r.endContainer, r.endOffset);
        last.texto += ' ' + raw.trim();
        continue;
      }
      itens.push({ r, texto: raw.trim(), b });
    }
  }
  st.editor = editor;
  st.docId = editor.docId;
  st.itens = itens;
  return itens;
}

/** Texto como deve ser falado: travessões viram pausas, horas viram palavras. */
export function falado(t) {
  return t
    .replace(/^[—–-]\s*/, '')
    .replace(/\s[—–]\s?/g, ', ')
    .replace(/[“”«»"]/g, '')
    .replace(/\*\s*\*\s*\*/g, '')
    .replace(/\b(\d{1,2})h(\d{2})\b/g, (_, hh, mm) => (Number(mm) ? `${Number(hh)} e ${Number(mm)}` : `${Number(hh)} horas`))
    .replace(/\b(\d{1,2})h\b/g, (_, hh) => `${Number(hh)} ${Number(hh) === 1 ? 'hora' : 'horas'}`);
}

function indiceNoCursor() {
  const s = getSelection();
  if (!s.rangeCount || !st.editor?.page.contains(s.anchorNode)) return -1;
  for (let i = 0; i < st.itens.length; i++) {
    try { if (st.itens[i].r.comparePoint(s.anchorNode, s.anchorOffset) <= 0) return i; } catch { /* nó removido */ }
  }
  return st.itens.length - 1;
}

function destacar() {
  const it = st.itens[st.idx];
  if (!it) { CSS.highlights.delete('leitura'); return; }
  CSS.highlights.set('leitura', new Highlight(it.r));
  const sc = st.editor.scroller;
  const rect = it.r.getBoundingClientRect();
  const sr = sc.getBoundingClientRect();
  if (rect.top < sr.top + 60 || rect.bottom > sr.bottom - 140) {
    sc.scrollBy({ top: rect.top - sr.top - sr.height * 0.35, behavior: 'smooth' });
  }
}

// ---------- voz natural: áudio de cada frase, preparado com antecedência ----------
function audioDe(i) {
  const it = st.itens[i];
  if (!it) return null;
  const id = piperId();
  const chave = `${id}|${falado(it.texto)}`;
  if (!cache.has(chave)) {
    cache.set(chave, api.voz.falar(id, falado(it.texto)).then((wav) => URL.createObjectURL(new Blob([wav], { type: 'audio/wav' }))));
    if (cache.size > 40) {
      const [velha, p] = cache.entries().next().value;
      cache.delete(velha);
      p.then((u) => URL.revokeObjectURL(u)).catch(() => {});
    }
  }
  return cache.get(chave);
}

function pararSom() {
  speechSynthesis.cancel();
  if (st.audio) { st.audio.onended = null; st.audio.pause(); st.audio = null; }
}

function falar() {
  pararSom();
  const it = st.itens[st.idx];
  if (!it) { fimDoTexto(); return; }
  destacar();
  const token = ++st.seq;
  const proxima = () => {
    if (token !== st.seq || !st.tocando) return;
    st.idx++;
    render();
    falar();
  };
  emit('leitura-frase', st.idx);

  if (usandoPiper()) {
    st.carregando = true;
    render();
    audioDe(st.idx).then((url) => {
      if (token !== st.seq || !st.tocando) return;
      st.carregando = false;
      render();
      const a = new Audio(url);
      a.preservesPitch = true;
      a.playbackRate = st.velocidade;
      a.volume = st.volume;
      a.onended = proxima;
      a.onerror = proxima;
      st.audio = a;
      a.play().catch(proxima);
      // prepara as próximas enquanto esta toca
      audioDe(st.idx + 1)?.catch(() => {});
      audioDe(st.idx + 2)?.catch(() => {});
    }).catch((err) => {
      if (token !== st.seq) return;
      st.carregando = false;
      console.warn('voz natural:', err);
      toast('A voz natural falhou; usando a voz do Windows nesta leitura.', { tipo: 'err', tempo: 5000 });
      st.escolha = 'win:';
      falar();
    });
    return;
  }

  const u = new SpeechSynthesisUtterance(falado(it.texto));
  const voz = vozWindows();
  if (voz) { u.voice = voz; u.lang = voz.lang; } else u.lang = 'pt-BR';
  u.rate = st.velocidade;
  u.volume = st.volume;
  u.onend = proxima;
  u.onerror = (e) => { if (e.error === 'interrupted' || e.error === 'canceled') return; console.warn('leitura:', e.error); proxima(); };
  speechSynthesis.speak(u);
}

function fimDoTexto() {
  if (st.continuar) {
    const ids = [...walkGen(S.book.manuscrito)].map((x) => x.node).filter((n) => n.exportar !== false).map((n) => n.id);
    const i = ids.indexOf(st.docId);
    const next = ids.slice(i + 1).find((id) => docWords(id) > 0);
    if (next) {
      st.avancando = true;
      emit('open-doc', next);
      st.avancando = false;
      setTimeout(() => {
        coletar(getEditor());
        st.idx = 0;
        toast(`Lendo: ${findNode(next)?.node.titulo}`, { tempo: 1800 });
        render();
        falar();
      }, 150);
      return;
    }
  }
  parar();
  st.idx = 0;
  CSS.highlights.delete('leitura');
  render();
  toast('Fim da leitura.');
}

// ---------- controles ----------
export function tocar() {
  const ed = getEditor();
  if (!ed.docId) { toast('Abra um texto para ouvir.'); return; }
  if (!st.itens.length || st.docId !== ed.docId) {
    coletar(ed);
    const i = indiceNoCursor();
    st.idx = i >= 0 ? i : 0;
  }
  if (!st.itens.length) { toast('Este texto está vazio.'); return; }
  if (!usandoPiper() && !vozWindows() && !vozes().all.length) {
    toast('Nenhuma voz instalada. Baixe a voz natural no menu de vozes do tocador.', { tempo: 7000 });
  }
  st.tocando = true;
  render();
  falar();
}

export function parar() {
  st.seq++;
  st.tocando = false;
  st.carregando = false;
  pararSom();
  render();
}

function pular(d) {
  st.idx = Math.max(0, Math.min(st.itens.length - 1, st.idx + d));
  if (st.tocando) falar(); else destacar();
  render();
}

export function abrirLeitura() {
  st.ativo = true;
  bar.hidden = false;
  st.itens = []; // recomeça na frase do cursor
  tocar();
}

export function fecharLeitura() {
  parar();
  st.ativo = false;
  st.itens = [];
  CSS.highlights.delete('leitura');
  bar.hidden = true;
  document.getElementById('btn-ouvir')?.classList.remove('on');
}

export function alternar() {
  if (!st.ativo) { abrirLeitura(); return; }
  if (st.tocando) parar(); else tocar();
}

export function estadoLeitura() { return st; }

function escolher(valor) {
  st.escolha = valor;
  api.prefs.set({ leituraEscolha: valor });
  if (st.tocando) falar(); else render();
}

// ---------- baixar e gerenciar a voz natural ----------
export async function baixarVoz(id) {
  if (st.baixando) return false;
  st.baixando = { id, pct: 0, etapa: 'começando' };
  render();
  try {
    st.piper = await api.voz.baixar(id);
    st.baixando = null;
    escolher(`piper:${id}`);
    toast('Voz natural instalada. A partir de agora ela funciona sem internet.', { tempo: 5000 });
    return true;
  } catch (e) {
    st.baixando = null;
    render();
    toast('Não foi possível baixar a voz: ' + e.message + '. Confira a internet e tente de novo.', { tipo: 'err', tempo: 8000 });
    return false;
  }
}

export function gerenciarVozes() {
  modal({
    titulo: 'Voz natural',
    largura: 560,
    corpo: (body, close) => {
      const draw = async () => {
        st.piper = await api.voz.status();
        const precisaPrograma = !st.piper.programa;
        body.replaceChildren(
          h('p.small', 'Vozes neurais que soam bem mais naturais que as do Windows e funcionam ', h('b', 'sem internet'), '. Precisa de internet só para baixar, uma vez.'),
          h('p.small.muted', `Cada voz tem cerca de 63 MB${precisaPrograma ? ', e na primeira vez o programa de voz (22 MB) vem junto' : ''}. Por enquanto as vozes em português do Brasil disponíveis são masculinas.`),
          h('div.list', st.piper.vozes.map((v) => h('div.list-row',
            h('span.grow', h('b', v.nome), h('span.muted.small', ` — ${v.desc}`)),
            v.instalada
              ? [
                st.escolha === `piper:${v.id}` ? h('span.tp-tag', 'em uso') : h('button.btn.small', { onclick: () => { escolher(`piper:${v.id}`); draw(); } }, 'Usar'),
                h('button.icon-btn.small', {
                  title: 'Apagar esta voz do computador',
                  onclick: async () => {
                    if (!await confirmar('Apagar voz?', `A voz ${v.nome} será apagada do computador. Dá para baixar de novo depois.`, { okTexto: 'Apagar', perigo: true })) return;
                    st.piper = await api.voz.apagar(v.id);
                    if (st.escolha === `piper:${v.id}`) escolher('win:');
                    draw();
                  },
                }, icon('trash', 13)),
              ]
              : h('button.btn.small.primary', {
                disabled: !!st.baixando,
                onclick: async () => { body.querySelectorAll('button').forEach((b) => { b.disabled = true; }); await baixarVoz(v.id); draw(); },
              }, st.baixando?.id === v.id ? `Baixando ${st.baixando.pct}%…` : 'Baixar'),
          ))),
          h('p.small.muted', { style: { marginTop: '10px' } }, 'Vozes do projeto Piper (código aberto). As vozes Cadu, Faber e Jeff são de domínio público (CC0).'),
        );
      };
      draw();
      const off = setInterval(() => { if (!document.body.contains(body)) clearInterval(off); else if (st.baixando) { const b = body.querySelector('.btn.primary[disabled]'); if (b && st.baixando) b.textContent = `Baixando ${st.baixando.pct}%…`; } }, 300);
    },
    botoes: [{ texto: 'Fechar', primario: true, valor: true }],
  });
}

// ---------- tocador ----------
function render() {
  document.getElementById('btn-ouvir')?.classList.toggle('on', st.ativo);
  if (!bar || !st.ativo) return;
  const { pt, all } = vozes();
  const outras = all.filter((v) => !pt.includes(v));
  const instaladas = st.piper.vozes.filter((v) => v.instalada);
  const atualWin = vozWindows();
  const valorAtual = usandoPiper() ? st.escolha : `win:${atualWin?.name || ''}`;
  const vozSel = h('select.input.small', {
    title: 'Voz',
    onchange: (e) => {
      const v = e.target.value;
      if (v === 'gerenciar') { e.target.value = valorAtual; gerenciarVozes(); return; }
      escolher(v);
    },
  },
  h('optgroup', { label: 'Voz natural (sem internet)' },
    instaladas.map((v) => h('option', { value: `piper:${v.id}`, selected: valorAtual === `piper:${v.id}` }, `${v.nome} · natural`)),
    h('option', { value: 'gerenciar' }, instaladas.length ? 'Outras vozes naturais…' : 'Baixar voz natural…')),
  pt.length ? h('optgroup', { label: 'Vozes do Windows' }, pt.map((v) => h('option', { value: `win:${v.name}`, selected: valorAtual === `win:${v.name}` }, nomeVoz(v)))) : null,
  outras.length ? h('optgroup', { label: 'Outras línguas' }, outras.map((v) => h('option', { value: `win:${v.name}`, selected: valorAtual === `win:${v.name}` }, nomeVoz(v)))) : null);

  const pos = st.baixando
    ? `Baixando voz ${st.baixando.pct}%`
    : st.carregando && st.tocando ? 'Preparando voz…'
      : st.itens.length ? `Frase ${Math.min(st.idx + 1, st.itens.length)} de ${st.itens.length}` : '—';

  bar.replaceChildren(
    h('button.icon-btn.play', { title: st.tocando ? 'Pausar (Ctrl+Shift+L)' : 'Ouvir (Ctrl+Shift+L)', onclick: () => (st.tocando ? parar() : tocar()) }, icon(st.tocando ? 'pause' : 'play', 18)),
    h('button.icon-btn', { title: 'Frase anterior', onclick: () => pular(-1) }, icon('prev', 15)),
    h('button.icon-btn', { title: 'Próxima frase', onclick: () => pular(1) }, icon('next', 15)),
    h('span.lt-pos', pos),
    h('span.lt-sep'),
    h('select.input.small', {
      title: 'Velocidade',
      onchange: (e) => {
        st.velocidade = Number(e.target.value);
        api.prefs.set({ leituraVelocidade: st.velocidade });
        if (st.audio) st.audio.playbackRate = st.velocidade; else if (st.tocando) falar();
      },
    }, [0.7, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75].map((v) => h('option', { value: v, selected: st.velocidade === v }, `${String(v).replace('.', ',')}×`))),
    vozSel,
    !instaladas.length && !st.baixando ? h('button.btn.small.lt-natural', { title: 'Baixar uma voz neural que soa natural e funciona sem internet', onclick: () => gerenciarVozes() }, '✨ Voz natural') : null,
    h('label.check.small', { title: 'Ao terminar, continua no próximo texto do manuscrito' },
      h('input', { type: 'checkbox', checked: st.continuar, onchange: (e) => { st.continuar = e.target.checked; api.prefs.set({ leituraContinuar: st.continuar }); } }), 'Continuar'),
    h('button.icon-btn', { title: 'Fechar', onclick: fecharLeitura }, icon('x', 15)),
  );
}

function nomeVoz(v) {
  return v.name.replace(/^Microsoft\s+/, '').replace(/\s*-\s*.*$/, '') + ` (${v.lang})` + (v.localService ? '' : ' · online');
}

// Estado do livro aberto e gravação em arquivos normais na pasta do livro.
//
// Estrutura da pasta:
//   livro.json            estrutura (partes, capítulos, cenas, notas), metas, macros, configurações
//   textos/<id>.html      o texto de cada cena, capítulo ou nota
//   fichas.json           personagens, lugares e objetos
//   linha-do-tempo.json   eventos da história
//   versoes/<id>/*.html   histórico de versões de cada texto
//   imagens/              fotos das fichas
import { uid, countWords, htmlToText, today, debounce } from './util.js';

const listeners = {};
export function on(evt, fn) { (listeners[evt] ||= []).push(fn); }
export function emit(evt, data) { for (const fn of listeners[evt] || []) fn(data); }

export const DEFAULT_CONFIG = {
  fonte: 'Georgia',
  tamanho: 19,
  entrelinha: 1.7,
  largura: 680,
  recuo: true,
  justificar: false,
  frasesLongas: 35,
  repeticaoJanela: 40,
  versaoMinutos: 15,
  backupPasta: '',
  backupIntervalo: 30,
  backupManter: 20,
  separador: '* * *',
  ornamento: '———————————————', // linha acima do título de cada capítulo no livro impresso
};

export const DEFAULT_MACROS = [
  {
    id: 'm-revisao',
    nome: 'Revisão rápida',
    atalho: 1,
    passos: [
      { buscar: '^[-–]\\s*', substituir: '— ', modo: 'regex', descricao: 'Hífen de diálogo vira travessão' },
      { buscar: '\\s[-–]\\s', substituir: ' — ', modo: 'regex', descricao: 'Hífen solto vira travessão' },
      { buscar: '...', substituir: '…', modo: 'texto', descricao: 'Reticências' },
      { buscar: ' {2,}', substituir: ' ', modo: 'regex', descricao: 'Espaços duplos' },
      { buscar: '\\s+([,.;:!?…])', substituir: '$1', modo: 'regex', descricao: 'Espaço antes de pontuação' },
      { buscar: '"([^"]*)"', substituir: '“$1”', modo: 'regex', descricao: 'Aspas curvas' },
      { buscar: "(^|[\\s(“])'", substituir: '$1‘', modo: 'regex', descricao: 'Apóstrofo de abertura' },
      { buscar: "'", substituir: '’', modo: 'texto', descricao: 'Apóstrofo curvo' },
    ],
  },
];

export const DEFAULT_CHECKLIST = [
  { id: 'k-voz', texto: 'Li em voz alta' },
  { id: 'k-dialogos', texto: 'Conferi os diálogos' },
  { id: 'k-repeticoes', texto: 'Cortei repetições e palavras demais' },
  { id: 'k-fatos', texto: 'Conferi nomes, datas e fatos' },
  { id: 'k-ortografia', texto: 'Revisei a ortografia' },
];

export const STATUS = {
  ideia: { nome: 'Ideia', cor: '#9a948a' },
  rascunho: { nome: 'Rascunho', cor: '#c98a2b' },
  revisao: { nome: 'Em revisão', cor: '#b3542e' },
  revisado: { nome: 'Revisado', cor: '#3b6fb6' },
  pronto: { nome: 'Pronto', cor: '#3d8a55' },
};

export const TIPOS = {
  parte: { nome: 'Parte' },
  capitulo: { nome: 'Capítulo' },
  cena: { nome: 'Cena' },
  pasta: { nome: 'Pasta' },
  nota: { nome: 'Nota' },
};

export const S = {
  dir: null,
  book: null,
  docs: new Map(), // id -> html
  fichas: { personagens: [], lugares: [], objetos: [], termos: [] },
  tempo: [],
  dirtyDocs: new Set(),
  dirty: { book: false, fichas: false, tempo: false },
  wordCache: new Map(), // id -> nº de palavras
  lastSnapshot: new Map(), // id -> {ts, html}
  sessionStartWords: 0,
};

export function newNode(tipo, titulo) {
  return { id: uid(tipo[0]), tipo, titulo: titulo || TIPOS[tipo].nome, filhos: [], sinopse: '', pov: '', status: 'rascunho', meta: 0, exportar: true, aberto: true };
}

function blankBook(titulo, autor) {
  const cap = newNode('capitulo', 'Capítulo 1');
  const cena = newNode('cena', 'Primeira cena');
  cap.filhos.push(cena);
  const nota = newNode('nota', 'Ideias soltas');
  return {
    formato: 1,
    titulo, autor,
    manuscrito: [cap],
    notas: [nota],
    lixeira: [],
    comentarios: {},
    macros: structuredClone(DEFAULT_MACROS),
    subtramas: [],
    checklist: structuredClone(DEFAULT_CHECKLIST),
    metas: { livro: 80000, diaria: 1000, prazo: '' },
    dias: {},
    config: { ...DEFAULT_CONFIG },
    ultimoAberto: cena.id,
    criado: Date.now(),
  };
}

// ---------- abrir / criar ----------
export async function createProject(parentDir, titulo, autor) {
  const r = await api.project.create(parentDir, titulo);
  S.dir = r.dir;
  S.book = blankBook(titulo, autor);
  S.docs = new Map();
  S.fichas = { personagens: [], lugares: [], objetos: [], termos: [] };
  S.tempo = [];
  for (const n of walk(S.book.manuscrito).concat(walk(S.book.notas))) S.docs.set(n.id, '<p></p>');
  S.docs.set(S.book.notas[0].id, '<p>Use as notas para pesquisa, ideias e lembretes. Abra uma nota ao lado do texto com o botão <b>Dividir tela</b>.</p>');
  S.dirty = { book: true, fichas: true, tempo: true };
  for (const id of S.docs.keys()) S.dirtyDocs.add(id);
  await flush();
  await afterOpen();
  return S.dir;
}

export async function openProject(dir) {
  const r = await api.project.open(dir);
  if (!r.ok) throw new Error(r.erro);
  S.dir = r.dir;
  const raw = await api.fs.read('livro.json');
  const book = JSON.parse(raw);
  S.book = {
    manuscrito: [], notas: [], lixeira: [], comentarios: {}, macros: [], subtramas: [], checklist: structuredClone(DEFAULT_CHECKLIST), metas: { livro: 80000, diaria: 1000, prazo: '' }, dias: {},
    ...book,
    config: { ...DEFAULT_CONFIG, ...(book.config || {}) },
  };
  const textos = await api.fs.readAll('textos', '.html');
  S.docs = new Map(Object.entries(textos));
  for (const n of allNodes()) if (!S.docs.has(n.id)) S.docs.set(n.id, '<p></p>');
  try { S.fichas = { personagens: [], lugares: [], objetos: [], termos: [], ...JSON.parse(await api.fs.read('fichas.json') || '{}') }; } catch { S.fichas = { personagens: [], lugares: [], objetos: [], termos: [] }; }
  try { S.tempo = JSON.parse(await api.fs.read('linha-do-tempo.json') || '[]'); } catch { S.tempo = []; }
  S.dirtyDocs.clear();
  S.dirty = { book: false, fichas: false, tempo: false };
  await afterOpen();
  return S.dir;
}

async function afterOpen() {
  S.wordCache.clear();
  S.lastSnapshot.clear();
  const total = bookWords();
  const d = today();
  S.book.dias[d] ||= { inicio: total, fim: total };
  S.sessionStartWords = total;
  markBook();
  const prefs = await api.prefs.get();
  const recentes = [{ dir: S.dir, titulo: S.book.titulo }, ...(prefs.recentes || []).filter((x) => x.dir !== S.dir)].slice(0, 8);
  await api.prefs.set({ recentes, ultimo: S.dir });
}

// ---------- árvore ----------
export function* walkGen(list, parent = null, depth = 0) {
  for (const n of list) {
    yield { node: n, parent, depth };
    if (n.filhos?.length) yield* walkGen(n.filhos, n, depth + 1);
  }
}
export function walk(list) { return [...walkGen(list)].map((x) => x.node); }
export function allNodes() { return walk(S.book.manuscrito).concat(walk(S.book.notas)); }

export function findNode(id) {
  for (const root of ['manuscrito', 'notas']) {
    const res = findIn(S.book[root], id, null);
    if (res) return { ...res, root };
  }
  return null;
}
function findIn(list, id, parent) {
  for (let i = 0; i < list.length; i++) {
    if (list[i].id === id) return { node: list[i], list, index: i, parent };
    const r = findIn(list[i].filhos || [], id, list[i]);
    if (r) return r;
  }
  return null;
}

/** Caminho legível: "Parte 1 › Capítulo 2 › Cena" */
export function nodePath(id) {
  const out = [];
  let f = findNode(id);
  while (f) {
    out.unshift(f.node.titulo);
    f = f.parent ? findNode(f.parent.id) : null;
  }
  return out;
}

export function isManuscript(id) { return findNode(id)?.root === 'manuscrito'; }

// ---------- textos ----------
export function getDoc(id) { return S.docs.get(id) ?? '<p></p>'; }

export function setDoc(id, html, { silent = false } = {}) {
  if (S.docs.get(id) === html) return;
  S.docs.set(id, html);
  S.wordCache.delete(id);
  S.dirtyDocs.add(id);
  scheduleSave();
  if (!silent) emit('doc-changed', id);
}

export function docWords(id) {
  if (!S.wordCache.has(id)) S.wordCache.set(id, countWords(htmlToText(S.docs.get(id) || '')));
  return S.wordCache.get(id);
}

/** Palavras de um nó, somando os filhos. */
export function nodeWords(node) {
  let n = docWords(node.id);
  for (const c of node.filhos || []) n += nodeWords(c);
  return n;
}

export function bookWords() {
  return S.book.manuscrito.reduce((a, n) => a + nodeWords(n), 0);
}

export function todayWords() {
  const d = S.book.dias[today()];
  return d ? Math.max(0, bookWords() - d.inicio) : 0;
}

// ---------- gravação ----------
export function markBook() { S.dirty.book = true; scheduleSave(); }
export function markFichas() { S.dirty.fichas = true; scheduleSave(); emit('fichas-changed'); }
export function markTempo() { S.dirty.tempo = true; scheduleSave(); emit('tempo-changed'); }

const scheduleSave = debounce(() => flush(), 900);
let saving = null;

export async function flush() {
  if (!S.dir) return;
  scheduleSave.cancel();
  if (saving) await saving;
  saving = (async () => {
    const anything = S.dirtyDocs.size || S.dirty.book || S.dirty.fichas || S.dirty.tempo;
    if (!anything) return;
    emit('save-state', 'salvando');
    try {
      const docs = [...S.dirtyDocs];
      S.dirtyDocs.clear();
      for (const id of docs) {
        if (!S.docs.has(id)) continue;
        await api.fs.write(`textos/${id}.html`, S.docs.get(id));
        await maybeSnapshot(id);
      }
      if (docs.length) {
        const d = today();
        const total = bookWords();
        S.book.dias[d] ||= { inicio: S.sessionStartWords, fim: total };
        S.book.dias[d].fim = total;
        S.dirty.book = true;
      }
      if (S.dirty.book) { S.dirty.book = false; S.book.salvo = Date.now(); await api.fs.write('livro.json', JSON.stringify(S.book, null, 1)); }
      if (S.dirty.fichas) { S.dirty.fichas = false; await api.fs.write('fichas.json', JSON.stringify(S.fichas, null, 1)); }
      if (S.dirty.tempo) { S.dirty.tempo = false; await api.fs.write('linha-do-tempo.json', JSON.stringify(S.tempo, null, 1)); }
      emit('save-state', 'salvo');
    } catch (e) {
      console.error(e);
      emit('save-state', 'erro');
      throw e;
    }
  })();
  try { await saving; } finally { saving = null; }
}

// ---------- histórico de versões ----------
async function maybeSnapshot(id) {
  const html = S.docs.get(id);
  const last = S.lastSnapshot.get(id);
  const mins = Number(S.book.config.versaoMinutos) || 15;
  if (!last) {
    // primeira gravação da sessão: guarda como referência sem criar versão nova se nada mudou
    const files = (await api.fs.list(`versoes/${id}`)).sort();
    if (!files.length) { await saveVersion(id, html, 'auto'); return; }
    S.lastSnapshot.set(id, { ts: Number(files.at(-1).split('_')[0]) || 0, html: null });
    return maybeSnapshot(id);
  }
  if (last.html === html) return;
  if (Date.now() - last.ts >= mins * 60000) await saveVersion(id, html, 'auto');
}

export async function saveVersion(id, html = S.docs.get(id), rotulo = 'manual') {
  const ts = Date.now();
  const safe = rotulo.replace(/[^\p{L}\p{N} _-]/gu, '').slice(0, 40).trim() || 'manual';
  await api.fs.write(`versoes/${id}/${ts}_${safe}.html`, html);
  S.lastSnapshot.set(id, { ts, html });
  if (rotulo === 'auto') await pruneVersions(id);
}

async function pruneVersions(id) {
  const files = (await api.fs.list(`versoes/${id}`)).sort();
  const autos = files.filter((f) => f.endsWith('_auto.html'));
  for (const f of autos.slice(0, Math.max(0, autos.length - 150))) await api.fs.remove(`versoes/${id}/${f}`);
}

export async function listVersions(id) {
  const files = (await api.fs.list(`versoes/${id}`)).filter((f) => f.endsWith('.html')).sort().reverse();
  return files.map((f) => {
    const [ts, ...rest] = f.replace(/\.html$/, '').split('_');
    return { file: f, ts: Number(ts), rotulo: rest.join('_') };
  });
}
export async function readVersion(id, file) { return api.fs.read(`versoes/${id}/${file}`); }

// ---------- operações na árvore ----------
export function addNode(root, tipo, titulo, { parentId = null, afterId = null } = {}) {
  const node = newNode(tipo, titulo);
  S.docs.set(node.id, '<p></p>');
  S.dirtyDocs.add(node.id);
  if (afterId) {
    const f = findNode(afterId);
    f.list.splice(f.index + 1, 0, node);
  } else if (parentId) {
    const f = findNode(parentId);
    f.node.filhos.push(node);
    f.node.aberto = true;
  } else {
    S.book[root].push(node);
  }
  markBook();
  emit('tree-changed');
  return node;
}

export function moveNode(id, targetId, pos /* before | after | inside */, rootIfEmpty) {
  if (id === targetId) return;
  const src = findNode(id);
  if (!src) return;
  if (targetId && isDescendant(src.node, targetId)) return;
  src.list.splice(src.index, 1);
  if (!targetId) {
    S.book[rootIfEmpty].push(src.node);
  } else {
    const t = findNode(targetId);
    if (pos === 'inside') { t.node.filhos.push(src.node); t.node.aberto = true; } else t.list.splice(t.index + (pos === 'after' ? 1 : 0), 0, src.node);
  }
  markBook();
  emit('tree-changed');
}

function isDescendant(node, id) {
  return walk(node.filhos || []).some((n) => n.id === id);
}

export function trashNode(id) {
  const f = findNode(id);
  if (!f) return;
  f.list.splice(f.index, 1);
  S.book.lixeira.push({ node: f.node, de: f.root, quando: Date.now() });
  markBook();
  emit('tree-changed');
}

export function restoreNode(i) {
  const [item] = S.book.lixeira.splice(i, 1);
  S.book[item.de || 'manuscrito'].push(item.node);
  markBook();
  emit('tree-changed');
  return item.node;
}

export async function emptyTrash() {
  for (const item of S.book.lixeira) {
    for (const n of walk([item.node])) {
      S.docs.delete(n.id);
      await api.fs.remove(`textos/${n.id}.html`);
    }
  }
  S.book.lixeira = [];
  markBook();
  emit('tree-changed');
}

export function duplicateNode(id) {
  const f = findNode(id);
  const clone = structuredClone(f.node);
  for (const n of walk([clone])) {
    const old = n.id;
    n.id = uid(n.tipo[0]);
    S.docs.set(n.id, S.docs.get(old) || '<p></p>');
    S.dirtyDocs.add(n.id);
  }
  clone.titulo += ' (cópia)';
  f.list.splice(f.index + 1, 0, clone);
  markBook();
  emit('tree-changed');
  return clone;
}

// ---------- fichas ----------
export function allFichas() {
  return [
    ...S.fichas.personagens.map((f) => ({ ...f, _cat: 'personagens' })),
    ...S.fichas.lugares.map((f) => ({ ...f, _cat: 'lugares' })),
    ...S.fichas.objetos.map((f) => ({ ...f, _cat: 'objetos' })),
    ...(S.fichas.termos || []).map((f) => ({ ...f, _cat: 'termos' })),
  ];
}
export function findFicha(id) {
  for (const cat of ['personagens', 'lugares', 'objetos', 'termos']) {
    const f = S.fichas[cat].find((x) => x.id === id);
    if (f) return { ficha: f, cat };
  }
  return null;
}
/** Nomes e apelidos de uma ficha. */
export function fichaNames(f) {
  return [f.nome, ...String(f.apelidos || '').split(',')].map((s) => s.trim()).filter((s) => s.length > 1);
}

// ---------- linhas para mapas e tabelas (capítulos ou cenas) ----------
/**
 * Linhas do manuscrito em ordem. Com `porCena`, cada cena vira uma linha e o capítulo vira
 * um título de grupo; sem, cada capítulo vira uma linha que soma as cenas dele.
 * Cada linha: { node, titulo, depth, ids: [ids dos textos], header?: true }
 */
export function bookRows(porCena = false) {
  const rows = [];
  const visit = (list, depth) => {
    for (const n of list) {
      if (n.tipo === 'parte') {
        rows.push({ header: true, node: n, titulo: n.titulo, depth });
        if (docWords(n.id)) rows.push({ node: n, titulo: `${n.titulo} (abertura)`, depth: depth + 1, ids: [n.id] });
        visit(n.filhos || [], depth + 1);
      } else if (!porCena || !n.filhos?.length) {
        rows.push({ node: n, titulo: n.titulo, depth, ids: walk([n]).map((x) => x.id) });
      } else {
        rows.push({ header: true, node: n, titulo: n.titulo, depth });
        if (docWords(n.id)) rows.push({ node: n, titulo: `${n.titulo} (abertura)`, depth: depth + 1, ids: [n.id] });
        visit(n.filhos, depth + 1);
      }
    }
  };
  visit(S.book.manuscrito, 0);
  return rows;
}

// ---------- subtramas ----------
export const CORES_TRAMA = ['#b3542e', '#3b6fb6', '#3d8a55', '#7a4fb0', '#c98a2b', '#2a8a8a', '#c0457a', '#6b6b6b'];
export function findTrama(id) { return (S.book.subtramas || []).find((t) => t.id === id); }

// Ler em voz alta: lê o texto frase por frase com as vozes do Windows, destacando a frase.
import { h, textBlocks, rangeFor } from './util.js';
import { S, on, emit, walkGen, docWords, findNode } from './store.js';
import { icon, toast } from './ui.js';

const FRASE = /[^.!?…]+(?:[.!?…]+["”’»)]*|$)/gu;
const st = {
  ativo: false, // tocador aberto
  tocando: false,
  itens: [],
  idx: 0,
  editor: null,
  docId: null,
  atual: null, // utterance em andamento
  voz: null,
  velocidade: 1,
  continuar: true,
  volume: 1,
  avancando: false, // abrindo o próximo texto sozinho
};
let bar;
let getEditor;

export function initLeitura(barEl, editorGetter) {
  bar = barEl;
  getEditor = editorGetter;
  api.prefs.get().then((p) => {
    st.velocidade = p.leituraVelocidade || 1;
    st.continuar = p.leituraContinuar !== false;
    st.vozNome = p.leituraVoz || '';
  });
  speechSynthesis.addEventListener?.('voiceschanged', () => { if (st.ativo) render(); });
  on('doc-open', ({ editor }) => {
    if (editor.lado || !st.ativo) return;
    if (st.avancando) return;
    // o usuário abriu outro texto: para e prepara para ler o novo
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

export function vozes() {
  const all = speechSynthesis.getVoices();
  const pt = all.filter((v) => /^pt/i.test(v.lang));
  const br = pt.filter((v) => /BR/i.test(v.lang));
  return { all, pt: [...br, ...pt.filter((v) => !br.includes(v))] };
}

function escolherVoz() {
  const { all, pt } = vozes();
  st.voz = all.find((v) => v.name === st.vozNome) || pt[0] || null;
  return st.voz;
}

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

/** Texto como deve ser falado: travessões viram pausas. */
export function falado(t) {
  return t.replace(/^[—–-]\s*/, '').replace(/\s[—–]\s?/g, ', ').replace(/[“”«»"]/g, '').replace(/\*\s*\*\s*\*/g, '');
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

function falar() {
  speechSynthesis.cancel();
  const it = st.itens[st.idx];
  if (!it) { fimDoTexto(); return; }
  destacar();
  const u = new SpeechSynthesisUtterance(falado(it.texto));
  const voz = st.voz || escolherVoz();
  if (voz) { u.voice = voz; u.lang = voz.lang; } else u.lang = 'pt-BR';
  u.rate = st.velocidade;
  u.volume = st.volume;
  const proxima = () => {
    if (st.atual !== u || !st.tocando) return;
    st.idx++;
    render();
    falar();
  };
  u.onend = proxima;
  u.onerror = (e) => { if (e.error === 'interrupted' || e.error === 'canceled') return; console.warn('leitura:', e.error); proxima(); };
  st.atual = u;
  speechSynthesis.speak(u);
  emit('leitura-frase', st.idx);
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

export function tocar() {
  const ed = getEditor();
  if (!ed.docId) { toast('Abra um texto para ouvir.'); return; }
  if (!st.itens.length || st.docId !== ed.docId) {
    coletar(ed);
    const i = indiceNoCursor();
    st.idx = i >= 0 ? i : 0;
  }
  if (!st.itens.length) { toast('Este texto está vazio.'); return; }
  if (!escolherVoz() && !vozes().all.length) {
    toast('Nenhuma voz instalada no Windows. Veja Configurações → Hora e idioma → Fala.', { tempo: 7000 });
  }
  st.tocando = true;
  render();
  falar();
}

export function parar() {
  st.tocando = false;
  st.atual = null;
  speechSynthesis.cancel();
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

function render() {
  document.getElementById('btn-ouvir')?.classList.toggle('on', st.ativo);
  if (!bar || !st.ativo) return;
  const { pt, all } = vozes();
  const outras = all.filter((v) => !pt.includes(v));
  const vozSel = h('select.input.small', {
    title: 'Voz',
    onchange: (e) => {
      st.vozNome = e.target.value;
      st.voz = null;
      api.prefs.set({ leituraVoz: st.vozNome });
      if (st.tocando) falar();
    },
  },
  !all.length ? h('option', 'Nenhuma voz instalada') : null,
  pt.length ? h('optgroup', { label: 'Português' }, pt.map((v) => h('option', { value: v.name, selected: (st.voz || escolherVoz())?.name === v.name }, nomeVoz(v)))) : null,
  outras.length ? h('optgroup', { label: 'Outras línguas' }, outras.map((v) => h('option', { value: v.name, selected: st.voz?.name === v.name }, nomeVoz(v)))) : null);

  bar.replaceChildren(
    h('button.icon-btn.play', { title: st.tocando ? 'Pausar (Ctrl+Shift+L)' : 'Ouvir (Ctrl+Shift+L)', onclick: () => (st.tocando ? parar() : tocar()) }, icon(st.tocando ? 'pause' : 'play', 18)),
    h('button.icon-btn', { title: 'Frase anterior', onclick: () => pular(-1) }, icon('prev', 15)),
    h('button.icon-btn', { title: 'Próxima frase', onclick: () => pular(1) }, icon('next', 15)),
    h('span.lt-pos', st.itens.length ? `Frase ${Math.min(st.idx + 1, st.itens.length)} de ${st.itens.length}` : '—'),
    h('span.lt-sep'),
    h('select.input.small', {
      title: 'Velocidade',
      onchange: (e) => { st.velocidade = Number(e.target.value); api.prefs.set({ leituraVelocidade: st.velocidade }); if (st.tocando) falar(); },
    }, [0.7, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75].map((v) => h('option', { value: v, selected: st.velocidade === v }, `${String(v).replace('.', ',')}×`))),
    vozSel,
    h('label.check.small', { title: 'Ao terminar, continua no próximo texto do manuscrito' },
      h('input', { type: 'checkbox', checked: st.continuar, onchange: (e) => { st.continuar = e.target.checked; api.prefs.set({ leituraContinuar: st.continuar }); } }), 'Continuar'),
    h('button.icon-btn', { title: 'Fechar', onclick: fecharLeitura }, icon('x', 15)),
  );
  if (!pt.length && all.length) {
    bar.append(h('span.lt-warn', { title: 'Windows: Configurações → Hora e idioma → Fala → Adicionar vozes → Português (Brasil)' }, 'Sem voz em português'));
  }
}

function nomeVoz(v) {
  return v.name.replace(/^Microsoft\s+/, '').replace(/\s*-\s*.*$/, '') + ` (${v.lang})` + (v.localService ? '' : ' · online');
}

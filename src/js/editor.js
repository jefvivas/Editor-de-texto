// Editor de texto: uma instância por painel (principal e tela dividida).
import { h, debounce, sanitizeHtml, textBlocks, rangeFor, wordsIn, countWords, uid, fmtNum, esc, STOPWORDS } from './util.js';
import { typoFor, readingInfo } from './analise.js';
import { analyzePara, bookStyle } from './dialogos.js';
import { tramaChips, tramaPicker } from './tramas.js';
import { presentChip } from './presentes.js';
import { lugarChip, momentoChip, checkChip } from './cenainfo.js';
import { configFoco } from './foco.js';
import {
  S, on, emit, getDoc, setDoc, findNode, nodePath, markBook, docWords, nodeWords, STATUS, allFichas, fichaNames, isManuscript, saveVersion,
} from './store.js';
import { icon, toast, popover, closePopover } from './ui.js';

// ---------- destaques (CSS Custom Highlight API: não mexe no texto) ----------
const HL_NAMES = ['nomes', 'nome-errado', 'dialogo', 'dialogo-erro', 'repeticao', 'longa', 'adverbio', 'busca', 'busca-atual', 'foco-dim'];
const hlStore = new Map(); // `${editorKey}:${name}` -> Range[]
function setHL(key, name, ranges) {
  hlStore.set(`${key}:${name}`, ranges);
  const all = [];
  for (const [k, v] of hlStore) if (k.endsWith(':' + name)) all.push(...v);
  if (all.length) CSS.highlights.set(name, new Highlight(...all)); else CSS.highlights.delete(name);
}

// Estado global das ferramentas de revisão (ligado/desligado).
export const revisao = { nomes: true, dialogo: false, repeticao: false, longa: false, adverbio: false, foco: false, maquina: false };

// ---------- índice de nomes das fichas ----------
let nameIndex = null;
function buildNameIndex() {
  const map = new Map();
  for (const f of allFichas()) for (const n of fichaNames(f)) map.set(n.toLocaleLowerCase('pt-BR'), f.id);
  if (!map.size) { nameIndex = null; return; }
  const alts = [...map.keys()].sort((a, b) => b.length - a.length).map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  nameIndex = { re: new RegExp(`(?<![\\p{L}\\p{N}])(?:${alts.join('|')})(?![\\p{L}\\p{N}])`, 'giu'), map };
}
export function nameAt(text) { return nameIndex?.map.get(text.toLocaleLowerCase('pt-BR')); }
export function getNameIndex() { if (nameIndex === undefined || nameIndex === null) buildNameIndex(); return nameIndex; }
on('fichas-changed', () => { buildNameIndex(); for (const ed of editors) ed.analyze(); });
on('revisao-changed', () => { for (const ed of editors) ed.analyze(); });

const STOP = STOPWORDS;
const NOT_ADVERB = new Set(['mente', 'semente', 'sementes', 'demente', 'dementes', 'clemente', 'veemente', 'veementes', 'mentes', 'parlamente', 'comente', 'lamente', 'aumente', 'alimente', 'experimente', 'fomente', 'cimente', 'tormente']);

export const editors = [];

export class Editor {
  constructor(container, { lado = false } = {}) {
    this.lado = lado;
    this.key = lado ? 'b' : 'a';
    this.docId = null;
    this.container = container;
    this.build();
    editors.push(this);
    this.analyze = debounce(() => this._analyze(), 350);
    this.saveSoon = debounce(() => this.save(), 500);
    on('doc-changed', (id) => { if (id === this.docId && !this._saving) this.reload(); });
    on('tree-changed', () => { if (this.docId) { if (!findNode(this.docId)) this.close(); else this.renderHead(); } });
    on('fichas-changed', () => this.renderHead());
  }

  build() {
    this.head = h('div.doc-head');
    this.page = h('div.page', { contenteditable: 'true', spellcheck: 'true', 'data-placeholder': 'Comece a escrever…' });
    this.rail = h('div.rail');
    this.wrap = h('div.page-wrap', this.page, this.rail);
    this.scroller = h('div.scroller', this.wrap);
    this.empty = h('div.empty-state', h('p', 'Escolha um texto na barra lateral.'));
    this.container.append(this.head, this.scroller, this.empty);
    this.scroller.hidden = true;

    const p = this.page;
    p.addEventListener('focus', () => { activeEditor = this; emit('editor-focus', this); });
    p.addEventListener('input', () => {
      if (!p.firstElementChild) p.innerHTML = '<p><br></p>';
      // grava meio segundo depois de parar de digitar, e pelo menos a cada 5 segundos digitando sem parar
      if (Date.now() - (this._ultimaGravacao || 0) > 5000) this.save(); else this.saveSoon();
      this.analyze();
      this.typewriter();
      this.layoutRail();
    });
    p.addEventListener('keydown', (e) => this.onKey(e));
    p.addEventListener('paste', (e) => this.onPaste(e));
    p.addEventListener('drop', (e) => { if (e.dataTransfer.files.length) e.preventDefault(); });
    p.addEventListener('click', (e) => this.onClick(e));
    p.addEventListener('keyup', () => this.typewriter());
    document.addEventListener('selectionchange', () => {
      if (document.activeElement !== p) return;
      this.updateFocusDim();
      emit('selection', this);
    });
    new ResizeObserver(() => this.layoutRail()).observe(this.page);
  }

  // ---------- abrir / salvar ----------
  open(id) {
    if (this.docId && this.docId !== id) this.save();
    this.docId = id;
    this.scroller.hidden = !id;
    this.empty.hidden = !!id;
    if (!id) { this.head.replaceChildren(); return; }
    this.loadHtml(getDoc(id));
    this.renderHead();
    this.scroller.scrollTop = 0;
    if (!this.lado) { S.book.ultimoAberto = id; markBook(); }
    emit('doc-open', { editor: this, id });
  }

  close() { this.docId = null; this.open(null); }

  loadHtml(html) {
    this.page.innerHTML = html && html.trim() ? html : '<p><br></p>';
    this.applyConfig();
    this.analyze.now();
    requestAnimationFrame(() => this.layoutRail());
  }

  reload() {
    if (!this.docId) return;
    const top = this.scroller.scrollTop;
    this.loadHtml(getDoc(this.docId));
    this.scroller.scrollTop = top;
  }

  html() {
    return sanitizeHtml(this.page.innerHTML) || '<p></p>';
  }

  save() {
    this.saveSoon.cancel();
    if (!this.docId) return;
    this._saving = true;
    this._ultimaGravacao = Date.now();
    try { setDoc(this.docId, this.html()); } finally { this._saving = false; }
  }

  applyConfig() {
    const c = S.book.config;
    const st = this.page.style;
    st.fontFamily = `${JSON.stringify(c.fonte)}, Georgia, serif`;
    st.fontSize = c.tamanho + 'px';
    st.lineHeight = c.entrelinha;
    this.container.style.setProperty('--page-w', c.largura + 'px');
    this.page.classList.toggle('recuo', !!c.recuo);
    this.page.classList.toggle('justificar', !!c.justificar);
  }

  // ---------- cabeçalho do texto ----------
  renderHead() {
    const f = this.docId && findNode(this.docId);
    if (!f) { this.head.replaceChildren(); return; }
    const n = f.node;
    const manuscrito = f.root === 'manuscrito';
    const crumbs = nodePath(n.id).slice(0, -1);

    const title = h('input.doc-title', {
      value: n.titulo,
      spellcheck: 'false',
      oninput: (e) => { n.titulo = e.target.value; markBook(); emit('tree-renamed', n.id); },
      onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); this.focusStart(); } },
    });

    const meta = h('div.doc-meta');
    if (manuscrito) {
      const status = h('select.chip-select', {
        title: 'Situação',
        onchange: (e) => { n.status = e.target.value; markBook(); emit('tree-changed'); },
      }, Object.entries(STATUS).map(([k, v]) => h('option', { value: k, selected: n.status === k }, v.nome)));
      status.style.setProperty('--dot', STATUS[n.status]?.cor || '#999');
      const pov = h('select.chip-select', {
        title: 'Ponto de vista',
        onchange: (e) => { n.pov = e.target.value; markBook(); emit('tree-changed'); },
      }, h('option', { value: '' }, 'Ponto de vista: —'),
      S.fichas.personagens.map((p) => h('option', { value: p.id, selected: n.pov === p.id }, 'Ponto de vista: ' + p.nome)));
      const words = nodeWords(n);
      const metaWords = Number(n.meta) || 0;
      const metaChip = h('button.chip', {
        title: 'Meta de palavras deste texto',
        onclick: async () => {
          const { ask } = await import('./ui.js');
          const v = await ask('Meta de palavras', { valor: String(n.meta || ''), label: 'Quantas palavras este texto deve ter? (0 = sem meta)' });
          if (v == null) return;
          n.meta = Math.max(0, parseInt(v, 10) || 0);
          markBook();
          this.renderHead();
          emit('tree-changed');
        },
      }, metaWords ? `${fmtNum(words)} / ${fmtNum(metaWords)}` : `${fmtNum(words)} palavras`);
      if (metaWords) {
        const pct = Math.min(100, Math.round((words / metaWords) * 100));
        metaChip.append(h('span.mini-bar', h('span', { style: { width: pct + '%' } })));
      }
      this.wordChip = metaChip;
      const sinBtn = h('button.chip', {
        class: 'chip' + (n.sinopse ? ' has' : ''),
        onclick: () => { this.showSynopsis = !this.showSynopsis; this.renderHead(); },
      }, 'Resumo');
      const tramaBtn = h('button.chip', { title: 'Subtramas desta cena', onclick: (e) => tramaPicker(e.currentTarget, n) }, icon('tag', 12), (n.tramas || []).length ? '' : 'Subtrama');
      meta.append(...[status, pov, presentChip(n), lugarChip(n), momentoChip(n), metaChip, sinBtn, ...tramaChips(n, { onclick: (e) => tramaPicker(e.currentTarget, n) }), tramaBtn, checkChip(n.id)].filter(Boolean));
    } else {
      this.wordChip = h('span.chip.plain', `${fmtNum(docWords(n.id))} palavras`);
      meta.append(h('span.chip.plain', 'Nota'), this.wordChip);
    }

    const tools = h('div.doc-tools',
      h('button.icon-btn', { title: 'Comentar trecho (Ctrl+Alt+M)', onclick: () => this.addComment() }, icon('comment')),
      h('button.icon-btn', { title: 'Histórico de versões', onclick: () => emit('open-history', this.docId) }, icon('clock')),
      this.lado ? h('button.icon-btn', { title: 'Fechar painel', onclick: () => emit('close-side') }, icon('x')) : null,
    );

    const parts = [h('div.crumbs', crumbs.join(' › ') || (manuscrito ? 'Manuscrito' : 'Notas e pesquisa')), h('div.title-row', title, tools), meta];
    if (manuscrito && this.showSynopsis) {
      const ta = h('textarea.synopsis', {
        placeholder: 'Resumo da cena: o que acontece, o que muda, qual o conflito…',
        value: n.sinopse || '',
        rows: 3,
        oninput: (e) => { n.sinopse = e.target.value; markBook(); },
      });
      parts.push(ta);
    }
    this.head.replaceChildren(...parts);
  }

  updateWordChip() {
    if (!this.docId || !this.wordChip) return;
    const f = findNode(this.docId);
    if (!f) return;
    const n = f.node;
    if (f.root === 'manuscrito') {
      const w = nodeWords(n);
      if (n.meta) {
        this.wordChip.firstChild.textContent = `${fmtNum(w)} / ${fmtNum(n.meta)}`;
        const bar = this.wordChip.querySelector('.mini-bar span');
        if (bar) bar.style.width = Math.min(100, Math.round((w / n.meta) * 100)) + '%';
      } else this.wordChip.textContent = `${fmtNum(w)} palavras`;
      const ri = readingInfo(w);
      this.wordChip.title = w ? `≈ ${ri.tempo} de leitura · ≈ ${ri.paginas} ${ri.paginas === 1 ? 'página' : 'páginas'} no livro impresso` : '';
    } else this.wordChip.textContent = `${fmtNum(docWords(n.id))} palavras`;
  }

  focusStart() {
    this.page.focus();
    const s = getSelection();
    s.removeAllRanges();
    const r = document.createRange();
    r.setStart(this.page.firstElementChild || this.page, 0);
    s.addRange(r);
  }

  // ---------- comandos de formatação ----------
  cmd(name, value) {
    this.page.focus();
    switch (name) {
      case 'h1': case 'h2': case 'h3': case 'p': case 'blockquote': {
        const cur = this.currentBlock();
        const tag = cur?.closest('h1,h2,h3,blockquote')?.tagName.toLowerCase();
        document.execCommand('formatBlock', false, tag === name ? 'p' : name);
        break;
      }
      case 'quebra':
        document.execCommand('insertHorizontalRule');
        break;
      case 'center': {
        const b = this.currentBlock();
        const centered = b && getComputedStyle(b).textAlign === 'center';
        document.execCommand(centered ? 'justifyLeft' : 'justifyCenter');
        break;
      }
      case 'limpar':
        document.execCommand('removeFormat');
        break;
      default:
        document.execCommand(name, false, value);
    }
    this.saveSoon();
  }

  currentBlock() {
    const s = getSelection();
    if (!s.rangeCount) return null;
    let n = s.anchorNode;
    if (!n || !this.page.contains(n)) return null;
    if (n.nodeType === 3) n = n.parentNode;
    while (n && n.parentNode !== this.page) n = n.parentNode;
    return n;
  }

  onKey(e) {
    const ctrl = e.ctrlKey || e.metaKey;
    if (e.key === 'F1' && !ctrl && !e.altKey && !e.shiftKey) { e.preventDefault(); this.inserirTravessao(); return; }
    if (ctrl && !e.altKey && !e.shiftKey && ['1', '2', '3'].includes(e.key)) { e.preventDefault(); this.cmd('h' + e.key); return; }
    if (ctrl && !e.altKey && e.key === '0') { e.preventDefault(); this.cmd('p'); return; }
    if (ctrl && e.altKey && e.key.toLowerCase() === 'm') { e.preventDefault(); this.addComment(); return; }
    if (ctrl && e.shiftKey && e.key === 'Enter') { e.preventDefault(); this.cmd('quebra'); return; }
    if (ctrl && e.key.toLowerCase() === 'e' && !e.shiftKey) { e.preventDefault(); this.cmd('center'); return; }
    if (e.key === 'Tab' && !ctrl) { e.preventDefault(); } // recuo é automático; Tab não insere nada
  }

  onPaste(e) {
    e.preventDefault();
    const dt = e.clipboardData;
    const html = dt.getData('text/html');
    const text = dt.getData('text/plain');
    if (html) {
      document.execCommand('insertHTML', false, sanitizeHtml(html, { keepComments: false }));
    } else if (text) {
      const paras = text.replace(/\r/g, '').split(/\n/);
      if (paras.length === 1) document.execCommand('insertText', false, text);
      else document.execCommand('insertHTML', false, paras.filter((x, i) => x.trim() || i === 0).map((x) => `<p>${esc(x.trim()) || '<br>'}</p>`).join(''));
    }
  }

  // ---------- modo máquina de escrever / foco ----------
  /** Mantém a linha em que se escreve perto do meio da tela (máquina de escrever, e no modo foco). */
  typewriter() {
    const noFoco = revisao.foco && configFoco().centralizar !== false && !this.lado;
    if ((!revisao.maquina && !noFoco) || document.activeElement !== this.page) return;
    const s = getSelection();
    if (!s.rangeCount) return;
    const r = s.getRangeAt(0).cloneRange();
    let rect = r.getClientRects()[0];
    // parágrafo vazio (logo depois do Enter) não tem retângulo do cursor: usa o do parágrafo
    if (!rect || (!rect.height && !rect.width)) { const b = this.currentBlock(); rect = b?.getBoundingClientRect(); }
    if (!rect) return;
    const sr = this.scroller.getBoundingClientRect();
    const target = sr.top + sr.height * 0.45;
    const delta = rect.top - target;
    if (Math.abs(delta) > 4) this.scroller.scrollBy({ top: delta, behavior: 'auto' });
  }

  /** F1: travessão. No começo do parágrafo "— ", no meio da frase " — ". */
  inserirTravessao() {
    const s = getSelection();
    if (!s.rangeCount || !this.page.contains(s.anchorNode)) return;
    const b = this.currentBlock();
    let antes = '';
    if (b) {
      const r = document.createRange();
      r.setStart(b, 0);
      r.setEnd(s.anchorNode, s.anchorOffset);
      antes = r.toString();
    }
    const comeco = !antes.trim();
    const temEspacoAntes = /\s$/.test(antes);
    const texto = comeco || temEspacoAntes ? '— ' : ' — ';
    document.execCommand('insertText', false, texto);
  }

  updateFocusDim() {
    if (!revisao.foco || !this.docId) { setHL(this.key, 'foco-dim', []); return; }
    const b = this.currentBlock();
    if (!b) return;
    const ranges = [];
    const before = document.createRange();
    before.setStart(this.page, 0);
    before.setEndBefore(b);
    const after = document.createRange();
    after.setStartAfter(b);
    after.setEnd(this.page, this.page.childNodes.length);
    ranges.push(before, after);
    setHL(this.key, 'foco-dim', ranges);
  }

  // ---------- análise: nomes, repetições, frases longas, advérbios ----------
  _analyze() {
    if (!this.docId) { for (const n of HL_NAMES) if (n !== 'busca' && n !== 'busca-atual') setHL(this.key, n, []); return; }
    const blocks = textBlocks(this.page);
    const idx = getNameIndex();

    // nomes de personagens, lugares e objetos
    const nomes = [];
    this.nameRanges = [];
    if (idx) {
      for (const b of blocks) {
        idx.re.lastIndex = 0;
        for (const m of b.text.matchAll(idx.re)) {
          const r = rangeFor(b, m.index, m.index + m[0].length);
          this.nameRanges.push({ r, id: idx.map.get(m[0].toLocaleLowerCase('pt-BR')) });
          nomes.push(r);
        }
      }
    }
    setHL(this.key, 'nomes', revisao.nomes ? nomes : []);

    // nomes escritos diferente das fichas ("Tomaz" quando o personagem é "Tomás")
    const erradas = [];
    this.typoRanges = [];
    if (revisao.nomes) {
      for (const b of blocks) {
        for (const m of wordsIn(b.text)) {
          const sug = typoFor(m[0]);
          if (!sug) continue;
          const r = rangeFor(b, m.index, m.index + m[0].length);
          this.typoRanges.push({ r, word: m[0], sug });
          erradas.push(r);
        }
      }
    }
    setHL(this.key, 'nome-errado', erradas);

    // diálogos: falas em destaque leve e avisos de pontuação
    const falas = [];
    const dlgProbs = [];
    this.dialogProbs = [];
    if (revisao.dialogo) {
      const style = bookStyle();
      for (const b of blocks) {
        const r = analyzePara(b.text, style);
        for (const [s, e] of r.fala) falas.push(rangeFor(b, s, e));
        for (const p of r.prob) {
          const rg = rangeFor(b, p.s, p.e);
          this.dialogProbs.push({ r: rg, p });
          dlgProbs.push(rg);
        }
      }
    }
    setHL(this.key, 'dialogo', falas);
    setHL(this.key, 'dialogo-erro', dlgProbs);

    // palavras repetidas próximas
    const rep = [];
    if (revisao.repeticao) {
      const janela = Number(S.book.config.repeticaoJanela) || 40;
      const last = new Map();
      const marked = new Set();
      let i = 0;
      const toks = [];
      // Nomes próprios (com maiúscula no meio da frase) e nomes das fichas não contam:
      // é normal o nome de um personagem se repetir.
      const proprios = new Set();
      const idxNomes = getNameIndex();
      if (idxNomes) for (const k of idxNomes.map.keys()) for (const p of k.split(/\s+/)) proprios.add(p);
      for (const b of blocks) {
        for (const m of wordsIn(b.text)) {
          if (/^\p{Lu}/u.test(m[0]) && !/(^|[.!?…:;—–"“«]\s*)$/u.test(b.text.slice(0, m.index))) proprios.add(m[0].toLocaleLowerCase('pt-BR'));
        }
      }
      for (const b of blocks) {
        for (const m of wordsIn(b.text)) {
          const w = m[0].toLocaleLowerCase('pt-BR');
          toks.push({ b, s: m.index, e: m.index + m[0].length });
          if (w.length >= 3 && !STOP.has(w) && !proprios.has(w) && !/^\d+$/.test(w)) {
            if (last.has(w) && i - last.get(w) <= janela) { marked.add(last.get(w)); marked.add(i); }
            last.set(w, i);
          }
          i++;
        }
      }
      for (const k of marked) { const t = toks[k]; rep.push(rangeFor(t.b, t.s, t.e)); }
    }
    setHL(this.key, 'repeticao', rep);

    // frases longas
    const longas = [];
    if (revisao.longa) {
      const limite = Number(S.book.config.frasesLongas) || 35;
      for (const b of blocks) {
        const re = /[^.!?…]+(?:[.!?…]+["”’»)]*|$)/gu;
        for (const m of b.text.matchAll(re)) {
          if (countWords(m[0]) > limite) {
            const lead = m[0].length - m[0].trimStart().length;
            longas.push(rangeFor(b, m.index + lead, m.index + m[0].trimEnd().length));
          }
        }
      }
    }
    setHL(this.key, 'longa', longas);

    // advérbios terminados em -mente
    const adv = [];
    if (revisao.adverbio) {
      for (const b of blocks) {
        for (const m of b.text.matchAll(/(?<![\p{L}])\p{L}{2,}mente(?![\p{L}])/giu)) {
          if (!NOT_ADVERB.has(m[0].toLocaleLowerCase('pt-BR'))) adv.push(rangeFor(b, m.index, m.index + m[0].length));
        }
      }
    }
    setHL(this.key, 'adverbio', adv);
    this.stats = { nomes: erradas.length, dialogo: dlgProbs.length, repeticao: rep.length, longa: longas.length, adverbio: adv.length };
    this.updateFocusDim();
    this.updateWordChip();
    emit('analysis', this);
  }

  setSearchHighlights(ranges, current) {
    setHL(this.key, 'busca', ranges);
    setHL(this.key, 'busca-atual', current ? [current] : []);
  }

  // ---------- clique em nome: abre a ficha ----------
  onClick(e) {
    const t = e.target.closest?.('.cmt');
    if (t) this.focusCommentCard(t.dataset.c);
    if (!revisao.nomes) return;
    const pos = document.caretPositionFromPoint?.(e.clientX, e.clientY);
    if (!pos) return;
    const inRange = (r) => { try { return r.isPointInRange(pos.offsetNode, pos.offset) && r.toString().length; } catch { return false; } };
    const anchorFor = (r) => {
      const rect = r.getBoundingClientRect();
      const a = h('div', { style: { position: 'fixed', left: rect.left + 'px', top: rect.top + 'px', width: rect.width + 'px', height: rect.height + 'px', pointerEvents: 'none' } });
      document.body.append(a);
      return a;
    };
    const dp = this.dialogProbs?.find((x) => inRange(x.r));
    if (dp) {
      const anchor = anchorFor(dp.r);
      emit('dialog-prob', { p: dp.p, range: dp.r, editor: this, anchor, cleanup: () => anchor.remove() });
      return;
    }
    const typo = this.typoRanges?.find((x) => inRange(x.r));
    if (typo) {
      const anchor = anchorFor(typo.r);
      emit('name-typo', { ...typo, range: typo.r, editor: this, anchor, cleanup: () => anchor.remove() });
      return;
    }
    if (!this.nameRanges?.length) return;
    const hit = this.nameRanges.find(({ r }) => {
      try { return r.isPointInRange(pos.offsetNode, pos.offset) && r.toString().length; } catch { return false; }
    });
    if (!hit) return;
    if (e.ctrlKey || e.metaKey) { emit('open-ficha', hit.id); return; }
    const rect = hit.r.getBoundingClientRect();
    const anchor = h('div', { style: { position: 'fixed', left: rect.left + 'px', top: rect.top + 'px', width: rect.width + 'px', height: rect.height + 'px', pointerEvents: 'none' } });
    document.body.append(anchor);
    emit('ficha-card', { id: hit.id, anchor, cleanup: () => anchor.remove() });
  }

  // ---------- comentários na margem ----------
  addComment() {
    if (!this.docId) return;
    this.page.focus();
    const s = getSelection();
    if (!s.rangeCount || !this.page.contains(s.anchorNode)) return;
    if (s.isCollapsed) {
      s.modify('move', 'backward', 'word');
      s.modify('extend', 'forward', 'word');
    }
    let r = s.getRangeAt(0);
    const blockOf = (n) => { while (n && n.parentNode !== this.page) n = n.parentNode; return n; };
    const b1 = blockOf(r.startContainer);
    const b2 = blockOf(r.endContainer);
    if (b1 !== b2) {
      // limita ao primeiro parágrafo
      r = r.cloneRange();
      r.setEnd(b1, b1.childNodes.length);
    }
    if (!r.toString().trim()) { toast('Selecione o trecho que quer comentar.'); return; }
    const id = uid('c');
    const span = document.createElement('span');
    span.className = 'cmt';
    span.dataset.c = id;
    span.append(r.extractContents());
    r.insertNode(span);
    S.book.comentarios[id] = { doc: this.docId, texto: '', criado: Date.now() };
    markBook();
    this.save();
    this.layoutRail();
    setTimeout(() => this.focusCommentCard(id, true), 30);
  }

  removeComment(id) {
    const span = this.page.querySelector(`.cmt[data-c="${id}"]`);
    if (span) span.replaceWith(...span.childNodes);
    delete S.book.comentarios[id];
    markBook();
    this.save();
    this.layoutRail();
  }

  focusCommentCard(id, edit = false) {
    for (const c of this.rail.children) c.classList.toggle('active', c.dataset.c === id);
    for (const s of this.page.querySelectorAll('.cmt')) s.classList.toggle('active', s.dataset.c === id);
    const card = this.rail.querySelector(`[data-c="${id}"]`);
    if (edit) card?.querySelector('textarea')?.focus();
  }

  layoutRail() {
    const spans = [...this.page.querySelectorAll('.cmt')];
    this.wrap.classList.toggle('has-comments', spans.length > 0);
    this.container.classList.toggle('pane-has-comments', spans.length > 0);
    const seen = new Set();
    const cards = new Map([...this.rail.children].map((c) => [c.dataset.c, c]));
    let bottom = 0;
    const base = this.page.offsetTop;
    for (const s of spans) {
      const id = s.dataset.c;
      if (seen.has(id)) continue;
      seen.add(id);
      const data = S.book.comentarios[id] ||= { doc: this.docId, texto: '', criado: Date.now() };
      let card = cards.get(id);
      if (!card) {
        const ta = h('textarea', {
          rows: 1, placeholder: 'Escreva o comentário…', value: data.texto,
          oninput: (e) => { data.texto = e.target.value; markBook(); autosize(e.target); this.layoutRail(); },
          onfocus: () => this.focusCommentCard(id),
        });
        card = h('div.cmt-card', { dataset: { c: id } },
          ta,
          h('div.cmt-foot',
            h('span', new Date(data.criado).toLocaleDateString('pt-BR')),
            h('button.link', { title: 'Remover comentário (o texto fica)', onclick: () => this.removeComment(id) }, 'Resolver'),
          ),
        );
        card.addEventListener('mouseenter', () => s.classList.add('hover'));
        card.addEventListener('mouseleave', () => s.classList.remove('hover'));
        card.addEventListener('click', (e) => {
          if (e.target.tagName === 'BUTTON') return;
          this.focusCommentCard(id);
        });
        this.rail.append(card);
        requestAnimationFrame(() => autosize(ta));
      }
      const top = Math.max(base + s.offsetTop - 6, bottom);
      card.style.top = top + 'px';
      bottom = top + card.offsetHeight + 8;
      cards.delete(id);
    }
    for (const c of cards.values()) c.remove();
  }

  // ---------- seleção ----------
  selectionWords() {
    const s = getSelection();
    if (!s.rangeCount || s.isCollapsed || !this.page.contains(s.anchorNode)) return 0;
    return countWords(s.toString());
  }
}

function autosize(ta) { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; }

export let activeEditor = null;
export function setActiveEditor(e) { activeEditor = e; }
export function refreshAllEditors() { for (const e of editors) { e.applyConfig(); e.analyze(); e.layoutRail(); } }

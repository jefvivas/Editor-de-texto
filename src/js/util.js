// Utilitários gerais da interface.

// Itens vazios (null/false) nunca devem virar o texto "null" na tela.
for (const proto of [Element.prototype, DocumentFragment.prototype]) {
  for (const m of ['append', 'prepend', 'replaceChildren']) {
    const orig = proto[m];
    proto[m] = function (...items) { return orig.apply(this, items.filter((x) => x != null && x !== false)); };
  }
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function uid(prefix = '') {
  return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

export function esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export function debounce(fn, ms) {
  let t;
  const d = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  d.cancel = () => clearTimeout(t);
  d.now = (...a) => { clearTimeout(t); fn(...a); };
  return d;
}

/** Cria elemento: h('div.classe#id', {attrs}, ...filhos) */
export function h(tag, attrs, ...children) {
  const m = tag.match(/^([a-z0-9-]+)?((?:[.#][\w-]+)*)$/i);
  const el = document.createElement(m[1] || 'div');
  for (const part of (m[2] || '').match(/[.#][\w-]+/g) || []) {
    if (part[0] === '.') el.classList.add(part.slice(1)); else el.id = part.slice(1);
  }
  if (attrs && (typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs))) {
    children.unshift(attrs);
    attrs = null;
  }
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'value') el.value = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'style' && typeof v === 'object') {
      for (const [sk, sv] of Object.entries(v)) {
        if (sv == null) continue;
        if (sk.startsWith('--')) el.style.setProperty(sk, sv); else el.style[sk] = sv;
      }
    }
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

// ---------- contagem de palavras ----------
const WORD_RE = /[\p{L}\p{N}]+(?:[-'’][\p{L}\p{N}]+)*/gu;
export function countWords(text) {
  if (!text) return 0;
  let n = 0;
  WORD_RE.lastIndex = 0;
  while (WORD_RE.exec(text)) n++;
  return n;
}
export function wordsIn(text) {
  return [...String(text).matchAll(WORD_RE)];
}

const scratch = document.implementation.createHTMLDocument('');
/** Texto puro de um HTML (sem executar nada). */
export function htmlToText(html) {
  const div = scratch.createElement('div');
  div.innerHTML = String(html || '').replace(/<\/(p|h[1-6]|blockquote|li|div)>/gi, '</$1>\n').replace(/<br\s*\/?>/gi, '\n');
  return div.textContent;
}
export function parseHtml(html) {
  const div = scratch.createElement('div');
  div.innerHTML = html || '';
  return div;
}

// ---------- limpeza de HTML colado / salvo ----------
const ALLOWED = new Set(['P', 'BR', 'B', 'STRONG', 'I', 'EM', 'U', 'H1', 'H2', 'H3', 'BLOCKQUOTE', 'HR', 'UL', 'OL', 'LI', 'SPAN', 'S', 'SUP', 'SUB']);
const BLOCKS = new Set(['P', 'H1', 'H2', 'H3', 'BLOCKQUOTE', 'HR', 'UL', 'OL', 'LI', 'DIV']);
const RENAME = { STRONG: 'b', EM: 'i', DIV: 'p', H4: 'h3', H5: 'h3', H6: 'h3', ARTICLE: 'p', SECTION: 'p' };

export function sanitizeHtml(html, { keepComments = true } = {}) {
  const src = parseHtml(html);
  const out = scratch.createElement('div');

  function walk(node, target) {
    for (const child of [...node.childNodes]) {
      if (child.nodeType === 3) { target.append(child.textContent.replace(/[\r\n]+/g, ' ')); continue; }
      if (child.nodeType !== 1) continue;
      let tag = child.tagName;
      if (/^(SCRIPT|STYLE|META|LINK|TITLE|HEAD|IFRAME|OBJECT|svg|SVG|IMG|TEMPLATE)$/.test(tag)) continue;
      const style = child.getAttribute('style') || '';
      // Word/Docs costumam usar <span style="font-weight:bold">
      const isBold = /font-weight:\s*(bold|[6-9]00)/i.test(style);
      const isItalic = /font-style:\s*italic/i.test(style);
      const isUnder = /text-decoration[^;]*underline/i.test(style);
      if (RENAME[tag]) tag = RENAME[tag].toUpperCase();
      if (tag === 'SPAN' && child.classList.contains('cmt') && keepComments) {
        const s = scratch.createElement('span');
        s.className = 'cmt';
        s.dataset.c = child.dataset.c || '';
        walk(child, s);
        target.append(s);
        continue;
      }
      if (!ALLOWED.has(tag) || tag === 'SPAN') {
        let t = target;
        if (isBold) { const b = scratch.createElement('b'); t.append(b); t = b; }
        if (isItalic) { const i = scratch.createElement('i'); t.append(i); t = i; }
        if (isUnder) { const u = scratch.createElement('u'); t.append(u); t = u; }
        walk(child, t);
        if (BLOCKS.has(child.tagName)) target.append(scratch.createElement('br'));
        continue;
      }
      const el = scratch.createElement(tag.toLowerCase());
      const align = (child.getAttribute('style') || '').match(/text-align:\s*(center|right|justify)/i);
      if (align && /^(P|H1|H2|H3)$/.test(tag)) el.style.textAlign = align[1].toLowerCase();
      if (child.classList.contains('quebra')) el.className = 'quebra';
      walk(child, el);
      target.append(el);
    }
  }
  walk(src, out);
  return normalizeBlocks(out).innerHTML;
}

/** Garante que o conteúdo é uma sequência de blocos (texto solto vira <p>). */
export function normalizeBlocks(root) {
  const blocks = /^(P|H1|H2|H3|BLOCKQUOTE|HR|UL|OL)$/;
  let p = null;
  for (const n of [...root.childNodes]) {
    if (n.nodeType === 1 && blocks.test(n.tagName)) { p = null; continue; }
    if (n.nodeType === 1 && n.tagName === 'BR') { p = null; n.remove(); continue; }
    if (n.nodeType === 3 && !n.textContent.trim() && !p) { n.remove(); continue; }
    if (!p) { p = n.ownerDocument.createElement('p'); root.insertBefore(p, n); }
    p.append(n);
  }
  // <br> soltos dentro de parágrafos colados viram parágrafos separados
  for (const para of [...root.querySelectorAll(':scope > p')]) {
    if (!para.querySelector(':scope > br')) continue;
    const parts = [[]];
    for (const c of [...para.childNodes]) {
      if (c.nodeType === 1 && c.tagName === 'BR') parts.push([]); else parts[parts.length - 1].push(c);
    }
    const nonEmpty = parts.filter((x) => x.some((c) => c.textContent.trim()));
    if (nonEmpty.length < 2) continue;
    for (const nodes of nonEmpty) {
      const np = root.ownerDocument.createElement('p');
      if (para.style.textAlign) np.style.textAlign = para.style.textAlign;
      np.append(...nodes);
      root.insertBefore(np, para);
    }
    para.remove();
  }
  return root;
}

// ---------- texto com mapa de posições (para destaque e busca) ----------
const BLOCK_SEL = 'p, h1, h2, h3, li, blockquote';

/** Para cada bloco, junta o texto dos nós e guarda onde cada pedaço começa. */
export function textBlocks(root) {
  const blocks = [];
  const els = root.querySelectorAll(BLOCK_SEL);
  for (const el of els) {
    if (el.tagName === 'BLOCKQUOTE' && el.querySelector(BLOCK_SEL)) continue;
    if ((el.tagName === 'UL' || el.tagName === 'OL')) continue;
    const nodes = [];
    let text = '';
    const tw = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = tw.nextNode())) {
      nodes.push({ node: n, start: text.length });
      text += n.textContent;
    }
    blocks.push({ el, text, nodes });
  }
  return blocks;
}

export function posAt(block, offset, preferEnd = false) {
  const { nodes } = block;
  if (!nodes.length) return { node: block.el, offset: 0 };
  for (let i = 0; i < nodes.length; i++) {
    const { node, start } = nodes[i];
    const end = start + node.textContent.length;
    if (offset < end || (offset === end && (preferEnd || i === nodes.length - 1))) {
      return { node, offset: offset - start };
    }
  }
  const last = nodes[nodes.length - 1];
  return { node: last.node, offset: last.node.textContent.length };
}

export function rangeFor(block, start, end) {
  const doc = block.el.ownerDocument;
  const r = doc.createRange();
  const a = posAt(block, start, false);
  const b = posAt(block, end, true);
  r.setStart(a.node, a.offset);
  r.setEnd(b.node, b.offset);
  return r;
}

// ---------- busca: monta a expressão ----------
export function buildRegex({ buscar, modo = 'texto', maiusculas = false, palavraInteira = false }) {
  if (!buscar) return null;
  let src;
  if (modo === 'regex') src = buscar;
  else if (modo === 'curinga') {
    src = buscar.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[\\s\\S]*?').replace(/\?/g, '.');
  } else src = buscar.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (palavraInteira) src = `(?<![\\p{L}\\p{N}])(?:${src})(?![\\p{L}\\p{N}])`;
  try {
    return new RegExp(src, 'gu' + (maiusculas ? '' : 'i'));
  } catch (e) {
    return { erro: e.message };
  }
}

/** Expande $1, $&, $$ e \n na substituição. */
export function expandReplacement(repl, m, modo) {
  if (modo !== 'regex') return repl;
  return repl.replace(/\$(\$|&|\d{1,2}|<[^>]+>)/g, (all, k) => {
    if (k === '$') return '$';
    if (k === '&') return m[0];
    if (k[0] === '<') return m.groups?.[k.slice(1, -1)] ?? '';
    return m[Number(k)] ?? '';
  });
}

/**
 * Substitui dentro de um elemento, respeitando a formatação.
 * Retorna o número de substituições feitas.
 */
export function replaceInElement(root, re, repl, modo, onlyFirst = false, formato = '') {
  let count = 0;
  for (const block of textBlocks(root)) {
    re.lastIndex = 0;
    const matches = [...block.text.matchAll(re)].filter((m) => m[0].length > 0);
    if (!matches.length) continue;
    const list = onlyFirst ? matches.slice(0, 1) : matches;
    for (let i = list.length - 1; i >= 0; i--) {
      const m = list[i];
      const r = rangeFor(block, m.index, m.index + m[0].length);
      const text = repl == null ? m[0] : expandReplacement(repl, m, modo);
      const doc = root.ownerDocument;
      if (formato) {
        // aplica (ou tira) formatação no trecho encontrado
        const frag = r.extractContents();
        if (formato.startsWith('-')) {
          const tag = formato.slice(1);
          for (const el of [...frag.querySelectorAll(tag === 'i' ? 'i, em' : tag === 'b' ? 'b, strong' : tag)]) el.replaceWith(...el.childNodes);
          const holder = doc.createElement('span');
          holder.append(text !== m[0] ? doc.createTextNode(text) : frag);
          // se o trecho estava dentro de uma tag inteira, divide a tag ao redor
          r.insertNode(holder);
          const outer = holder.parentElement.closest(tag === 'i' ? 'i, em' : tag === 'b' ? 'b, strong' : tag);
          if (outer && block.el.contains(outer)) splitAround(outer, holder);
          holder.replaceWith(...holder.childNodes);
        } else {
          const el = doc.createElement(formato);
          el.append(text !== m[0] ? doc.createTextNode(text) : frag);
          r.insertNode(el);
        }
      } else {
        r.deleteContents();
        if (text) r.insertNode(doc.createTextNode(text));
      }
      count++;
    }
    block.el.normalize();
    for (const el of block.el.querySelectorAll('b, i, u, em, strong, s')) if (!el.textContent) el.remove();
    if (onlyFirst) break;
  }
  return count;
}

/** Tira `inner` de dentro de `outer`, dividindo `outer` em duas partes. */
function splitAround(outer, inner) {
  const doc = outer.ownerDocument;
  const before = doc.createRange();
  before.setStartBefore(outer.firstChild);
  before.setEndBefore(inner);
  const after = doc.createRange();
  after.setStartAfter(inner);
  after.setEndAfter(outer.lastChild);
  const a = outer.cloneNode(false); a.append(before.extractContents());
  const c = outer.cloneNode(false); c.append(after.extractContents());
  outer.before(a);
  outer.after(c);
  outer.replaceWith(inner);
  if (!a.textContent) a.remove();
  if (!c.textContent) c.remove();
}

export function replaceInHtml(html, re, repl, modo, formato = '') {
  const div = parseHtml(html);
  const n = replaceInElement(div, re, repl, modo, false, formato);
  return { html: div.innerHTML, n };
}

// ---------- datas ----------
export function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function fmtDateTime(ts) {
  return new Date(ts).toLocaleString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}
export function fmtNum(n) { return Number(n || 0).toLocaleString('pt-BR'); }

export function plural(n, um, varios) { return `${fmtNum(n)} ${n === 1 ? um : varios}`; }

// Palavras muito comuns, ignoradas na contagem de repetições e de palavras mais usadas.
export const STOPWORDS = new Set(('que não com por uma uns dos das nos nas era foi seu sua ele ela mas sem até lhe já tão meu teu aos pra ter ser vez são mim tua sou vai vou bem num ali há essa esse isso ' + 'para como mais pelo pela pelos pelas esse essa esses essas isso este esta estes estas isto aquele aquela aquilo eles elas seus suas minha minhas meus muito muita muitos muitas quando onde porque pois então ainda também sobre entre depois antes tinha tinham estava estavam eram havia numa umas você vocês tudo nada cada outro outra outros outras mesmo mesma mesmos mesmas apenas agora aqui assim sempre nunca qual quais quem cujo cuja toda todo todos todas está estão será seria tem têm teve foram fosse fazer feito pode podia nossa nosso dela dele delas deles nela nele num não sim com sem por que uma uns ser ter das dos nas nos lhe lhes até lá só já ali isso').split(' '));

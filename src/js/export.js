// Exportação: Word (manuscrito ou livro), PDF, ePub, HTML, texto e Markdown.
import { h, parseHtml, sanitizeHtml, esc, fmtNum, htmlToText } from './util.js';
import { S, getDoc, bookWords, findNode, markBook, flush } from './store.js';
import { modal, toast, icon } from './ui.js';
import { editors } from './editor.js';

const FORMATS = [
  { k: 'docx-ms', ext: 'docx', nome: 'Manuscrito (Word)', desc: 'Formato padrão para enviar a editoras e agentes: Times 12, espaço duplo, cabeçalho com nome e página.' },
  { k: 'docx', ext: 'docx', nome: 'Livro (Word)', desc: 'Fonte do livro, espaçamento 1,5, capítulos em páginas novas.' },
  { k: 'pdf', ext: 'pdf', nome: 'PDF', desc: 'Pronto para ler ou imprimir, com páginas numeradas e sumário nos marcadores.' },
  { k: 'epub', ext: 'epub', nome: 'ePub', desc: 'Livro digital para Kindle (via Enviar para Kindle), Kobo, Apple Livros.' },
  { k: 'html', ext: 'html', nome: 'Página HTML', desc: 'Abre em qualquer navegador.' },
  { k: 'md', ext: 'md', nome: 'Markdown', desc: 'Texto com marcações simples.' },
  { k: 'txt', ext: 'txt', nome: 'Texto simples', desc: 'Só o texto, sem formatação.' },
  { k: 'json', ext: 'json', nome: 'Backup completo', desc: 'Um único arquivo com tudo: textos, fichas, linha do tempo e configurações.' },
];

const opts = { formato: 'docx-ms', rosto: true, titulosCena: false, escopo: '', tamanho: 'A5' };

export function openExport(currentId) {
  modal({
    titulo: 'Exportar livro',
    largura: 760,
    corpo: (body, close) => {
      const draw = () => {
        const grid = h('div.fmt-grid', FORMATS.map((f) => h('button.fmt', {
          class: 'fmt' + (opts.formato === f.k ? ' on' : ''),
          onclick: () => { opts.formato = f.k; draw(); },
        }, h('b', f.nome), h('small', f.desc))));
        const scopes = [h('option', { value: '' }, 'Livro todo')];
        const add = (list, d) => { for (const n of list) { if (n.tipo !== 'cena') scopes.push(h('option', { value: n.id, selected: opts.escopo === n.id }, ' '.repeat(d) + n.titulo)); add(n.filhos || [], d + 1); } };
        add(S.book.manuscrito, 0);
        const isJson = opts.formato === 'json';
        body.replaceChildren(
          h('div.exp-meta',
            h('label.field', h('span.lbl', 'Título'), h('input.input', { value: S.book.titulo, oninput: (e) => { S.book.titulo = e.target.value; markBook(); } })),
            h('label.field', h('span.lbl', 'Autor(a)'), h('input.input', { value: S.book.autor || '', placeholder: 'Seu nome', oninput: (e) => { S.book.autor = e.target.value; markBook(); } })),
          ),
          grid,
          isJson ? null : h('div.exp-opts',
            h('label.field', h('span.lbl', 'O que exportar'), h('select.input', { onchange: (e) => { opts.escopo = e.target.value; } }, scopes)),
            opts.formato === 'pdf' ? h('label.field', h('span.lbl', 'Tamanho da página'), h('select.input', { onchange: (e) => { opts.tamanho = e.target.value; } },
              [['A5', 'A5 (livro)'], ['livro', '14 × 21 cm'], ['A4', 'A4'], ['Letter', 'Carta']].map(([k, l]) => h('option', { value: k, selected: opts.tamanho === k }, l)))) : null,
            h('label.check', h('input', { type: 'checkbox', checked: opts.rosto, onchange: (e) => { opts.rosto = e.target.checked; } }), 'Folha de rosto'),
            h('label.check', h('input', { type: 'checkbox', checked: opts.titulosCena, onchange: (e) => { opts.titulosCena = e.target.checked; } }), 'Mostrar títulos das cenas'),
            h('label.field', h('span.lbl', 'Separador de cenas'), h('input.input', { value: S.book.config.separador, style: { width: '120px' }, oninput: (e) => { S.book.config.separador = e.target.value; markBook(); } })),
          ),
          h('p.muted.small', 'Textos marcados como “fora da exportação” na barra lateral não entram. Comentários nunca entram.'),
        );
      };
      draw();
    },
    botoes: [
      { texto: 'Cancelar', valor: null },
      { texto: 'Exportar', primario: true, onclick: async (close) => { close(); await doExport(); } },
    ],
  });
}

export async function doExport(destino) {
  for (const e of editors) e.save();
  await flush();
  const f = FORMATS.find((x) => x.k === opts.formato);
  const nome = (S.book.titulo || 'Livro').replace(/[<>:"/\\|?*]/g, '');
  const secs = compile();
  let payload;
  switch (opts.formato) {
    case 'docx':
    case 'docx-ms':
      payload = { blocos: toBlocks(secs), titulo: S.book.titulo, autor: S.book.autor, manuscrito: opts.formato === 'docx-ms', fonte: S.book.config.fonte, separador: S.book.config.separador, recuo: true };
      break;
    case 'pdf':
      payload = { html: toHtmlDoc(secs, true), tamanho: opts.tamanho === 'livro' ? { width: 5.51, height: 8.27 } : opts.tamanho, titulo: S.book.titulo };
      break;
    case 'epub':
      payload = { titulo: S.book.titulo, autor: S.book.autor, capitulos: toEpub(secs) };
      break;
    case 'html':
      payload = { texto: toHtmlDoc(secs, false) };
      break;
    case 'md':
      payload = { texto: toMarkdown(secs) };
      break;
    case 'txt':
      payload = { texto: toText(secs) };
      break;
    case 'json':
      payload = { texto: JSON.stringify({ livro: S.book, textos: Object.fromEntries(S.docs), fichas: S.fichas, linhaDoTempo: S.tempo, exportado: new Date().toISOString() }, null, 1) };
      break;
  }
  if (destino) payload.destino = destino;
  try {
    const file = await api.exportar(f.ext, nome, payload);
    if (file) toast(`Exportado: ${file.split(/[\\/]/).pop()}`, { acao: 'Mostrar na pasta', onAcao: () => api.shell.showFolder(file), tempo: 7000 });
    return file;
  } catch (e) {
    console.error(e);
    toast('Não foi possível exportar: ' + e.message, { tipo: 'err', tempo: 8000 });
    return null;
  }
}
export function setExportOptions(o) { Object.assign(opts, o); }

const TAMANHOS = {
  '14x21': { width: 5.51, height: 8.27 },
  '16x23': { width: 6.3, height: 9.06 },
  a5: 'A5',
  bolso: { width: 4.33, height: 7.09 },
  manuscrito: 'A4',
};

/** Abre o livro paginado, no formato escolhido em Metas, numa janela de prévia. */
export async function previewPrint({ fecharEm } = {}) {
  for (const e of editors) e.save();
  await flush();
  const antes = { ...opts };
  Object.assign(opts, { escopo: '', rosto: true, titulosCena: false });
  try {
    const secs = compile();
    if (!secs.some((s) => s.html)) { toast('O livro ainda não tem texto para mostrar.'); return null; }
    toast('Montando a prévia…', { tempo: 1500 });
    const r = await api.previa({
      html: toHtmlDoc(secs, true),
      tamanho: TAMANHOS[S.book.config.formatoPagina] || TAMANHOS['14x21'],
      titulo: S.book.titulo,
      fecharEm,
    });
    return r;
  } catch (e) {
    console.error(e);
    toast('Não foi possível montar a prévia: ' + e.message, { tipo: 'err' });
    return null;
  } finally {
    Object.assign(opts, antes);
  }
}

// ---------- montagem do livro ----------
// Seções: { nivel: 0 parte | 1 capítulo | 2 cena, titulo, html, quebraAntes }
function compile() {
  const out = [];
  const root = opts.escopo ? [findNode(opts.escopo)?.node].filter(Boolean) : S.book.manuscrito;
  const visit = (node) => {
    if (node.exportar === false) return;
    const html = cleanHtml(getDoc(node.id));
    const hasText = htmlToText(html).trim().length > 0;
    out.push({ nivel: node.tipo === 'parte' ? 0 : node.tipo === 'capitulo' ? 1 : 2, titulo: node.titulo, html: hasText ? html : '' });
    for (const c of node.filhos || []) visit(c);
  };
  root.forEach(visit);
  // quebra de cena entre dois trechos de texto sem título no meio
  let prevText = false;
  for (const s of out) {
    if (s.nivel < 2) { prevText = !!s.html; continue; }
    if (!s.html) continue;
    s.quebraAntes = prevText;
    prevText = true;
  }
  return out;
}

/** Remove comentários e coisas internas do HTML. */
function cleanHtml(html) {
  const div = parseHtml(sanitizeHtml(html));
  for (const s of div.querySelectorAll('span.cmt')) s.replaceWith(...s.childNodes);
  for (const p of div.querySelectorAll('p')) if (!p.textContent.trim() && !p.querySelector('br')) p.remove();
  // tira parágrafos vazios do começo e do fim
  while (div.firstElementChild && div.firstElementChild.tagName === 'P' && !div.firstElementChild.textContent.trim()) div.firstElementChild.remove();
  while (div.lastElementChild && div.lastElementChild.tagName === 'P' && !div.lastElementChild.textContent.trim()) div.lastElementChild.remove();
  return div.innerHTML;
}

function isBreakPara(el) {
  return el.tagName === 'HR' || (el.tagName === 'P' && /^\s*(\*\s*){3}\s*$|^\s*#\s*$/.test(el.textContent));
}

// ---------- Word ----------
function runs(el) {
  const out = [];
  const walk = (n, f) => {
    for (const c of n.childNodes) {
      if (c.nodeType === 3) { if (c.textContent) out.push({ x: c.textContent, ...f }); continue; }
      if (c.nodeType !== 1) continue;
      const t = c.tagName;
      if (t === 'BR') { out.push({ br: true }); continue; }
      walk(c, { b: f.b || t === 'B' || t === 'STRONG', i: f.i || t === 'I' || t === 'EM', u: f.u || t === 'U' });
    }
  };
  walk(el, {});
  return out;
}

function htmlBlocks(html) {
  const out = [];
  for (const el of parseHtml(html).children) {
    const align = el.style?.textAlign || '';
    if (isBreakPara(el)) out.push({ t: 'quebra' });
    else if (/^H[1-3]$/.test(el.tagName)) out.push({ t: 'h', nivel: Number(el.tagName[1]), runs: runs(el), align });
    else if (el.tagName === 'BLOCKQUOTE') {
      const inner = el.querySelectorAll('p');
      if (inner.length) for (const p of inner) out.push({ t: 'citacao', runs: runs(p) }); else out.push({ t: 'citacao', runs: runs(el) });
    } else if (el.tagName === 'UL' || el.tagName === 'OL') for (const li of el.querySelectorAll('li')) out.push({ t: 'li', runs: runs(li) });
    else if (!el.textContent.trim()) continue;
    else out.push({ t: 'p', runs: runs(el), align });
  }
  return out;
}

function toBlocks(secs) {
  const out = [];
  if (opts.rosto) out.push({ t: 'titulo', titulo: S.book.titulo, autor: S.book.autor, palavras: Math.round(bookWords() / 1000) * 1000 || bookWords() });
  for (const s of secs) {
    if (s.nivel === 0) out.push({ t: 'parte', texto: s.titulo });
    else if (s.nivel === 1) out.push({ t: 'capitulo', texto: s.titulo });
    else {
      if (s.quebraAntes && !opts.titulosCena) out.push({ t: 'quebra' });
      if (opts.titulosCena) out.push({ t: 'cena-titulo', texto: s.titulo });
    }
    out.push(...htmlBlocks(s.html));
  }
  return out;
}

// ---------- PDF e HTML ----------
function toHtmlDoc(secs, print) {
  const c = S.book.config;
  const sep = esc(c.separador || '* * *');
  let body = '';
  if (opts.rosto) body += `<section class="rosto"><h1 class="t">${esc(S.book.titulo)}</h1>${S.book.autor ? `<p class="a">${esc(S.book.autor)}</p>` : ''}</section>`;
  let first = !opts.rosto;
  for (const s of secs) {
    if (s.nivel === 0) body += `<h1 class="parte${first ? ' first' : ''}">${esc(s.titulo)}</h1>`;
    else if (s.nivel === 1) body += `<h2 class="cap${first ? ' first' : ''}">${esc(s.titulo)}</h2>`;
    else {
      if (s.quebraAntes && !opts.titulosCena) body += `<p class="quebra">${sep}</p>`;
      if (opts.titulosCena) body += `<h3>${esc(s.titulo)}</h3>`;
    }
    first = false;
    body += s.html.replace(/<hr\s*\/?>/g, `<p class="quebra">${sep}</p>`);
  }
  const font = JSON.stringify(c.fonte || 'Georgia');
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(S.book.titulo)}</title>
<style>
  body { font-family: ${font}, Georgia, serif; font-size: ${print ? '10.5pt' : '19px'}; line-height: 1.55; color: #111; ${print ? '' : 'max-width: 680px; margin: 3em auto; padding: 0 1.2em;'} }
  .rosto { text-align: center; ${print ? 'height: 92vh; display: flex; flex-direction: column; justify-content: center;' : 'margin: 4em 0 6em;'} page-break-after: always; }
  .rosto .t { font-size: 2.2em; font-weight: normal; margin: 0 0 .4em; }
  .rosto .a { font-size: 1.2em; text-indent: 0; text-align: center; }
  h1.parte { font-size: 1.8em; font-weight: normal; text-align: center; page-break-before: always; ${print ? 'padding-top: 35vh;' : 'margin-top: 3em;'} page-break-after: always; }
  h2.cap { font-size: 1.45em; font-weight: normal; text-align: center; page-break-before: always; margin: ${print ? '20vh' : '2.5em'} 0 1.6em; }
  h1.first, h2.first, .rosto + h1, .rosto + h2 { page-break-before: avoid; }
  h3 { font-size: 1.05em; margin: 1.6em 0 .6em; }
  p { margin: 0; text-indent: 1.4em; text-align: justify; hyphens: auto; orphans: 2; widows: 2; }
  h1 + p, h2 + p, h3 + p, p.quebra + p, blockquote + p, p:first-child { text-indent: 0; }
  p[style*="center"], p[style*="right"] { text-indent: 0; }
  p.quebra { text-align: center; text-indent: 0; margin: 1em 0; }
  blockquote { margin: .8em 2em; font-style: italic; }
  blockquote p { text-indent: 0; }
</style></head><body>${body}</body></html>`;
}

// ---------- ePub ----------
function toEpub(secs) {
  const sep = esc(S.book.config.separador || '* * *');
  const caps = [];
  let cur = null;
  const ser = new XMLSerializer();
  const xhtml = (html) => {
    const div = parseHtml(html.replace(/<hr\s*\/?>/g, `<p class="quebra">${sep}</p>`));
    return [...div.childNodes].map((n) => ser.serializeToString(n)).join('\n').replace(/ xmlns="http:\/\/www\.w3\.org\/1999\/xhtml"/g, '');
  };
  for (const s of secs) {
    if (s.nivel === 0) { cur = { nivel: 0, titulo: s.titulo, corpo: `<h1>${esc(s.titulo)}</h1>` }; caps.push(cur); }
    else if (s.nivel === 1) { cur = { nivel: 1, titulo: s.titulo, corpo: `<h2>${esc(s.titulo)}</h2>` }; caps.push(cur); }
    else {
      if (!cur) { cur = { nivel: 1, titulo: s.titulo, corpo: '' }; caps.push(cur); }
      if (s.quebraAntes && !opts.titulosCena) cur.corpo += `<p class="quebra">${sep}</p>`;
      if (opts.titulosCena) cur.corpo += `<h3>${esc(s.titulo)}</h3>`;
    }
    cur.corpo += xhtml(s.html);
  }
  return caps;
}

// ---------- texto e Markdown ----------
function toText(secs) {
  let out = opts.rosto ? `${S.book.titulo}\n${S.book.autor || ''}\n\n\n` : '';
  for (const s of secs) {
    if (s.nivel < 2) out += `\n\n${s.titulo.toUpperCase()}\n\n`;
    else {
      if (s.quebraAntes && !opts.titulosCena) out += `\n${S.book.config.separador}\n\n`;
      if (opts.titulosCena) out += `\n${s.titulo}\n\n`;
    }
    for (const el of parseHtml(s.html).children) {
      if (isBreakPara(el)) out += `\n${S.book.config.separador}\n\n`;
      else if (el.textContent.trim()) out += el.textContent.trim() + '\n\n';
    }
  }
  return out.replace(/\n{4,}/g, '\n\n\n').trim() + '\n';
}

function toMarkdown(secs) {
  const inline = (el) => {
    let s = '';
    for (const c of el.childNodes) {
      if (c.nodeType === 3) s += c.textContent.replace(/([*_`\\])/g, '\\$1');
      else if (c.nodeType === 1) {
        const t = c.tagName;
        const inner = inline(c);
        if (t === 'B' || t === 'STRONG') s += inner.trim() ? `**${inner}**` : inner;
        else if (t === 'I' || t === 'EM') s += inner.trim() ? `*${inner}*` : inner;
        else if (t === 'BR') s += '  \n';
        else s += inner;
      }
    }
    return s;
  };
  let out = opts.rosto ? `# ${S.book.titulo}\n\n${S.book.autor ? `*${S.book.autor}*\n\n` : ''}` : '';
  for (const s of secs) {
    if (s.nivel === 0) out += `\n# ${s.titulo}\n\n`;
    else if (s.nivel === 1) out += `\n## ${s.titulo}\n\n`;
    else {
      if (s.quebraAntes && !opts.titulosCena) out += '\n* * *\n\n';
      if (opts.titulosCena) out += `\n### ${s.titulo}\n\n`;
    }
    for (const el of parseHtml(s.html).children) {
      if (isBreakPara(el)) out += '* * *\n\n';
      else if (/^H[1-3]$/.test(el.tagName)) out += `${'#'.repeat(Number(el.tagName[1]) + 2)} ${el.textContent.trim()}\n\n`;
      else if (el.tagName === 'BLOCKQUOTE') out += '> ' + inline(el).trim().replace(/\n/g, '\n> ') + '\n\n';
      else if (el.tagName === 'UL' || el.tagName === 'OL') { for (const li of el.querySelectorAll('li')) out += `- ${inline(li).trim()}\n`; out += '\n'; }
      else if (el.textContent.trim()) out += inline(el).trim() + '\n\n';
    }
  }
  return out.replace(/\n{4,}/g, '\n\n\n').trim() + '\n';
}

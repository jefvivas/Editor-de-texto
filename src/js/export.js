// Exportação: Word (manuscrito ou livro), PDF, ePub, HTML, texto e Markdown.
import { h, parseHtml, sanitizeHtml, esc, fmtNum, htmlToText } from './util.js';
import { S, getDoc, bookWords, findNode, markBook, flush, bookRows, nodeWords, walk } from './store.js';
import { modal, toast, icon } from './ui.js';
import { editors } from './editor.js';
import { RE_DATA } from './importar.js';
import { capituloDe } from './cenainfo.js';

/**
 * Formatação de livro YA, a mesma da macro FormatarLivroYA do Word.
 * Vale para o Livro (Word), o PDF e a prévia impressa.
 */
export const ESTILO_LIVRO = {
  fonte: 'Garamond', corpo: 12, entrelinha: 1.2, recuoCm: 0.6,
  // página 14,8 × 21 cm, margens espelhadas (interna = lado da lombada)
  pagina: { larguraCm: 14.8, alturaCm: 21, topoCm: 2, baseCm: 2, internaCm: 2.2, externaCm: 1.8, cabecalhoCm: 1, rodapeCm: 1 },
  tituloCapitulo: 20, dataCapitulo: 11, numeroPagina: 10,
};
const estiloAtual = () => ({ ...ESTILO_LIVRO, ornamento: S.book.config.ornamento ?? '' });

const FORMATS = [
  { k: 'docx-ms', ext: 'docx', nome: 'Manuscrito (Word)', desc: 'Formato padrão para enviar a editoras e agentes: Times 12, espaço duplo, cabeçalho com nome e página.' },
  { k: 'docx', ext: 'docx', nome: 'Livro (Word)', desc: 'Livro YA: Garamond 12, página 14,8 × 21 cm com margens espelhadas, justificado com hifenização, capítulos em página nova e número de página.' },
  { k: 'pdf', ext: 'pdf', nome: 'PDF', desc: 'Com a mesma formatação do Livro (Word), pronto para ler ou imprimir, com sumário nos marcadores.' },
  { k: 'epub', ext: 'epub', nome: 'ePub', desc: 'Livro digital para Kindle (via Enviar para Kindle), Kobo, Apple Livros.' },
  { k: 'html', ext: 'html', nome: 'Página HTML', desc: 'Abre em qualquer navegador.' },
  { k: 'md', ext: 'md', nome: 'Markdown', desc: 'Texto com marcações simples.' },
  { k: 'txt', ext: 'txt', nome: 'Texto simples', desc: 'Só o texto, sem formatação.' },
  { k: 'json', ext: 'json', nome: 'Backup completo', desc: 'Um único arquivo com tudo: textos, fichas, linha do tempo e configurações.' },
];

const opts = { formato: 'docx', rosto: true, titulosCena: false, escopo: '', tamanho: 'livro', selecao: null }; // selecao: ids dos capítulos escolhidos (null = livro todo)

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
        const isJson = opts.formato === 'json';
        // escolher capítulos
        const linhas = bookRows(false);
        const unidades = linhas.filter((r) => !r.header && r.node.tipo !== 'parte');
        if (opts.selecao) opts.selecao = opts.selecao.filter((id) => unidades.some((u) => u.node.id === id));
        const marcados = new Set(opts.selecao || []);
        const palavrasSel = unidades.filter((u) => marcados.has(u.node.id)).reduce((a, u) => a + nodeWords(u.node), 0);
        const capAberto = () => { const c = currentId && capituloDe(currentId); return c && unidades.some((u) => u.node.id === c.id) ? c.id : null; };
        const escolher = h('div.exp-escolha',
          h('div.seg.small',
            h('button', { class: !opts.selecao ? 'on' : '', onclick: () => { opts.selecao = null; draw(); } }, 'Livro todo'),
            h('button', { class: opts.selecao ? 'on' : '', onclick: () => { opts.selecao = opts.selecao || (capAberto() ? [capAberto()] : []); draw(); } }, 'Escolher capítulos')),
          opts.selecao ? h('div.exp-caps',
            h('div.exp-caps-head',
              h('span.small', `${marcados.size} de ${unidades.length} · ${fmtNum(palavrasSel)} palavras`),
              h('span.grow'),
              h('button.link.small', { onclick: () => { opts.selecao = unidades.map((u) => u.node.id); draw(); } }, 'Todos'),
              h('button.link.small', { onclick: () => { opts.selecao = []; draw(); } }, 'Nenhum')),
            h('div.exp-caps-list', linhas.map((r) => {
              if (r.header) return h('div.exp-cap-grupo', { style: { paddingLeft: r.depth * 14 + 'px' } }, r.titulo);
              if (r.node.tipo === 'parte') return null;
              return h('label.exp-cap', { style: { paddingLeft: 6 + r.depth * 14 + 'px' } },
                h('input', {
                  type: 'checkbox', checked: marcados.has(r.node.id),
                  onchange: (e) => {
                    const s = new Set(opts.selecao);
                    if (e.target.checked) s.add(r.node.id); else s.delete(r.node.id);
                    opts.selecao = unidades.map((u) => u.node.id).filter((id) => s.has(id)); // na ordem do livro
                    draw();
                  },
                }),
                h('span.grow', r.titulo), h('small.muted', fmtNum(nodeWords(r.node))));
            }))) : null,
        );
        body.replaceChildren(
          h('div.exp-meta',
            h('label.field', h('span.lbl', 'Título'), h('input.input', { value: S.book.titulo, oninput: (e) => { S.book.titulo = e.target.value; markBook(); } })),
            h('label.field', h('span.lbl', 'Autor(a)'), h('input.input', { value: S.book.autor || '', placeholder: 'Seu nome', oninput: (e) => { S.book.autor = e.target.value; markBook(); } })),
          ),
          grid,
          isJson ? null : h('div.field', h('span.lbl', 'O que exportar'), escolher),
          isJson ? null : h('div.exp-opts',
            opts.formato === 'pdf' ? h('label.field', h('span.lbl', 'Tamanho da página'), h('select.input', { onchange: (e) => { opts.tamanho = e.target.value; } },
              [['livro', 'Livro 14,8 × 21 cm (margens espelhadas)'], ['A4', 'A4'], ['Letter', 'Carta']].map(([k, l]) => h('option', { value: k, selected: opts.tamanho === k }, l)))) : null,
            h('label.check', h('input', { type: 'checkbox', checked: opts.rosto, onchange: (e) => { opts.rosto = e.target.checked; } }), 'Folha de rosto'),
            h('label.check', h('input', { type: 'checkbox', checked: opts.titulosCena, onchange: (e) => { opts.titulosCena = e.target.checked; } }), 'Mostrar títulos das cenas'),
            h('label.field', h('span.lbl', 'Separador de cenas'), h('input.input', { value: S.book.config.separador, style: { width: '120px' }, oninput: (e) => { S.book.config.separador = e.target.value; markBook(); } })),
            opts.formato === 'docx' || opts.formato === 'pdf'
              ? h('label.field', h('span.lbl', 'Linha acima do capítulo'), h('input.input', { value: S.book.config.ornamento ?? '', placeholder: 'nenhuma', style: { width: '170px' }, title: 'Fica em cinza, centralizada, no alto da página onde começa cada capítulo. Deixe vazio para não usar.', oninput: (e) => { S.book.config.ornamento = e.target.value; markBook(); } }))
              : null,
          ),
          h('p.muted.small', 'Textos marcados como “fora da exportação” na barra lateral não entram. Comentários nunca entram.'),
        );
      };
      draw();
    },
    botoes: [
      { texto: 'Cancelar', valor: null },
      {
        texto: 'Exportar', primario: true,
        onclick: async (close) => {
          if (opts.formato !== 'json' && opts.selecao && !opts.selecao.length) { toast('Marque pelo menos um capítulo.'); return; }
          close();
          await doExport();
        },
      },
    ],
  });
}

export async function doExport(destino) {
  for (const e of editors) e.save();
  await flush();
  const f = FORMATS.find((x) => x.k === opts.formato);
  let nome = (S.book.titulo || 'Livro').replace(/[<>:"/\\|?*]/g, '');
  if (opts.selecao && opts.formato !== 'json') {
    // "Meu livro - Capítulo 3" ou "Meu livro - 4 capítulos"
    const um = opts.selecao.length === 1 ? findNode(opts.selecao[0])?.node.titulo : null;
    nome += ' - ' + (um ? um.replace(/[<>:"/\\|?*]/g, '') : `${opts.selecao.length} capítulos`);
  }
  const secs = compile();
  let payload;
  switch (opts.formato) {
    case 'docx':
    case 'docx-ms':
      payload = { blocos: toBlocks(secs), titulo: S.book.titulo, autor: S.book.autor, manuscrito: opts.formato === 'docx-ms', estilo: estiloAtual(), separador: S.book.config.separador, recuo: true, rosto: opts.rosto };
      break;
    case 'pdf': {
      const livro = opts.tamanho === 'livro' || opts.tamanho === 'A5';
      payload = { html: toHtmlDoc(secs, true, livro), tamanho: livro ? TAMANHO_LIVRO : opts.tamanho, livro, estilo: estiloAtual(), titulo: S.book.titulo };
    }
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

const TAMANHO_LIVRO = { width: ESTILO_LIVRO.pagina.larguraCm / 2.54, height: ESTILO_LIVRO.pagina.alturaCm / 2.54 };
const TAMANHOS = {
  '14x21': TAMANHO_LIVRO,
  '16x23': { width: 6.3, height: 9.06 },
  a5: TAMANHO_LIVRO,
  bolso: { width: 4.33, height: 7.09 },
  manuscrito: 'A4',
};

/** Abre o livro paginado, no formato escolhido em Metas, numa janela de prévia. */
export async function previewPrint({ fecharEm } = {}) {
  for (const e of editors) e.save();
  await flush();
  const antes = { ...opts };
  Object.assign(opts, { escopo: '', rosto: true, titulosCena: false, selecao: null });
  try {
    const secs = compile();
    if (!secs.some((s) => s.html)) { toast('O livro ainda não tem texto para mostrar.'); return null; }
    toast('Montando a prévia…', { tempo: 1500 });
    const tamanho = TAMANHOS[S.book.config.formatoPagina] || TAMANHOS['14x21'];
    const livro = tamanho === TAMANHO_LIVRO;
    const r = await api.previa({
      html: toHtmlDoc(secs, true, livro),
      tamanho,
      livro,
      estilo: estiloAtual(),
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
  const sel = opts.selecao ? new Set(opts.selecao) : null;
  const unidades = sel ? new Set(bookRows(false).filter((r) => !r.header && r.node.tipo !== 'parte').map((r) => r.node.id)) : null;
  const visit = (node, dentroDeEscolhido = false) => {
    if (node.exportar === false) return;
    if (sel && !dentroDeEscolhido) {
      if (unidades.has(node.id)) {
        if (!sel.has(node.id)) return; // capítulo não escolhido
        dentroDeEscolhido = true; // as cenas dele entram todas
      } else if (!walk([node]).some((n) => sel.has(n.id))) return; // parte sem nenhum capítulo escolhido
    }
    const html = cleanHtml(getDoc(node.id));
    const hasText = htmlToText(html).trim().length > 0;
    out.push({ nivel: node.tipo === 'parte' ? 0 : node.tipo === 'capitulo' ? 1 : 2, titulo: node.titulo, html: hasText ? html : '' });
    for (const c of node.filhos || []) visit(c, dentroDeEscolhido);
  };
  root.forEach((n) => visit(n));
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
    else out.push({ t: 'p', runs: runs(el), align, el });
  }
  return out;
}

/**
 * A linha de dia e hora logo abaixo do título do capítulo ("Sexta-feira, 9h15").
 * Na macro ela fica centralizada, em itálico, com espaço antes do texto.
 */
function ehLinhaData(el) {
  if (!el || el.tagName !== 'P') return false;
  const t = el.textContent.replace(/\s+/g, ' ').trim();
  if (!t || t.length > 45) return false;
  if (RE_DATA.test(t)) return true;
  // linha curta toda em itálico e centralizada, sem ponto final: também é o "subtítulo" do capítulo
  const italico = [...el.childNodes].every((n) => (n.nodeType === 3 ? !n.textContent.trim() : /^(I|EM)$/.test(n.tagName)));
  return italico && (el.style?.textAlign === 'center') && !/[.!?…]$/.test(t);
}

function toBlocks(secs) {
  const out = [];
  if (opts.rosto) out.push({ t: 'titulo', titulo: S.book.titulo, autor: S.book.autor, palavras: Math.round(bookWords() / 1000) * 1000 || bookWords() });
  let inicioCap = false;
  for (const s of secs) {
    if (s.nivel === 0) { out.push({ t: 'parte', texto: s.titulo }); inicioCap = false; } else if (s.nivel === 1) { out.push({ t: 'capitulo', texto: s.titulo }); inicioCap = true; } else {
      if (s.quebraAntes && !opts.titulosCena) out.push({ t: 'quebra' });
      if (opts.titulosCena) { out.push({ t: 'cena-titulo', texto: s.titulo }); inicioCap = false; }
    }
    if (!s.html) continue;
    const blocos = htmlBlocks(s.html);
    if (inicioCap && blocos[0]?.t === 'p' && ehLinhaData(blocos[0].el)) blocos[0].t = 'data-cap';
    if (blocos.length) inicioCap = false;
    out.push(...blocos.map(({ el, ...b }) => b));
  }
  return out;
}

// ---------- PDF e HTML ----------
// print: PDF / prévia, com a formatação de livro da macro. livro: página 14,8 × 21 com margens espelhadas.
function toHtmlDoc(secs, print, livro = false) {
  const c = S.book.config;
  const E = ESTILO_LIVRO;
  const sep = esc(c.separador || '* * *');
  const orn = String(c.ornamento ?? '').trim();
  let body = '';
  if (opts.rosto) body += `<section class="rosto"><h1 class="t">${esc(S.book.titulo)}</h1>${S.book.autor ? `<p class="a">${esc(S.book.autor)}</p>` : ''}</section>`;
  let first = !opts.rosto;
  let inicioCap = false;
  for (const s of secs) {
    if (s.nivel === 0) { body += `<h1 class="parte${first ? ' first' : ''}">${esc(s.titulo)}</h1>`; inicioCap = false; } else if (s.nivel === 1) {
      body += `<header class="cap${first ? ' first' : ''}">${orn ? `<p class="orn">${esc(orn)}</p>` : ''}<h2 class="cap">${esc(s.titulo)}</h2></header>`;
      inicioCap = true;
    } else {
      if (s.quebraAntes && !opts.titulosCena) body += `<p class="quebra">${sep}</p>`;
      if (opts.titulosCena) { body += `<h3>${esc(s.titulo)}</h3>`; inicioCap = false; }
    }
    first = false;
    if (!s.html) continue;
    let html = s.html.replace(/<hr\s*\/?>/g, `<p class="quebra">${sep}</p>`);
    if (inicioCap) {
      const div = parseHtml(html);
      const p = div.firstElementChild;
      if (ehLinhaData(p)) { p.classList.add('data'); html = div.innerHTML; }
      inicioCap = false;
    }
    body += html;
  }
  const font = JSON.stringify(print ? E.fonte : (c.fonte || 'Georgia'));
  const P = E.pagina;
  const pagina = !print ? '' : livro
    ? `@page { size: ${P.larguraCm}cm ${P.alturaCm}cm; margin: ${P.topoCm}cm ${P.externaCm}cm ${P.baseCm}cm ${P.internaCm}cm; }
  @page :left { margin-left: ${P.externaCm}cm; margin-right: ${P.internaCm}cm; }
  @page :right { margin-left: ${P.internaCm}cm; margin-right: ${P.externaCm}cm; }`
    : '@page { margin: 2cm; }';
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(S.book.titulo)}</title>
<style>
  ${pagina}
  body { font-family: ${font}, Garamond, Georgia, serif; font-size: ${print ? E.corpo + 'pt' : '19px'}; line-height: ${print ? E.entrelinha : 1.55}; color: #111; margin: 0; ${print ? '' : 'max-width: 680px; margin: 3em auto; padding: 0 1.2em;'} }
  .rosto { text-align: center; ${print ? 'height: 92vh; display: flex; flex-direction: column; justify-content: center;' : 'margin: 4em 0 6em;'} page-break-after: always; }
  .rosto .t { font-size: 2.2em; font-weight: bold; margin: 0 0 .4em; line-height: 1.2; }
  .rosto .a { font-size: 1.2em; text-indent: 0; text-align: center; }
  h1.parte { font-size: 1.8em; font-weight: bold; text-align: center; page-break-before: always; ${print ? 'padding-top: 35vh;' : 'margin-top: 3em;'} page-break-after: always; }
  header.cap { page-break-before: always; break-inside: avoid; page-break-after: avoid; ${print ? (orn ? '' : 'padding-top: 72pt;') : 'margin-top: 3em;'} }
  header.cap .orn { text-align: center; text-indent: 0; font-size: 10pt; color: #808080; line-height: 1; margin: 0 0 36pt; letter-spacing: -0.5px; }
  h2.cap { font-size: ${E.tituloCapitulo}pt; font-weight: bold; text-align: center; line-height: 1.15; margin: 0 0 ${orn ? '8pt' : '36pt'}; page-break-after: avoid; }
  h1.first, header.first, .rosto + h1, .rosto + header { page-break-before: avoid; }
  h3 { font-size: 1.05em; margin: 1.6em 0 .6em; }
  p { margin: 0; text-indent: ${print ? E.recuoCm + 'cm' : '1.4em'}; text-align: justify; hyphens: auto; orphans: 2; widows: 2; }
  p.data { text-align: center; text-indent: 0; font-style: italic; font-size: ${print ? E.dataCapitulo + 'pt' : '0.92em'}; line-height: 1; margin: 0 0 36pt; page-break-after: avoid; }
  h1 + p, header + p, h3 + p, p.data + p, p.quebra + p, blockquote + p, p:first-child { text-indent: 0; }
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

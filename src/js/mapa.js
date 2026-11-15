// Mapa: capítulos (ou cenas) × personagens, lugares, objetos ou subtramas.
// Mostra quem aparece onde, quem é o ponto de vista e avisa ausências longas.
import { h, htmlToText, fmtNum } from './util.js';
import { S, on, emit, getDoc, bookRows, fichaNames, nodeWords } from './store.js';
import { icon } from './ui.js';
import { avatar } from './fichas.js';

const TIPOS = { personagens: 'Personagens', lugares: 'Lugares', objetos: 'Objetos', termos: 'Glossário', subtramas: 'Subtramas' };
const opts = { tipo: 'personagens', porCena: false, limite: 5, ordem: 'total' };
let viewEl;

export function initMapa(el) {
  viewEl = el;
  const again = () => { if (viewEl.classList.contains('active')) render(); };
  on('tree-changed', again);
  on('fichas-changed', again);
}

function nameRe(f) {
  const names = fichaNames(f);
  if (!names.length) return null;
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![\\p{L}\\p{N}])`, 'giu');
}

/** Monta a matriz: para cada linha e coluna, quantas vezes aparece e se é ponto de vista. */
export function buildMap({ tipo = opts.tipo, porCena = opts.porCena, limite = opts.limite } = {}) {
  const rows = bookRows(porCena);
  const data = rows.filter((r) => !r.header);
  let cols;
  if (tipo === 'subtramas') cols = (S.book.subtramas || []).map((t) => ({ id: t.id, nome: t.nome, cor: t.cor, trama: true }));
  else cols = S.fichas[tipo].map((f) => ({ id: f.id, nome: f.nome || 'Sem nome', ficha: f, re: nameRe(f) }));

  for (const r of data) {
    r.text = tipo === 'subtramas' ? '' : r.ids.map((id) => htmlToText(getDoc(id))).join('\n');
    r.nodes = r.ids.map((id) => findIn(id)).filter(Boolean);
    r.povs = new Set(r.nodes.map((n) => n.pov).filter(Boolean));
    r.presentes = new Set(r.nodes.flatMap((n) => n.presentes || []));
    r.cells = {};
    for (const c of cols) {
      let n = 0;
      if (c.trama) n = r.nodes.filter((x) => (x.tramas || []).includes(c.id)).length;
      else if (c.re) n = (r.text.match(c.re) || []).length;
      const pov = tipo === 'personagens' && r.povs.has(c.id);
      const marcado = (tipo === 'personagens' && r.presentes.has(c.id)) || (tipo === 'lugares' && r.nodes.some((x) => x.lugar === c.id));
      r.cells[c.id] = { n, pov, marcado, on: n > 0 || pov || marcado };
    }
  }

  // ausências longas
  const unidade = porCena ? ['cena', 'cenas', 'nas últimas'] : ['capítulo', 'capítulos', 'nos últimos'];
  const alertas = [];
  for (const c of cols) {
    const pres = data.map((r) => r.cells[c.id].on);
    c.total = data.reduce((a, r) => a + r.cells[c.id].n, 0);
    c.linhas = pres.filter(Boolean).length;
    c.first = pres.indexOf(true);
    c.last = pres.lastIndexOf(true);
    c.gaps = new Set();
    if (c.first < 0) continue;
    let i = c.first;
    while (i <= c.last) {
      if (pres[i]) { i++; continue; }
      let j = i;
      while (j <= c.last && !pres[j]) j++;
      const len = j - i;
      if (len >= limite) {
        for (let k = i; k < j; k++) c.gaps.add(k);
        alertas.push({ c, tipo: 'some', len, texto: `${c.trama ? `A subtrama “${c.nome}” fica parada` : `${c.nome} some`} por ${len} ${unidade[1]}: de “${data[i].titulo}” a “${data[j - 1].titulo}”.` });
      }
      i = j;
    }
    const fim = data.length - 1 - c.last;
    if (fim >= limite) {
      for (let k = c.last + 1; k < data.length; k++) c.gaps.add(k);
      alertas.push({
        c, tipo: 'fim', len: fim,
        texto: c.trama
          ? `A subtrama “${c.nome}” para em “${data[c.last].titulo}” e não volta ${unidade[2]} ${fim} ${unidade[1]}. Ficou sem final?`
          : `${c.nome} não aparece depois de “${data[c.last].titulo}” (${unidade[2]} ${fim} ${unidade[1]}).`,
      });
    }
    if (c.linhas === 1 && data.length >= limite && !c.trama) {
      alertas.push({ c, tipo: 'uma', len: 0, texto: `${c.nome} aparece só em um ${unidade[0]} (“${data[c.first].titulo}”).` });
    }
  }
  alertas.sort((a, b) => b.len - a.len);

  if (opts.ordem === 'total') cols.sort((a, b) => b.linhas - a.linhas || b.total - a.total);
  else cols.sort((a, b) => (a.first < 0 ? 1e9 : a.first) - (b.first < 0 ? 1e9 : b.first));
  return { rows, data, cols, alertas };
}

function findIn(id) {
  const stack = [...S.book.manuscrito];
  while (stack.length) {
    const n = stack.shift();
    if (n.id === id) return n;
    stack.push(...(n.filhos || []));
  }
  return null;
}

export function render() {
  if (!S.book) return;
  const seg = (key, items) => h('div.seg.small', items.map(([k, l]) => h('button', {
    class: String(opts[key]) === String(k) ? 'on' : '',
    onclick: () => { opts[key] = k; render(); },
  }, l)));
  const unidade = opts.porCena ? 'cenas' : 'capítulos';
  const bar = h('div.view-toolbar',
    h('h2', 'Mapa'),
    seg('tipo', Object.entries(TIPOS)),
    seg('porCena', [[false, 'Por capítulo'], [true, 'Por cena']]),
    h('label.small.muted', 'Avisar ausência a partir de ',
      h('select.input.small', { onchange: (e) => { opts.limite = Number(e.target.value); render(); } },
        [2, 3, 4, 5, 6, 8, 10, 15].map((n) => h('option', { value: n, selected: opts.limite === n }, `${n} ${unidade}`)))),
    h('select.input.small', { onchange: (e) => { opts.ordem = e.target.value; render(); } },
      h('option', { value: 'total', selected: opts.ordem === 'total' }, 'Mais presentes primeiro'),
      h('option', { value: 'ordem', selected: opts.ordem === 'ordem' }, 'Ordem em que aparecem')),
  );

  const { rows, data, cols, alertas } = buildMap();
  const body = h('div.map-body');

  if (!cols.length) {
    body.append(h('div.empty-state', icon(opts.tipo === 'subtramas' ? 'tag' : 'table', 32),
      h('p', opts.tipo === 'subtramas'
        ? 'Nenhuma subtrama ainda. Crie subtramas pelo botão “Subtrama” no cabeçalho de uma cena ou no quadro de cenas.'
        : `Nenhuma ficha de ${TIPOS[opts.tipo].toLowerCase()} ainda. Crie fichas para ver onde cada um aparece.`)));
    viewEl.replaceChildren(bar, body);
    return;
  }

  // avisos
  if (alertas.length) {
    const box = h('div.map-alerts', h('div.map-alerts-head', icon('warn', 15), `${alertas.length} ${alertas.length === 1 ? 'aviso' : 'avisos'}`));
    for (const a of alertas.slice(0, 12)) box.append(h('div.map-alert', { class: 'map-alert ' + a.tipo }, a.texto));
    if (alertas.length > 12) box.append(h('div.small.muted', `…e mais ${alertas.length - 12}.`));
    body.append(box);
  } else {
    body.append(h('div.map-alerts.ok', icon('check', 15), `Nenhuma ausência de ${opts.limite} ${unidade} ou mais.`));
  }

  body.append(h('div.map-legend',
    h('span', h('i.cell-dot.l1'), 'aparece'), h('span', h('i.cell-dot.l3'), 'aparece muito'),
    opts.tipo === 'personagens' ? h('span', h('i.cell-dot.l2.pov'), 'ponto de vista') : null,
    opts.tipo === 'personagens' || opts.tipo === 'lugares' ? h('span', h('i.cell-dot.l2.marcado'), 'marcado na cena (sem o nome no texto)') : null,
    h('span', h('i.cell-gap'), 'ausência longa'),
  ));

  // tabela
  const table = h('table.map');
  const thead = h('tr', h('th.corner', opts.porCena ? 'Cena' : 'Capítulo'));
  for (const c of cols) {
    const head = c.trama
      ? h('span.tp-dot.big', { style: { background: c.cor } })
      : avatar(c.ficha, 26);
    thead.append(h('th.mcol', {
      title: `${c.nome}: ${c.total} ${c.trama ? 'cenas' : 'menções'} em ${c.linhas} ${unidade}`,
      onclick: () => (c.trama ? emit('show-board-trama', c.id) : emit('open-ficha', c.id)),
    }, head, h('span.col-name', c.nome), h('span.col-n', String(c.linhas))));
  }
  table.append(h('thead', thead));
  const tb = h('tbody');
  let di = 0;
  for (const r of rows) {
    if (r.header) {
      tb.append(h('tr.map-group', h('td', { colSpan: cols.length + 1, style: { paddingLeft: 10 + r.depth * 14 + 'px' } }, r.titulo)));
      continue;
    }
    const idx = di++;
    const tr = h('tr', h('td.rowname', { style: { paddingLeft: 10 + r.depth * 14 + 'px' } },
      h('button.link-plain', { onclick: () => emit('open-doc', r.ids[0]), title: 'Abrir texto' }, r.titulo),
      h('span.muted.small', fmtNum(r.ids.reduce((a, id) => a + nodeWords({ id, filhos: [] }), 0)))));
    for (const c of cols) {
      const cell = r.cells[c.id];
      const lvl = cell.n >= 6 ? 'l3' : cell.n >= 2 ? 'l2' : 'l1';
      const td = h('td.cell', { class: 'cell' + (c.gaps.has(idx) ? ' gap' : '') });
      if (cell.on) {
        const so = !cell.n && !cell.pov; // marcado na cena, mas o nome não aparece
        td.append(h('i.cell-dot', { class: c.trama ? 'cell-dot l2 tr-dot' : `cell-dot ${cell.n ? lvl : 'l2'}${cell.pov ? ' pov' : ''}${so ? ' marcado' : ''}`, style: c.trama ? { background: c.cor } : null }));
        td.title = `${c.nome} em “${r.titulo}”: ${c.trama ? `${cell.n} ${cell.n === 1 ? 'cena' : 'cenas'}` : `${cell.n} ${cell.n === 1 ? 'menção' : 'menções'}`}${cell.pov ? ' · ponto de vista' : ''}${cell.marcado ? ' · marcado como presente' : ''}`;
        td.addEventListener('click', () => openCell(r, c));
      }
      tr.append(td);
    }
    tb.append(tr);
  }
  table.append(tb);
  body.append(h('div.map-scroll', table));
  viewEl.replaceChildren(bar, body);
}

function openCell(r, c) {
  if (c.trama) {
    const n = r.nodes.find((x) => (x.tramas || []).includes(c.id));
    if (n) emit('open-doc', n.id);
    return;
  }
  for (const id of r.ids) {
    const m = c.re ? htmlToText(getDoc(id)).match(c.re) : null;
    if (m) { emit('find-word', { buscar: m[0], id }); return; }
    if (findIn(id) && ((findIn(id).presentes || []).includes(c.id) || findIn(id).pov === c.id)) { emit('open-doc', id); return; }
  }
  emit('open-doc', r.ids[0]);
}

// Quadro de cenas: cartões de cortiça com resumo, ponto de vista e situação.
import { h, fmtNum, debounce } from './util.js';
import { S, on, emit, findNode, moveNode, markBook, nodeWords, STATUS, addNode } from './store.js';
import { icon } from './ui.js';
import { avatar } from './fichas.js';
import { tramaChips, tramaPicker, manageTramas } from './tramas.js';
import { presentAvatars } from './presentes.js';
import { lugarDe, momentoDe, rotuloMomento, progresso, checklist } from './cenainfo.js';

let scopeId = '';
let fStatus = '';
let fPov = '';
let fTrama = '';
let fLugar = '';

export function filterTrama(id) { fTrama = id || ''; scopeId = ''; render(); }
let viewEl;
let dragId = null;

export function initBoard(el) {
  viewEl = el;
  on('tree-changed', () => { if (viewEl.classList.contains('active')) render(); });
}

export function showBoard(id) {
  const f = id && findNode(id);
  scopeId = f && f.node.tipo !== 'cena' ? id : (f?.parent?.id || '');
  render();
}

function lanes() {
  const scope = scopeId ? findNode(scopeId)?.node : null;
  if (scopeId && !scope) scopeId = '';
  const top = scope ? [scope] : S.book.manuscrito;
  const out = [];
  const visit = (node, parts) => {
    if (node.tipo === 'parte') {
      const loose = node.filhos.filter((c) => c.tipo === 'cena');
      if (loose.length) out.push({ node, cards: loose, parts });
      for (const c of node.filhos) if (c.tipo !== 'cena') visit(c, [...parts, node.titulo]);
    } else if (node.tipo === 'capitulo') {
      out.push({ node, cards: node.filhos.length ? node.filhos : [], parts, selfCard: !node.filhos.length });
    }
  };
  for (const n of top) visit(n, []);
  // cenas soltas na raiz
  if (!scope) {
    const loose = S.book.manuscrito.filter((n) => n.tipo === 'cena');
    if (loose.length) out.unshift({ node: null, cards: loose, parts: [] });
  }
  return out;
}

export function render() {
  if (!S.book) return;
  const scopes = [h('option', { value: '' }, 'Livro todo')];
  const addScopes = (list, depth) => {
    for (const n of list) {
      if (n.tipo === 'cena') continue;
      scopes.push(h('option', { value: n.id, selected: n.id === scopeId }, ' '.repeat(depth) + n.titulo));
      addScopes(n.filhos || [], depth + 1);
    }
  };
  addScopes(S.book.manuscrito, 0);

  const bar = h('div.view-toolbar',
    h('h2', 'Quadro de cenas'),
    h('select.input.small', { onchange: (e) => { scopeId = e.target.value; render(); } }, scopes),
    h('select.input.small', { onchange: (e) => { fStatus = e.target.value; render(); } },
      h('option', { value: '' }, 'Todas as situações'),
      Object.entries(STATUS).map(([k, v]) => h('option', { value: k, selected: fStatus === k }, v.nome))),
    h('select.input.small', { onchange: (e) => { fPov = e.target.value; render(); } },
      h('option', { value: '' }, 'Todos os pontos de vista'),
      S.fichas.personagens.map((p) => h('option', { value: p.id, selected: fPov === p.id }, p.nome))),
    h('select.input.small', { onchange: (e) => { fTrama = e.target.value; render(); } },
      h('option', { value: '' }, 'Todas as subtramas'),
      (S.book.subtramas || []).map((t) => h('option', { value: t.id, selected: fTrama === t.id }, t.nome))),
    h('select.input.small', { onchange: (e) => { fLugar = e.target.value; render(); } },
      h('option', { value: '' }, 'Todos os lugares'),
      S.fichas.lugares.map((l) => h('option', { value: l.id, selected: fLugar === l.id }, l.nome))),
    h('button.btn.small.ghost', { onclick: () => manageTramas() }, icon('tag', 14), 'Subtramas…'),
    h('span.grow'),
    h('span.muted.small', 'Arraste os cartões para reorganizar. Clique no título para escrever.'),
  );

  const board = h('div.board');
  const ls = lanes();
  if (!ls.length) board.append(h('div.empty-state', h('p', 'Crie capítulos e cenas na barra lateral para vê-los aqui.')));
  for (const lane of ls) {
    const cards = lane.selfCard ? [lane.node] : lane.cards;
    const visible = cards.filter((c) => (!fStatus || c.status === fStatus) && (!fPov || c.pov === fPov) && (!fTrama || (c.tramas || []).includes(fTrama)) && (!fLugar || c.lugar === fLugar));
    if ((fStatus || fPov || fTrama || fLugar) && !visible.length) continue;
    const words = lane.node ? nodeWords(lane.node) : cards.reduce((a, c) => a + nodeWords(c), 0);
    const laneEl = h('section.lane',
      h('div.lane-head',
        lane.parts.length ? h('span.muted.small', lane.parts.join(' › ') + ' ›') : null,
        h('h3', lane.node ? lane.node.titulo : 'Cenas soltas'),
        h('span.muted.small', `${cards.length} ${cards.length === 1 ? 'cartão' : 'cartões'} · ${fmtNum(words)} palavras`),
        lane.node?.tipo === 'capitulo' && checklist().length ? (() => { const p = progresso(lane.node); return h('span.lane-check', { class: 'lane-check' + (p.feitos === p.total ? ' done' : ''), title: 'Lista de revisão do capítulo' }, icon('check', 12), `${p.feitos}/${p.total}`); })() : null,
        lane.node ? h('button.btn.small.ghost', {
          onclick: () => { const n = addNode('manuscrito', 'cena', 'Nova cena', { parentId: lane.node.id }); render(); setTimeout(() => viewEl.querySelector(`[data-id="${n.id}"] .card-title`)?.focus(), 30); },
        }, icon('plus', 14), 'Cena') : null,
      ),
    );
    const grid = h('div.cards');
    for (const c of visible) grid.append(card(c, lane));
    if (lane.node && !lane.selfCard) {
      grid.addEventListener('dragover', (e) => { if (dragId && e.target === grid) { e.preventDefault(); grid.classList.add('drop'); } });
      grid.addEventListener('dragleave', () => grid.classList.remove('drop'));
      grid.addEventListener('drop', (e) => {
        grid.classList.remove('drop');
        if (e.target !== grid || !dragId) return;
        e.preventDefault();
        moveNode(dragId, lane.node.id, 'inside');
      });
    }
    laneEl.append(grid);
    board.append(laneEl);
  }
  viewEl.replaceChildren(bar, h('div.board-scroll', board));
}

function card(node, lane) {
  const st = STATUS[node.status] || STATUS.rascunho;
  const pov = node.pov && S.fichas.personagens.find((p) => p.id === node.pov);
  const words = nodeWords(node);
  const save = debounce(() => markBook(), 400);
  const el = h('article.card', { dataset: { id: node.id }, draggable: 'true', style: { '--st': st.cor } },
    h('div.card-top',
      h('input.card-title', {
        value: node.titulo,
        onchange: (e) => { node.titulo = e.target.value; markBook(); emit('tree-renamed', node.id); },
        onkeydown: (e) => { if (e.key === 'Enter') e.target.blur(); },
      }),
      h('button.icon-btn', { title: 'Subtramas', onclick: (e) => tramaPicker(e.currentTarget, node) }, icon('tag', 14)),
      h('button.icon-btn', { title: 'Abrir para escrever', onclick: () => emit('open-doc', node.id) }, icon('pen', 14)),
    ),
    (node.tramas || []).length ? h('div.card-tramas', tramaChips(node, { small: true })) : null,
    (lugarDe(node) || momentoDe(node)) ? h('div.card-info', lugarDe(node) ? h('span', icon('pin', 11), lugarDe(node).nome) : null, momentoDe(node) ? h('span', icon('clock', 11), rotuloMomento(momentoDe(node))) : null) : null,
    h('textarea.card-syn', {
      placeholder: 'Resumo da cena…',
      value: node.sinopse || '',
      rows: 4,
      oninput: (e) => { node.sinopse = e.target.value; save(); },
    }),
    h('div.card-foot',
      h('select.card-status', {
        title: 'Situação',
        onchange: (e) => { node.status = e.target.value; markBook(); emit('tree-changed'); },
      }, Object.entries(STATUS).map(([k, v]) => h('option', { value: k, selected: node.status === k }, v.nome))),
      h('select.card-pov', {
        title: 'Ponto de vista',
        onchange: (e) => { node.pov = e.target.value; markBook(); render(); },
      }, h('option', { value: '' }, 'PDV —'), S.fichas.personagens.map((p) => h('option', { value: p.id, selected: node.pov === p.id }, p.nome))),
      pov ? avatar(pov, 20) : null,
      presentAvatars(node, node.pov),
      h('span.card-words', words ? fmtNum(words) : '—'),
    ),
  );
  el.addEventListener('dragstart', (e) => {
    if (e.target.closest('input, textarea, select')) { e.preventDefault(); return; }
    dragId = node.id;
    e.dataTransfer.effectAllowed = 'move';
    el.classList.add('dragging');
  });
  el.addEventListener('dragend', () => { dragId = null; el.classList.remove('dragging'); });
  el.addEventListener('dragover', (e) => {
    if (!dragId || dragId === node.id) return;
    e.preventDefault();
    const r = el.getBoundingClientRect();
    const after = e.clientX > r.left + r.width / 2;
    el.classList.toggle('drop-l', !after);
    el.classList.toggle('drop-r', after);
  });
  el.addEventListener('dragleave', () => el.classList.remove('drop-l', 'drop-r'));
  el.addEventListener('drop', (e) => {
    e.preventDefault();
    const after = el.classList.contains('drop-r');
    el.classList.remove('drop-l', 'drop-r');
    if (dragId && dragId !== node.id) moveNode(dragId, node.id, after ? 'after' : 'before');
  });
  return el;
}

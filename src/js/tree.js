// Barra lateral: manuscrito (partes > capítulos > cenas), notas e lixeira.
import { h, debounce, fmtNum, fmtDateTime } from './util.js';
import {
  S, on, emit, addNode, moveNode, trashNode, duplicateNode, restoreNode, emptyTrash, findNode, nodeWords, markBook, STATUS, bookWords, todayWords,
} from './store.js';
import { icon, contextMenu, modal, confirmar, toast } from './ui.js';

const TYPE_ICON = { parte: 'layers', capitulo: 'book', cena: 'file', pasta: 'folder', nota: 'pen' };
const CONTAINERS = new Set(['parte', 'capitulo', 'pasta']);

let selectedId = null;
let openFn = () => {};
let dragId = null;

export function initTree({ onOpen }) {
  openFn = onOpen;
  const side = document.getElementById('sidebar');
  side.querySelector('[data-add="manuscrito"]').addEventListener('click', (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    contextMenu(r.left, r.bottom + 4, [
      { texto: 'Nova cena', icone: 'file', atalho: 'Ctrl+N', onclick: () => newItem('cena') },
      { texto: 'Novo capítulo', icone: 'book', atalho: 'Ctrl+Shift+N', onclick: () => newItem('capitulo') },
      { texto: 'Nova parte', icone: 'layers', onclick: () => newItem('parte') },
      '-',
      { texto: 'Importar do Word…', icone: 'download', onclick: () => emit('import') },
    ]);
  });
  side.querySelector('[data-add="notas"]').addEventListener('click', (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    contextMenu(r.left, r.bottom + 4, [
      { texto: 'Nova nota', icone: 'pen', onclick: () => newItem('nota') },
      { texto: 'Nova pasta', icone: 'folder', onclick: () => newItem('pasta') },
    ]);
  });
  side.querySelector('#btn-trash').addEventListener('click', openTrash);

  const rerender = debounce(render, 120);
  on('tree-changed', render);
  on('doc-changed', rerender);
  on('tree-renamed', (id) => {
    const el = document.querySelector(`.tree-row[data-id="${id}"] .t-title`);
    const f = findNode(id);
    if (el && f) el.textContent = f.node.titulo;
  });
  on('doc-open', ({ editor, id }) => { if (!editor.lado) { selectedId = id; markSelected(); } });

  // Soltar na área vazia: vai para o fim da lista.
  for (const root of ['manuscrito', 'notas']) {
    const box = document.getElementById('tree-' + root);
    box.addEventListener('dragover', (e) => { if (dragId && e.target === box) { e.preventDefault(); box.classList.add('drop-end'); } });
    box.addEventListener('dragleave', () => box.classList.remove('drop-end'));
    box.addEventListener('drop', (e) => {
      box.classList.remove('drop-end');
      if (e.target !== box || !dragId) return;
      e.preventDefault();
      moveNode(dragId, null, 'after', root);
    });
  }
}

export function getSelectedId() { return selectedId; }

export function newItem(tipo) {
  const sel = selectedId && findNode(selectedId);
  const isNote = tipo === 'nota' || tipo === 'pasta';
  const root = isNote ? 'notas' : 'manuscrito';
  const titles = { cena: 'Nova cena', capitulo: `Capítulo ${countType('capitulo') + 1}`, parte: `Parte ${countType('parte') + 1}`, nota: 'Nova nota', pasta: 'Nova pasta' };
  let opts = {};
  if (sel && sel.root === root) {
    const t = sel.node.tipo;
    if (tipo === 'cena') opts = t === 'cena' ? { afterId: sel.node.id } : t === 'capitulo' ? { parentId: sel.node.id } : t === 'parte' ? { parentId: sel.node.id } : {};
    else if (tipo === 'capitulo') {
      if (t === 'capitulo') opts = { afterId: sel.node.id };
      else if (t === 'parte') opts = { parentId: sel.node.id };
      else if (t === 'cena' && sel.parent?.tipo === 'capitulo') opts = { afterId: sel.parent.id };
      else if (t === 'cena') opts = { afterId: sel.node.id };
    } else if (tipo === 'parte') {
      opts = {};
    } else if (tipo === 'nota' || tipo === 'pasta') {
      opts = t === 'pasta' ? { parentId: sel.node.id } : { afterId: sel.node.id };
    }
  }
  const node = addNode(root, tipo, titles[tipo], opts);
  if (tipo === 'capitulo') {
    // capítulo novo já vem com uma cena para escrever
    const cena = addNode(root, 'cena', 'Cena 1', { parentId: node.id });
    openFn(cena.id);
    startRename(node.id);
    return node;
  }
  openFn(node.id);
  if (tipo !== 'cena' && tipo !== 'nota') startRename(node.id);
  else setTimeout(() => document.querySelector('.doc-title')?.select(), 50);
  return node;
}

function countType(tipo) {
  let n = 0;
  const walk = (list) => { for (const x of list) { if (x.tipo === tipo) n++; walk(x.filhos || []); } };
  walk(S.book.manuscrito);
  return n;
}

export function render() {
  if (!S.book) return;
  for (const root of ['manuscrito', 'notas']) {
    const box = document.getElementById('tree-' + root);
    box.replaceChildren(renderList(S.book[root], root, 0));
  }
  const n = S.book.lixeira.length;
  document.querySelector('#btn-trash .count').textContent = n ? String(n) : '';
  renderProgress();
  markSelected();
}

function renderList(list, root, depth) {
  const ul = h('ul.tree', { role: depth ? 'group' : 'tree' });
  for (const node of list) ul.append(renderNode(node, root, depth));
  return ul;
}

function renderNode(node, root, depth) {
  const hasKids = node.filhos?.length > 0;
  const words = root === 'manuscrito' ? nodeWords(node) : null;
  const row = h('div.tree-row', {
    dataset: { id: node.id, tipo: node.tipo },
    draggable: 'true',
    style: { paddingLeft: 8 + depth * 14 + 'px' },
    role: 'treeitem',
    tabindex: '-1',
    title: node.sinopse || '',
  });
  const tog = h('button.tog', {
    class: 'tog' + (hasKids ? '' : ' none') + (node.aberto !== false ? ' open' : ''),
    tabindex: '-1',
    onclick: (e) => { e.stopPropagation(); node.aberto = node.aberto === false; markBook(); render(); },
  }, icon('chevron', 12));
  const status = root === 'manuscrito' && node.tipo !== 'parte' ? h('span.dot', { style: { background: STATUS[node.status]?.cor || 'transparent' }, title: STATUS[node.status]?.nome }) : null;
  row.append(...[
    tog,
    icon(TYPE_ICON[node.tipo] || 'file', 14),
    h('span.t-title', node.titulo),
    node.exportar === false && root === 'manuscrito' ? h('span.t-flag', { title: 'Fora da exportação' }, '⊘') : null,
    status,
    words != null ? h('span.t-count', words ? fmtNum(words) : '') : null,
  ].filter(Boolean));

  row.addEventListener('click', () => { openFn(node.id); });
  row.addEventListener('dblclick', (e) => { e.preventDefault(); startRename(node.id); });
  row.addEventListener('contextmenu', (e) => { e.preventDefault(); nodeMenu(e.clientX, e.clientY, node, root); });

  // arrastar
  row.addEventListener('dragstart', (e) => {
    dragId = node.id;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/x-node', node.id);
    row.classList.add('dragging');
  });
  row.addEventListener('dragend', () => { dragId = null; row.classList.remove('dragging'); clearDrop(); });
  row.addEventListener('dragover', (e) => {
    if (!dragId || dragId === node.id) return;
    e.preventDefault();
    const r = row.getBoundingClientRect();
    const y = (e.clientY - r.top) / r.height;
    const canInside = CONTAINERS.has(node.tipo);
    const pos = canInside ? (y < 0.28 ? 'before' : y > 0.72 ? 'after' : 'inside') : (y < 0.5 ? 'before' : 'after');
    clearDrop();
    row.classList.add('drop-' + pos);
    row.dataset.drop = pos;
  });
  row.addEventListener('dragleave', () => row.classList.remove('drop-before', 'drop-after', 'drop-inside'));
  row.addEventListener('drop', (e) => {
    e.preventDefault();
    const pos = row.dataset.drop || 'after';
    clearDrop();
    if (dragId) moveNode(dragId, node.id, pos);
  });

  const li = h('li', row);
  if (hasKids && node.aberto !== false) li.append(renderList(node.filhos, root, depth + 1));
  return li;
}

function clearDrop() {
  for (const el of document.querySelectorAll('.drop-before, .drop-after, .drop-inside')) el.classList.remove('drop-before', 'drop-after', 'drop-inside');
}

function markSelected() {
  for (const el of document.querySelectorAll('.tree-row.sel')) el.classList.remove('sel');
  if (selectedId) document.querySelector(`.tree-row[data-id="${selectedId}"]`)?.classList.add('sel');
}

export function startRename(id) {
  const row = document.querySelector(`.tree-row[data-id="${id}"]`);
  if (!row) return;
  const f = findNode(id);
  const span = row.querySelector('.t-title');
  const input = h('input.t-input', { value: f.node.titulo });
  span.replaceWith(input);
  input.focus();
  input.select();
  let done = false;
  const finish = (save) => {
    if (done) return;
    done = true;
    if (save && input.value.trim()) { f.node.titulo = input.value.trim(); markBook(); }
    render();
    emit('tree-changed');
  };
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') finish(true);
    if (e.key === 'Escape') finish(false);
  });
  input.addEventListener('blur', () => finish(true));
  input.addEventListener('click', (e) => e.stopPropagation());
}

function nodeMenu(x, y, node, root) {
  const items = [
    { texto: 'Abrir', icone: 'file', onclick: () => openFn(node.id) },
    { texto: 'Abrir ao lado', icone: 'columns', onclick: () => emit('open-side', node.id) },
    { texto: 'Renomear', icone: 'pen', atalho: 'F2', onclick: () => startRename(node.id) },
    '-',
  ];
  if (root === 'manuscrito') {
    if (node.tipo !== 'cena') items.push({ texto: 'Nova cena dentro', icone: 'plus', onclick: () => { selectedId = node.id; newItem('cena'); } });
    if (node.tipo === 'parte') items.push({ texto: 'Novo capítulo dentro', icone: 'plus', onclick: () => { selectedId = node.id; newItem('capitulo'); } });
    items.push({ texto: 'Ver no quadro de cenas', icone: 'grid', onclick: () => emit('show-board', node.id) });
    items.push({
      texto: node.exportar === false ? 'Incluir na exportação' : 'Tirar da exportação',
      icone: 'download',
      onclick: () => { node.exportar = node.exportar === false; markBook(); render(); },
    });
    items.push({
      texto: 'Mudar tipo…', icone: 'layers',
      onclick: () => {
        const r = document.querySelector(`.tree-row[data-id="${node.id}"]`)?.getBoundingClientRect() || { left: x, bottom: y };
        contextMenu(r.left + 40, r.bottom, ['parte', 'capitulo', 'cena'].map((t) => ({
          texto: { parte: 'Parte', capitulo: 'Capítulo', cena: 'Cena' }[t], icone: TYPE_ICON[t],
          onclick: () => { node.tipo = t; markBook(); emit('tree-changed'); },
        })));
      },
    });
  } else {
    if (node.tipo === 'pasta') items.push({ texto: 'Nova nota dentro', icone: 'plus', onclick: () => { selectedId = node.id; newItem('nota'); } });
  }
  items.push({ texto: 'Duplicar', icone: 'copy', onclick: () => { const c = duplicateNode(node.id); openFn(c.id); } });
  items.push('-');
  items.push({
    texto: 'Mover para a lixeira', icone: 'trash', perigo: true,
    onclick: () => {
      trashNode(node.id);
      toast(`“${node.titulo}” foi para a lixeira.`, {
        acao: 'Desfazer',
        onAcao: () => { const i = S.book.lixeira.findIndex((t) => t.node.id === node.id); if (i >= 0) { const f = S.book.lixeira[i]; restoreNode(i); } },
      });
    },
  });
  contextMenu(x, y, items);
}

function openTrash() {
  modal({
    titulo: 'Lixeira',
    largura: 520,
    corpo: (b, close) => {
      const draw = () => {
        b.replaceChildren();
        if (!S.book.lixeira.length) { b.append(h('p.muted', 'A lixeira está vazia.')); return; }
        b.append(h('p.muted', 'Itens apagados ficam aqui até você esvaziar a lixeira.'));
        const list = h('div.list');
        S.book.lixeira.forEach((item, i) => {
          list.append(h('div.list-row',
            icon(TYPE_ICON[item.node.tipo] || 'file', 14),
            h('span.grow', item.node.titulo),
            h('span.muted.small', fmtDateTime(item.quando)),
            h('button.btn.small', { onclick: () => { const n = restoreNode(i); draw(); openFn(n.id); } }, 'Restaurar'),
          ));
        });
        b.append(list);
        b.append(h('div.row-end', h('button.btn.danger', {
          onclick: async () => {
            if (await confirmar('Esvaziar a lixeira?', 'Os textos serão apagados de vez. O histórico de versões continua na pasta do livro.', { okTexto: 'Esvaziar', perigo: true })) {
              await emptyTrash();
              draw();
            }
          },
        }, 'Esvaziar lixeira')));
      };
      draw();
    },
  });
}

function renderProgress() {
  const box = document.getElementById('side-progress');
  const total = bookWords();
  const meta = Number(S.book.metas.livro) || 0;
  const hoje = todayWords();
  const diaria = Number(S.book.metas.diaria) || 0;
  const pct = meta ? Math.min(100, (total / meta) * 100) : 0;
  const pctHoje = diaria ? Math.min(100, (hoje / diaria) * 100) : 0;
  box.replaceChildren(
    h('div.prog-line', h('span', 'Livro'), h('b', fmtNum(total)), meta ? h('span.muted', '/ ' + fmtNum(meta)) : null),
    meta ? h('div.bar', h('span', { style: { width: pct + '%' } })) : null,
    h('div.prog-line', h('span', 'Hoje'), h('b', fmtNum(hoje)), diaria ? h('span.muted', '/ ' + fmtNum(diaria)) : null),
    diaria ? h('div.bar.today', { class: 'bar today' + (hoje >= diaria ? ' done' : '') }, h('span', { style: { width: pctHoje + '%' } })) : null,
  );
}

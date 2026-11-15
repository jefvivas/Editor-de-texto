// Lugar e momento da cena (ligados às fichas e à linha do tempo) e lista de revisão por capítulo.
import { h, uid } from './util.js';
import { S, emit, markBook, markFichas, markTempo, findNode, findFicha, DEFAULT_CHECKLIST } from './store.js';
import { icon, popover, closePopover, modal, toast } from './ui.js';

function changed() { markBook(); emit('tree-changed'); }

// =================== lugar ===================

export function lugarDe(node) { return node.lugar ? findFicha(node.lugar)?.ficha : null; }

export function lugarChip(node) {
  const l = lugarDe(node);
  return h('button.chip', { title: 'Onde a cena acontece', class: 'chip' + (l ? ' has-info' : ''), onclick: (e) => lugarPicker(e.currentTarget, node) },
    icon('pin', 12), l ? l.nome : 'Lugar');
}

export function lugarPicker(anchor, node) {
  const box = h('div.trama-pick');
  const escolher = (id) => { node.lugar = id || ''; changed(); closePopover(); };
  const input = h('input.input.small', {
    placeholder: 'Novo lugar…',
    onkeydown: (e) => {
      if (e.key !== 'Enter' || !e.target.value.trim()) return;
      const f = { id: uid('f'), nome: e.target.value.trim(), criado: Date.now() };
      S.fichas.lugares.push(f);
      markFichas();
      escolher(f.id);
      toast(`Ficha de lugar “${f.nome}” criada.`, { acao: 'Abrir', onAcao: () => emit('open-ficha', f.id) });
    },
  });
  box.append(
    h('div.mm-title', 'Onde a cena acontece'),
    h('div.tp-list',
      h('button.tp-row', { onclick: () => escolher('') }, h('span.tp-dot', { style: { background: 'transparent', border: '1px solid var(--line)' } }), h('span.muted', 'Nenhum lugar'), !node.lugar ? icon('check', 14) : null),
      S.fichas.lugares.map((l) => h('button.tp-row', { onclick: () => escolher(l.id) }, icon('pin', 13), h('span.grow', l.nome || 'Sem nome'), node.lugar === l.id ? icon('check', 14) : null))),
    input,
  );
  popover(anchor, box);
  setTimeout(() => { if (!S.fichas.lugares.length) input.focus(); }, 20);
}

// =================== momento (linha do tempo) ===================

export function momentoDe(node) { return S.tempo.find((ev) => ev.cena === node.id) || null; }
export function rotuloMomento(ev) {
  return [ev.ano, ev.quando].filter(Boolean).join(' · ') || ev.titulo || 'Evento';
}

export function momentoChip(node) {
  const ev = momentoDe(node);
  return h('button.chip', { title: ev ? `Linha do tempo: ${ev.titulo || ''}` : 'Quando a cena acontece (linha do tempo)', class: 'chip' + (ev ? ' has-info' : ''), onclick: (e) => momentoPicker(e.currentTarget, node) },
    icon('clock', 12), ev ? rotuloMomento(ev) : 'Momento');
}

export function momentoPicker(anchor, node) {
  const box = h('div.trama-pick.momento-pick');
  const ligar = (ev) => {
    for (const e of S.tempo) if (e.cena === node.id) e.cena = '';
    if (ev) ev.cena = node.id;
    markTempo();
    changed();
    closePopover();
  };
  box.append(
    h('div.mm-title', 'Quando a cena acontece'),
    h('div.tp-list',
      h('button.tp-row', { onclick: () => ligar(null) }, h('span.muted', 'Sem momento'), !momentoDe(node) ? icon('check', 14) : null),
      S.tempo.map((ev) => h('button.tp-row', { onclick: () => ligar(ev), title: ev.descricao || '' },
        h('span.tl-mini', { style: { background: ev.cor || 'var(--accent)' } }),
        h('span.grow', h('b', [ev.ano, ev.quando].filter(Boolean).join(' · ') || '—'), ' ', ev.titulo || 'Sem título'),
        ev.cena && ev.cena !== node.id ? h('span.tp-tag', { title: 'Já ligado a outra cena: ' + (findNode(ev.cena)?.node.titulo || '') }, 'outra cena') : null,
        ev.cena === node.id ? icon('check', 14) : null))),
    h('button.btn.small', {
      onclick: () => {
        const last = S.tempo.at(-1);
        const ev = { id: uid('e'), ano: last?.ano ?? '', quando: '', titulo: node.titulo, descricao: node.sinopse || '', personagens: [...new Set([node.pov, ...(node.presentes || [])].filter(Boolean))], cena: '', cor: '' };
        S.tempo.push(ev);
        ligar(ev);
        toast('Evento criado no fim da linha do tempo.', { acao: 'Ver', onAcao: () => emit('show-view', 'tempo') });
      },
    }, icon('plus', 14), 'Novo evento para esta cena'),
  );
  popover(anchor, box);
}

// =================== lista de revisão por capítulo ===================

export function checklist() { return (S.book.checklist ||= structuredClone(DEFAULT_CHECKLIST)); }

/** O capítulo a que o texto pertence (ou o próprio texto, se estiver solto). */
export function capituloDe(id) {
  let f = findNode(id);
  if (!f || f.root !== 'manuscrito') return null;
  let n = f.node;
  while (n.tipo === 'cena' && f.parent && f.parent.tipo !== 'parte') { n = f.parent; f = findNode(n.id); }
  return n;
}

export function progresso(node) {
  const itens = checklist();
  const feitos = itens.filter((i) => node.checks?.[i.id]).length;
  return { feitos, total: itens.length };
}

export function checkChip(id) {
  const cap = capituloDe(id);
  if (!cap || !checklist().length) return null;
  const { feitos, total } = progresso(cap);
  return h('button.chip', {
    class: 'chip' + (feitos === total ? ' done' : feitos ? ' has-info' : ''),
    title: `Lista de revisão de “${cap.titulo}”`,
    onclick: (e) => checkPicker(e.currentTarget, cap),
  }, icon('check', 12), `Revisão ${feitos}/${total}`);
}

export function checkPicker(anchor, cap) {
  const box = h('div.trama-pick');
  const draw = () => {
    box.replaceChildren(
      h('div.mm-title', `Revisão de “${cap.titulo}”`),
      h('div.tp-list', checklist().map((i) => h('label.tp-row',
        h('input', { type: 'checkbox', checked: !!cap.checks?.[i.id], onchange: (e) => { (cap.checks ||= {})[i.id] = e.target.checked; changed(); } }),
        h('span', i.texto)))),
      h('button.link.small', { onclick: () => { closePopover(); editChecklist(); } }, icon('settings', 13), 'Editar os itens da lista…'),
    );
  };
  draw();
  popover(anchor, box);
}

export function editChecklist() {
  modal({
    titulo: 'Lista de revisão',
    largura: 520,
    corpo: (body) => {
      const draw = () => {
        const itens = checklist();
        body.replaceChildren(
          h('p.muted.small', 'Os passos que você quer cumprir em cada capítulo. Marque-os no cabeçalho do texto ou na tela Metas.'),
          h('div.list', itens.map((i, k) => h('div.list-row',
            h('input.input.small.grow', { value: i.texto, oninput: (e) => { i.texto = e.target.value; markBook(); } }),
            h('button.icon-btn.small', { title: 'Subir', disabled: k === 0, onclick: () => { itens.splice(k - 1, 0, itens.splice(k, 1)[0]); changed(); draw(); } }, icon('up', 13)),
            h('button.icon-btn.small', { title: 'Tirar da lista', onclick: () => { itens.splice(k, 1); changed(); draw(); } }, icon('x', 13)),
          ))),
          h('div.row-start', { style: { marginTop: '10px' } }, h('input.input.small', {
            placeholder: 'Novo item e Enter', style: { width: '280px' },
            onkeydown: (e) => { if (e.key === 'Enter' && e.target.value.trim()) { itens.push({ id: uid('k'), texto: e.target.value.trim() }); changed(); draw(); body.querySelector('.row-start input')?.focus(); } },
          })),
        );
      };
      draw();
    },
    botoes: [{ texto: 'Pronto', primario: true, valor: true, onclick: (close) => { emit('tree-changed'); close(true); } }],
  });
}

// Subtramas: etiquetas coloridas nas cenas ("romance", "mistério do farol").
import { h, uid } from './util.js';
import { S, emit, markBook, walkGen, findTrama, CORES_TRAMA } from './store.js';
import { icon, popover, closePopover, modal, confirmar } from './ui.js';

function changed() { markBook(); emit('tree-changed'); }

export function newTrama(nome) {
  const list = S.book.subtramas ||= [];
  const t = { id: uid('t'), nome: nome.trim(), cor: CORES_TRAMA[list.length % CORES_TRAMA.length] };
  list.push(t);
  return t;
}

/** Etiquetas de um nó (cena ou capítulo), prontas para mostrar. */
export function tramaChips(node, { small = false, onclick } = {}) {
  return (node.tramas || []).map(findTrama).filter(Boolean).map((t) => h('span.trama', {
    class: 'trama' + (small ? ' small' : ''), style: { '--t': t.cor }, title: t.nome, onclick,
  }, t.nome));
}

/** Janelinha para marcar/desmarcar subtramas de uma cena. */
export function tramaPicker(anchor, node) {
  const box = h('div.trama-pick');
  const draw = () => {
    const list = S.book.subtramas || [];
    const input = h('input.input.small', {
      placeholder: 'Nova subtrama…',
      onkeydown: (e) => {
        if (e.key !== 'Enter' || !e.target.value.trim()) return;
        e.preventDefault();
        const t = newTrama(e.target.value);
        (node.tramas ||= []).push(t.id);
        changed();
        draw();
        box.querySelector('input.input')?.focus();
      },
    });
    box.replaceChildren(
      h('div.mm-title', 'Subtramas desta cena'),
      list.length ? h('div.tp-list', list.map((t) => h('label.tp-row',
        h('input', {
          type: 'checkbox', checked: (node.tramas || []).includes(t.id),
          onchange: (e) => {
            node.tramas = (node.tramas || []).filter((x) => x !== t.id);
            if (e.target.checked) node.tramas.push(t.id);
            changed();
          },
        }),
        h('span.tp-dot', { style: { background: t.cor } }), h('span', t.nome),
      ))) : h('p.muted.small', 'Nenhuma subtrama ainda. Crie a primeira:'),
      input,
      h('button.link.small', { style: { marginTop: '8px' }, onclick: () => { closePopover(); manageTramas(); } }, icon('settings', 13), 'Renomear, mudar cor ou apagar…'),
    );
    setTimeout(() => { if (!list.length) input.focus(); }, 20);
  };
  draw();
  popover(anchor, box);
}

export function manageTramas() {
  modal({
    titulo: 'Subtramas',
    largura: 560,
    corpo: (body) => {
      const draw = () => {
        const list = S.book.subtramas || [];
        const count = (id) => [...walkGen(S.book.manuscrito)].filter(({ node }) => (node.tramas || []).includes(id)).length;
        body.replaceChildren(
          h('p.muted.small', 'Subtramas são linhas da história que correm em paralelo. Marque as cenas de cada uma e veja no Mapa se alguma ficou parada ou abandonada.'),
          h('div.list', list.length ? list.map((t) => h('div.list-row',
            h('input.input.small.grow', { value: t.nome, oninput: (e) => { t.nome = e.target.value; markBook(); }, onchange: () => emit('tree-changed') }),
            h('div.tl-colors', CORES_TRAMA.map((c) => h('button.swatch', { class: 'swatch' + (t.cor === c ? ' on' : ''), style: { background: c }, onclick: () => { t.cor = c; changed(); draw(); } }))),
            h('span.muted.small', { style: { width: '64px', textAlign: 'right' } }, `${count(t.id)} cenas`),
            h('button.icon-btn.small', {
              title: 'Apagar subtrama',
              onclick: async () => {
                if (!await confirmar('Apagar subtrama?', `“${t.nome}” sai de todas as cenas. O texto não muda.`, { okTexto: 'Apagar', perigo: true })) return;
                S.book.subtramas = list.filter((x) => x !== t);
                for (const { node } of walkGen(S.book.manuscrito)) if (node.tramas) node.tramas = node.tramas.filter((x) => x !== t.id);
                changed();
                draw();
              },
            }, icon('trash', 14)),
          )) : h('div.list-row.muted', 'Nenhuma subtrama ainda.')),
          h('div.row-start', { style: { marginTop: '10px' } },
            h('input.input.small', {
              placeholder: 'Nome da nova subtrama e Enter',
              style: { width: '260px' },
              onkeydown: (e) => { if (e.key === 'Enter' && e.target.value.trim()) { newTrama(e.target.value); changed(); draw(); body.querySelector('.row-start input')?.focus(); } },
            })),
        );
      };
      draw();
    },
    botoes: [{ texto: 'Pronto', primario: true, valor: true }],
  });
}

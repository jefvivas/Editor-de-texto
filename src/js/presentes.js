// Personagens presentes na cena, marcados à mão.
// Serve para quando o personagem está na cena mas o nome não aparece ("ela", "o irmão").
import { h, htmlToText } from './util.js';
import { S, emit, markBook, getDoc } from './store.js';
import { icon, popover, closePopover } from './ui.js';
import { avatar, fichaRegex } from './fichas.js';

function changed() { markBook(); emit('tree-changed'); }

/** Personagens cujo nome aparece no texto da cena. */
export function mencionados(node) {
  const text = htmlToText(getDoc(node.id));
  return S.fichas.personagens.filter((p) => { const re = fichaRegex(p); return re && re.test(text); }).map((p) => p.id);
}

/** Botão do cabeçalho: mostra quem está marcado. */
export function presentChip(node) {
  const ids = (node.presentes || []).filter((id) => S.fichas.personagens.some((p) => p.id === id));
  const btn = h('button.chip', { title: 'Quem está na cena', onclick: (e) => presentPicker(e.currentTarget, node) }, icon('users', 13));
  if (!ids.length) btn.append('Na cena');
  else {
    const stack = h('span.av-stack');
    for (const id of ids.slice(0, 4)) stack.append(avatar(S.fichas.personagens.find((p) => p.id === id), 18));
    btn.append(stack);
    if (ids.length > 4) btn.append(`+${ids.length - 4}`);
  }
  return btn;
}

/** Avatares pequenos para os cartões do quadro. */
export function presentAvatars(node, skip) {
  const ids = (node.presentes || []).filter((id) => id !== skip);
  const people = ids.map((id) => S.fichas.personagens.find((p) => p.id === id)).filter(Boolean);
  if (!people.length) return null;
  const stack = h('span.av-stack', { title: 'Na cena: ' + people.map((p) => p.nome).join(', ') });
  for (const p of people.slice(0, 3)) stack.append(avatar(p, 18));
  if (people.length > 3) stack.append(h('span.av-more', `+${people.length - 3}`));
  return stack;
}

export function presentPicker(anchor, node) {
  const box = h('div.trama-pick.present-pick');
  let filtro = '';
  const draw = () => {
    const noTexto = new Set(mencionados(node));
    const marcados = new Set(node.presentes || []);
    const q = filtro.trim().toLocaleLowerCase('pt-BR');
    const people = S.fichas.personagens.filter((p) => !q || (p.nome + ' ' + (p.apelidos || '')).toLocaleLowerCase('pt-BR').includes(q));
    const faltam = [...noTexto].filter((id) => !marcados.has(id));
    box.replaceChildren(...[
      h('div.mm-title', 'Quem está nesta cena'),
      S.fichas.personagens.length > 8 ? h('input.input.small', { placeholder: 'Procurar personagem…', value: filtro, oninput: (e) => { filtro = e.target.value; draw(); box.querySelector('input.input')?.focus(); } }) : null,
      S.fichas.personagens.length ? h('div.tp-list', people.map((p) => h('label.tp-row',
        h('input', {
          type: 'checkbox', checked: marcados.has(p.id),
          onchange: (e) => {
            node.presentes = (node.presentes || []).filter((x) => x !== p.id);
            if (e.target.checked) node.presentes.push(p.id);
            changed();
            draw();
          },
        }),
        avatar(p, 20), h('span.grow', p.nome || 'Sem nome'),
        node.pov === p.id ? h('span.tp-tag', 'PDV') : null,
        noTexto.has(p.id) ? h('span.tp-tag', { title: 'O nome aparece no texto da cena' }, 'no texto') : null,
      ))) : h('p.muted.small', 'Crie fichas de personagens para marcar quem está na cena.'),
      faltam.length ? h('button.btn.small', {
        onclick: () => { node.presentes = [...new Set([...(node.presentes || []), ...faltam])]; changed(); draw(); },
      }, `Marcar os ${faltam.length} que aparecem no texto`) : null,
      h('p.muted.small', { style: { margin: '4px 0 0' } }, 'Marque também quem está na cena sem ser chamado pelo nome. O Mapa e as fichas passam a contar essa presença.'),
    ].filter(Boolean));
  };
  draw();
  popover(anchor, box);
}


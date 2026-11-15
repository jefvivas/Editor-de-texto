// Linha do tempo: eventos da história em ordem, com idades dos personagens.
import { h, uid, debounce } from './util.js';
import { S, on, emit, markTempo, walkGen, findNode } from './store.js';
import { icon, confirmar } from './ui.js';
import { avatar } from './fichas.js';

let viewEl;
let filtro = '';
const save = debounce(() => markTempo(), 400);

export function initTimeline(el) {
  viewEl = el;
  on('fichas-changed', () => { if (viewEl.classList.contains('active')) render(); });
}

function num(v) { return v === '' || v == null || Number.isNaN(Number(v)) ? null : Number(v); }

export function render() {
  if (!S.book) return;
  const bar = h('div.view-toolbar',
    h('h2', 'Linha do tempo'),
    h('select.input.small', { onchange: (e) => { filtro = e.target.value; render(); } },
      h('option', { value: '' }, 'Todos os personagens'),
      S.fichas.personagens.map((p) => h('option', { value: p.id, selected: filtro === p.id }, p.nome))),
    h('button.btn.small', {
      title: 'Ordena os eventos pelo campo Ano',
      onclick: () => {
        S.tempo.sort((a, b) => (num(a.ano) ?? Infinity) - (num(b.ano) ?? Infinity));
        markTempo(); render();
      },
    }, 'Ordenar por ano'),
    h('span.grow'),
    h('button.btn.primary.small', { onclick: () => addEvent() }, icon('plus', 14), 'Novo evento'),
  );

  const list = h('div.tl');
  const events = S.tempo.filter((ev) => !filtro || (ev.personagens || []).includes(filtro));
  if (!events.length) {
    list.append(h('div.empty-state',
      icon('timeline', 32),
      h('p', S.tempo.length ? 'Nenhum evento com esse personagem.' : 'Anote os acontecimentos da história em ordem — inclusive o que acontece antes do livro começar.'),
      h('p.muted.small', 'Se você preencher o ano do evento e o ano de nascimento nas fichas, a idade de cada personagem aparece sozinha.')));
  }
  let prevAno = null;
  events.forEach((ev) => {
    const idx = S.tempo.indexOf(ev);
    const ano = num(ev.ano);
    const avisos = [];
    if (ano != null && prevAno != null && ano < prevAno) avisos.push('O ano é anterior ao do evento de cima.');
    if (ano != null) prevAno = ano;

    const chips = (ev.personagens || []).map((pid) => {
      const p = S.fichas.personagens.find((x) => x.id === pid);
      if (!p) return null;
      const nasc = num(p.nascimento);
      const morte = num(p.morte);
      let idade = '';
      if (ano != null && nasc != null) {
        const i = ano - nasc;
        if (i < 0) { avisos.push(`${p.nome} ainda não nasceu (nasce em ${nasc}).`); idade = 'não nasceu'; } else idade = `${i} anos`;
      }
      if (ano != null && morte != null && ano > morte) { avisos.push(`${p.nome} já morreu (em ${morte}).`); idade = '†'; }
      return h('span.chip.person', avatar(p, 18), p.nome, idade ? h('small', ' · ' + idade) : null,
        h('button.x', { title: 'Tirar do evento', onclick: () => { ev.personagens = ev.personagens.filter((x) => x !== pid); save(); render(); } }, '×'));
    });

    const addPerson = h('select.input.small.add-person', {
      onchange: (e) => {
        if (!e.target.value) return;
        (ev.personagens ||= []).push(e.target.value);
        save(); render();
      },
    }, h('option', { value: '' }, '+ personagem'), S.fichas.personagens.filter((p) => !(ev.personagens || []).includes(p.id)).map((p) => h('option', { value: p.id }, p.nome)));

    const scenes = [...walkGen(S.book.manuscrito)].map((x) => x.node);
    const linked = ev.cena && findNode(ev.cena);
    const sceneSel = h('select.input.small', { onchange: (e) => { ev.cena = e.target.value; save(); render(); } },
      h('option', { value: '' }, 'Sem cena ligada'), scenes.map((n) => h('option', { value: n.id, selected: ev.cena === n.id }, n.titulo)));

    list.append(h('div.tl-item', { style: { '--c': ev.cor || 'var(--accent)' } },
      h('div.tl-when',
        h('input.tl-ano', { value: ev.ano ?? '', placeholder: 'Ano', title: 'Ano (número) — usado para calcular idades', oninput: (e) => { ev.ano = e.target.value.trim(); save(); }, onchange: () => render() }),
        h('input.tl-quando', { value: ev.quando || '', placeholder: 'Quando', title: 'Ex.: verão, 3 dias depois, manhã de domingo', oninput: (e) => { ev.quando = e.target.value; save(); } }),
      ),
      h('div.tl-dot'),
      h('div.tl-card',
        h('div.tl-top',
          h('input.tl-title', { value: ev.titulo || '', placeholder: 'O que acontece', oninput: (e) => { ev.titulo = e.target.value; save(); } }),
          h('div.tl-btns',
            h('button.icon-btn', { title: 'Subir', disabled: idx === 0, onclick: () => { S.tempo.splice(idx - 1, 0, S.tempo.splice(idx, 1)[0]); markTempo(); render(); } }, icon('up', 14)),
            h('button.icon-btn', { title: 'Descer', disabled: idx === S.tempo.length - 1, onclick: () => { S.tempo.splice(idx + 1, 0, S.tempo.splice(idx, 1)[0]); markTempo(); render(); } }, icon('down', 14)),
            h('button.icon-btn', { title: 'Inserir evento abaixo', onclick: () => addEvent(idx + 1) }, icon('plus', 14)),
            h('button.icon-btn', {
              title: 'Apagar evento',
              onclick: async () => { if (await confirmar('Apagar evento?', ev.titulo || 'Evento sem título', { okTexto: 'Apagar', perigo: true })) { S.tempo.splice(idx, 1); markTempo(); render(); } },
            }, icon('trash', 14)),
          ),
        ),
        h('textarea.tl-desc', { value: ev.descricao || '', placeholder: 'Detalhes…', rows: 2, oninput: (e) => { ev.descricao = e.target.value; save(); } }),
        h('div.tl-people', ...chips, addPerson),
        h('div.tl-foot',
          sceneSel,
          linked ? h('button.btn.small.ghost', { onclick: () => emit('open-doc', ev.cena) }, icon('pen', 14), 'Abrir cena') : null,
          h('span.grow'),
          h('div.tl-colors', ['#b3542e', '#c98a2b', '#3d8a55', '#3b6fb6', '#7a4fb0', '#9a948a'].map((c) => h('button.swatch', {
            class: 'swatch' + (ev.cor === c ? ' on' : ''), style: { background: c }, title: 'Cor', onclick: () => { ev.cor = c; save(); render(); },
          }))),
        ),
        avisos.length ? h('div.tl-warn', icon('warn', 14), avisos.join(' ')) : null,
      ),
    ));
  });
  viewEl.replaceChildren(bar, h('div.tl-scroll', list));
}

function addEvent(at = S.tempo.length) {
  const prev = S.tempo[at - 1];
  S.tempo.splice(at, 0, { id: uid('e'), ano: prev?.ano ?? '', quando: '', titulo: '', descricao: '', personagens: [], cena: '', cor: '' });
  markTempo();
  render();
  setTimeout(() => viewEl.querySelectorAll('.tl-title')[filtro ? 0 : at]?.focus(), 30);
}

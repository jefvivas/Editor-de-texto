// Fichas de personagens, lugares e objetos.
import { h, uid, debounce, esc, fmtNum, wordsIn, htmlToText } from './util.js';
import { S, on, emit, markFichas, findFicha, fichaNames, walkGen, getDoc, findNode } from './store.js';
import { icon, confirmar, popover, closePopover, toast } from './ui.js';
import { nomesSemFicha } from './analise.js';

export const CATS = {
  personagens: { nome: 'Personagens', um: 'Personagem', icone: 'user' },
  lugares: { nome: 'Lugares', um: 'Lugar', icone: 'pin' },
  objetos: { nome: 'Objetos', um: 'Objeto', icone: 'box' },
  termos: { nome: 'Glossário', um: 'Termo', icone: 'book' },
};

const PAPEIS = ['Protagonista', 'Antagonista', 'Coadjuvante', 'Mentor', 'Interesse amoroso', 'Secundário', 'Figurante'];
const TIPOS_POSSE = ['Item', 'Segredo', 'Habilidade', 'Conhecimento', 'Ferimento', 'Dinheiro', 'Relação'];

// Campos de cada tipo de ficha.
const FIELDS = {
  personagens: [
    { k: 'apelidos', t: 'text', l: 'Outros nomes', ph: 'Apelidos, sobrenome… separados por vírgula' },
    { k: 'papel', t: 'list', l: 'Papel na história', opts: PAPEIS },
    { row: [
      { k: 'nascimento', t: 'number', l: 'Ano de nascimento', ph: 'ex.: 1987' },
      { k: 'morte', t: 'number', l: 'Ano de morte', ph: '—' },
      { k: 'idade', t: 'text', l: 'Idade no início', ph: 'ex.: 34 anos' },
    ] },
    { k: 'aparencia', t: 'area', l: 'Aparência', ph: 'Altura, cabelo, olhos, marcas, roupas, jeito de andar…' },
    { k: 'personalidade', t: 'area', l: 'Personalidade', ph: 'Temperamento, manias, virtudes, defeitos…' },
    { k: 'objetivo', t: 'area', l: 'O que quer e o que teme', ph: 'Desejo, necessidade, medo, ferida…' },
    { k: 'historia', t: 'area', l: 'História', ph: 'Passado, família, eventos que a marcaram…' },
    { k: 'fala', t: 'area', l: 'Jeito de falar', ph: 'Expressões, sotaque, vocabulário…' },
    { k: 'posses', t: 'posses', l: 'O que tem' },
    { k: 'relacoes', t: 'relacoes', l: 'Relações' },
    { k: 'notas', t: 'area', l: 'Anotações' },
  ],
  lugares: [
    { k: 'apelidos', t: 'text', l: 'Outros nomes', ph: 'separados por vírgula' },
    { k: 'tipo', t: 'list', l: 'Tipo', opts: ['Cidade', 'Bairro', 'Casa', 'Prédio', 'Cômodo', 'Região', 'País', 'Mundo'] },
    { k: 'descricao', t: 'area', l: 'Descrição', ph: 'Como é, onde fica…' },
    { k: 'sentidos', t: 'area', l: 'Sons, cheiros e luz', ph: 'O que um personagem percebe ao entrar…' },
    { k: 'historia', t: 'area', l: 'História', ph: 'O que aconteceu aqui antes da história…' },
    { k: 'posses', t: 'posses', l: 'O que tem aqui' },
    { k: 'notas', t: 'area', l: 'Anotações' },
  ],
  objetos: [
    { k: 'apelidos', t: 'text', l: 'Outros nomes', ph: 'separados por vírgula' },
    { k: 'dono', t: 'pessoa', l: 'Com quem está' },
    { k: 'descricao', t: 'area', l: 'Descrição', ph: 'Aparência, material, tamanho…' },
    { k: 'importancia', t: 'area', l: 'Por que importa', ph: 'Poderes, valor, o que representa…' },
    { k: 'historia', t: 'area', l: 'História', ph: 'De onde veio, por quais mãos passou…' },
    { k: 'notas', t: 'area', l: 'Anotações' },
  ],
  termos: [
    { k: 'apelidos', t: 'text', l: 'Outras formas aceitas', ph: 'Plural, variações… separados por vírgula' },
    { k: 'tipo', t: 'list', l: 'Tipo', opts: ['Termo', 'Magia', 'Tecnologia', 'Criatura', 'Planta', 'Instituição', 'Título ou cargo', 'Idioma', 'Costume', 'Moeda', 'Medida', 'Evento histórico'] },
    { k: 'definicao', t: 'area', l: 'O que é', ph: 'Definição curta, como num dicionário…' },
    { k: 'regras', t: 'area', l: 'Regras e limites', ph: 'Como funciona, o que pode e o que não pode…' },
    { k: 'origem', t: 'area', l: 'Origem', ph: 'De onde vem a palavra ou a coisa…' },
    { k: 'notas', t: 'area', l: 'Anotações' },
  ],
};

let cat = 'personagens';
let selId = null;
let filtro = '';
let viewEl;

const changed = debounce(() => markFichas(), 450);

export function initFichas(el) {
  viewEl = el;
  on('fichas-changed', () => { if (viewEl.classList.contains('active')) renderList(); });
}

export function showFicha(id) {
  const f = findFicha(id);
  if (!f) return;
  cat = f.cat;
  selId = id;
  render();
}

export function render() {
  if (!S.book) return;
  const tabs = h('div.seg', Object.entries(CATS).map(([k, v]) => h('button', {
    class: k === cat ? 'on' : '',
    onclick: () => { cat = k; selId = S.fichas[k][0]?.id || null; render(); },
  }, icon(v.icone, 14), v.nome, h('span.n', String(S.fichas[k].length)))));
  const search = h('input.input.search', {
    placeholder: 'Procurar…', value: filtro,
    oninput: (e) => { filtro = e.target.value; renderList(); },
  });
  const add = h('button.btn.primary.small', { onclick: () => addFicha() }, icon('plus', 14), 'Nova');
  const list = h('div.f-list#f-list');
  const detail = h('div.f-detail#f-detail');
  viewEl.replaceChildren(h('div.f-layout',
    h('div.f-side', tabs, h('div.f-tools', search, add), cat === 'personagens' ? sugestoesFichas({ onCriar: () => render() }) : null, list),
    detail,
  ));
  if (!selId || !findFicha(selId)) selId = S.fichas[cat][0]?.id || null;
  renderList();
  renderDetail();
}

function renderList() {
  const list = document.getElementById('f-list');
  if (!list) return;
  const q = filtro.trim().toLocaleLowerCase('pt-BR');
  const items = S.fichas[cat].filter((f) => !q || [f.nome, f.apelidos, f.papel, f.tipo].join(' ').toLocaleLowerCase('pt-BR').includes(q));
  list.replaceChildren(...items.map((f) => h('button.f-item', {
    class: 'f-item' + (f.id === selId ? ' sel' : ''),
    onclick: () => { selId = f.id; renderList(); renderDetail(); },
  }, avatar(f, 32), h('span.f-item-text', h('b', f.nome || 'Sem nome'), h('small', f.papel || f.tipo || (f.dono ? 'com ' + (findFicha(f.dono)?.ficha.nome || '—') : '') || ' ')))));
  if (!items.length) {
    list.append(h('div.f-empty', S.fichas[cat].length ? 'Nada encontrado.' : `Nenhum ${CATS[cat].um.toLowerCase()} ainda. Clique em “Nova”.`));
  }
}

function renderDetail() {
  const box = document.getElementById('f-detail');
  if (!box) return;
  const found = selId && findFicha(selId);
  if (!found) {
    box.replaceChildren(h('div.empty-state', icon(CATS[cat].icone, 32), h('p', cat === 'termos' ? 'Anote as palavras do seu mundo: magias, criaturas, cargos, lugares inventados… O programa sublinha esses termos no texto e avisa quando um deles aparece escrito diferente.' : `Crie fichas para guardar tudo sobre seus ${CATS[cat].nome.toLowerCase()}.`), h('p.muted.small', 'Os nomes ficam sublinhados no texto. Clique num nome para ver a ficha; Ctrl+clique abre a ficha inteira.')));
    return;
  }
  box.replaceChildren(fichaForm(found.ficha, found.cat));
}

function addFicha() {
  const f = { id: uid('f'), nome: '', criado: Date.now() };
  if (cat === 'personagens') { f.posses = []; f.relacoes = []; }
  S.fichas[cat].push(f);
  selId = f.id;
  filtro = '';
  render();
  changed();
  setTimeout(() => document.querySelector('.f-name')?.focus(), 30);
}

export function avatar(f, size = 40) {
  const el = h('span.avatar', { style: { width: size + 'px', height: size + 'px', fontSize: Math.round(size * 0.4) + 'px', '--c': f.cor || colorFor(f.nome || '') } });
  if (f.foto) {
    api.img.read(f.foto).then((src) => { if (src) { el.style.backgroundImage = `url("${src}")`; el.textContent = ''; } });
  }
  el.textContent = initials(f.nome);
  return el;
}
function initials(n) { return (n || '?').trim().split(/\s+/).slice(0, 2).map((p) => p[0]).join('').toUpperCase(); }
function colorFor(s) {
  let x = 0;
  for (const c of s) x = (x * 31 + c.charCodeAt(0)) >>> 0;
  const hues = [12, 28, 160, 200, 215, 260, 330, 95];
  return `hsl(${hues[x % hues.length]} 38% 46%)`;
}

/** Formulário completo de uma ficha (usado na tela de fichas e na tela dividida). */
export function fichaForm(f, c) {
  const set = (k, v) => { f[k] = v; changed(); };
  const nameInput = h('input.f-name', {
    value: f.nome || '', placeholder: `Nome do ${CATS[c].um.toLowerCase()}`,
    oninput: (e) => { set('nome', e.target.value); const it = document.querySelector('.f-item.sel b'); if (it) it.textContent = e.target.value || 'Sem nome'; },
  });
  const av = avatar(f, 76);
  av.classList.add('big');
  av.title = 'Trocar foto';
  av.addEventListener('click', async () => {
    const rel = await api.img.pick();
    if (rel) { set('foto', rel); renderDetail(); }
  });
  const head = h('div.f-head', av, h('div.grow', h('div.f-cat', CATS[c].um), nameInput),
    h('div.f-head-tools',
      h('button.icon-btn', { title: 'Abrir ao lado do texto', onclick: () => emit('open-side-ficha', f.id) }, icon('columns')),
      h('button.icon-btn', {
        title: 'Apagar ficha',
        onclick: async () => {
          if (!await confirmar('Apagar ficha?', `A ficha de “${f.nome || 'sem nome'}” será apagada. O texto do livro não muda.`, { okTexto: 'Apagar', perigo: true })) return;
          S.fichas[c] = S.fichas[c].filter((x) => x.id !== f.id);
          selId = null;
          markFichas();
          render();
        },
      }, icon('trash'))));

  const body = h('div.f-body');
  for (const field of FIELDS[c]) body.append(renderField(f, field, set));

  // Objetos que estão com este personagem
  if (c === 'personagens') {
    const objs = S.fichas.objetos.filter((o) => o.dono === f.id);
    if (objs.length) {
      body.append(h('div.field', h('span.lbl', 'Objetos com este personagem'), h('div.tags', objs.map((o) => h('button.tag', { onclick: () => emit('open-ficha', o.id) }, icon('box', 12), o.nome)))));
    }
  }

  body.append(appearances(f));
  return h('div.f-form', head, body);
}

function renderField(f, field, set) {
  if (field.row) return h('div.f-row', field.row.map((x) => renderField(f, x, set)));
  const lbl = h('span.lbl', field.l);
  switch (field.t) {
    case 'text':
    case 'number':
      return h('label.field', lbl, h('input.input', {
        type: field.t === 'number' ? 'number' : 'text', value: f[field.k] ?? '', placeholder: field.ph || '',
        oninput: (e) => set(field.k, field.t === 'number' ? (e.target.value === '' ? '' : Number(e.target.value)) : e.target.value),
      }));
    case 'list': {
      const id = 'dl-' + field.k;
      return h('label.field', lbl, h('input.input', { value: f[field.k] || '', list: id, placeholder: 'Escolha ou escreva', oninput: (e) => set(field.k, e.target.value) }),
        h('datalist', { id }, field.opts.map((o) => h('option', { value: o }))));
    }
    case 'area': {
      const ta = h('textarea.input', { value: f[field.k] || '', placeholder: field.ph || '', rows: 2, oninput: (e) => { set(field.k, e.target.value); grow(e.target); } });
      requestAnimationFrame(() => grow(ta));
      return h('label.field', lbl, ta);
    }
    case 'pessoa':
      return h('label.field', lbl, h('select.input', { onchange: (e) => set(field.k, e.target.value) },
        h('option', { value: '' }, '—'),
        S.fichas.personagens.map((p) => h('option', { value: p.id, selected: f[field.k] === p.id }, p.nome || 'Sem nome'))));
    case 'posses':
      return possesField(f, field, set);
    case 'relacoes':
      return relacoesField(f, set);
    default:
      return h('div');
  }
}

function grow(ta) { ta.style.height = 'auto'; ta.style.height = Math.max(ta.scrollHeight, 40) + 'px'; }

function possesField(f, field, set) {
  f.posses ||= [];
  const wrap = h('div.field');
  const draw = () => {
    const rows = f.posses.map((p, i) => h('div.posse',
      h('input.input.p-tipo', { value: p.tipo || 'Item', list: 'dl-posse', title: 'Tipo', oninput: (e) => { p.tipo = e.target.value; changed(); } }),
      h('input.input.p-item', { value: p.item || '', placeholder: 'O quê', oninput: (e) => { p.item = e.target.value; changed(); } }),
      h('input.input.p-nota', { value: p.nota || '', placeholder: 'Detalhe (desde quando, onde guarda, quem sabe…)', oninput: (e) => { p.nota = e.target.value; changed(); } }),
      h('button.icon-btn', { title: 'Remover', onclick: () => { f.posses.splice(i, 1); changed(); draw(); } }, icon('x', 14)),
    ));
    wrap.replaceChildren(
      h('span.lbl', field.l, h('small', ' — itens, segredos, habilidades, ferimentos…')),
      h('div.posses', rows.length ? rows : h('div.muted.small', 'Nada anotado ainda.')),
      h('button.btn.small.ghost', { onclick: () => { f.posses.push({ tipo: 'Item', item: '', nota: '' }); changed(); draw(); wrap.querySelector('.posse:last-child .p-item')?.focus(); } }, icon('plus', 14), 'Adicionar'),
      h('datalist#dl-posse', TIPOS_POSSE.map((o) => h('option', { value: o }))),
    );
  };
  draw();
  return wrap;
}

function relacoesField(f, set) {
  f.relacoes ||= [];
  const wrap = h('div.field');
  const draw = () => {
    const outros = S.fichas.personagens.filter((p) => p.id !== f.id);
    const rows = f.relacoes.map((r, i) => h('div.posse',
      h('select.input.p-tipo', { onchange: (e) => { r.com = e.target.value; changed(); } },
        h('option', { value: '' }, 'Quem?'), outros.map((p) => h('option', { value: p.id, selected: r.com === p.id }, p.nome || 'Sem nome'))),
      h('input.input.p-nota', { value: r.tipo || '', placeholder: 'Relação (irmã, rival, deve dinheiro a…)', oninput: (e) => { r.tipo = e.target.value; changed(); } }),
      r.com ? h('button.icon-btn', { title: 'Abrir ficha', onclick: () => emit('open-ficha', r.com) }, icon('link', 14)) : null,
      h('button.icon-btn', { title: 'Remover', onclick: () => { f.relacoes.splice(i, 1); changed(); draw(); } }, icon('x', 14)),
    ));
    wrap.replaceChildren(
      h('span.lbl', 'Relações'),
      h('div.posses', rows.length ? rows : h('div.muted.small', 'Nenhuma relação anotada.')),
      h('button.btn.small.ghost', { onclick: () => { f.relacoes.push({ com: '', tipo: '' }); changed(); draw(); } }, icon('plus', 14), 'Adicionar relação'),
    );
    // relações em que outros apontam para este personagem
    const inversas = S.fichas.personagens.filter((p) => p.id !== f.id && (p.relacoes || []).some((r) => r.com === f.id));
    if (inversas.length) {
      wrap.append(h('div.small.muted', { style: { marginTop: '6px' } }, 'Citado nas fichas de: ',
        ...inversas.map((p) => h('button.tag', { onclick: () => emit('open-ficha', p.id) }, `${p.nome} (${p.relacoes.find((r) => r.com === f.id).tipo || '—'})`))));
    }
  };
  draw();
  return wrap;
}

/** Em quais textos a ficha aparece (procura nome e apelidos). */
/** Expressão que acha o nome e os apelidos de uma ficha no texto. */
export function fichaRegex(f) {
  const names = fichaNames(f);
  if (!names.length) return null;
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![\\p{L}\\p{N}])`, 'giu');
}

/** Textos em que a ficha aparece: pelo nome no texto, marcada como presente ou como ponto de vista. */
export function mentions(f) {
  const re = fichaRegex(f);
  const out = [];
  for (const { node } of walkGen(S.book.manuscrito)) {
    const n = re ? (htmlToText(getDoc(node.id)).match(re) || []).length : 0;
    const marcado = (node.presentes || []).includes(f.id) || node.pov === f.id || node.lugar === f.id;
    if (n || marcado) out.push({ node, n, marcado });
  }
  return out;
}

function appearances(f) {
  const box = h('div.field');
  const list = mentions(f);
  box.append(h('span.lbl', 'Aparece em', h('small', list.length ? ` — ${list.length} ${list.length === 1 ? 'texto' : 'textos'}` : '')));
  if (!list.length) box.append(h('div.muted.small', f.nome ? 'O nome ainda não aparece no manuscrito, e a ficha não foi marcada em nenhuma cena.' : 'Dê um nome para ver onde aparece.'));
  else {
    box.append(h('div.tags', list.map(({ node, n }) => h('button.tag', { onclick: () => emit('open-doc', node.id), title: n ? 'Abrir texto' : 'Marcado como presente na cena (o nome não aparece no texto)' }, n ? `${node.titulo} · ${n}×` : `${node.titulo} · marcado`))));
  }
  return box;
}

/** Cartão rápido que aparece ao clicar num nome no texto. */
export function fichaCard(id, anchor, cleanup) {
  const found = findFicha(id);
  if (!found) { cleanup?.(); return; }
  const { ficha: f, cat: c } = found;
  const lines = [];
  const add = (l, v) => { if (v) lines.push(h('div.cc-line', h('b', l + ': '), String(v).length > 160 ? String(v).slice(0, 160) + '…' : v)); };
  if (c === 'personagens') {
    add('Papel', f.papel);
    add('Idade', f.idade || (f.nascimento ? `nasceu em ${f.nascimento}` : ''));
    add('Aparência', f.aparencia);
    add('Personalidade', f.personalidade);
  } else {
    add('Tipo', f.tipo);
    add('Com', f.dono && findFicha(f.dono)?.ficha.nome);
    add('O que é', f.definicao);
    add('Descrição', f.descricao);
  }
  const posses = (f.posses || []).filter((p) => p.item);
  const content = h('div.ficha-card',
    h('div.cc-head', avatar(f, 36), h('div', h('b', f.nome), h('div.small.muted', CATS[c].um))),
    ...lines,
    posses.length ? h('div.cc-line', h('b', 'Tem: '), posses.map((p) => p.item).join(', ')) : null,
    h('div.cc-foot',
      h('button.btn.small', { onclick: () => { closePopover(); emit('open-side-ficha', id); } }, icon('columns', 14), 'Ao lado'),
      h('button.btn.small.primary', { onclick: () => { closePopover(); emit('open-ficha', id); } }, 'Abrir ficha')),
  );
  popover(anchor, content, { onClose: cleanup });
}

/** Cria uma ficha a partir de um texto selecionado no editor. */
export function fichaFromSelection(nome, categoria = 'personagens') {
  const f = { id: uid('f'), nome: nome.trim(), criado: Date.now() };
  if (categoria === 'personagens') { f.posses = []; f.relacoes = []; }
  S.fichas[categoria].push(f);
  markFichas();
  toast(`Ficha de “${f.nome}” criada.`, { acao: 'Abrir', onAcao: () => emit('open-ficha', f.id) });
  return f;
}

/** Caixa com nomes do texto que ainda não têm ficha, para criar com um clique. */
export function sugestoesFichas({ onCriar } = {}) {
  const lista = nomesSemFicha();
  if (!lista.length) return null;
  const criar = (nomes) => {
    for (const nome of nomes) S.fichas.personagens.push({ id: uid('f'), nome, papel: '', posses: [], relacoes: [], criado: Date.now() });
    markFichas();
    toast(nomes.length === 1 ? `Ficha de “${nomes[0]}” criada.` : `${nomes.length} fichas criadas.`);
    onCriar?.();
  };
  const ignorar = (nome) => {
    (S.book.config.nomesIgnorados ||= []).push(nome);
    emit('revisao-changed');
    onCriar?.();
  };
  return h('div.sug-fichas',
    h('div.sug-head', icon('user', 14), h('b', 'Nomes no texto sem ficha'), h('span.grow'),
      h('button.btn.small', { onclick: () => criar(lista.map((x) => x.nome)) }, `Criar ${lista.length === 1 ? 'a ficha' : `as ${lista.length}`}`)),
    h('div.small.muted', 'Com ficha, eles entram no Mapa, em “Quem fala” e no aviso de nome escrito errado. Clique num nome para criar só ele; ✕ se não for personagem.'),
    h('div.tags', lista.map((x) => h('span.tag.sug-tag',
      h('button.link-plain', { onclick: () => criar([x.nome]), title: 'Criar ficha de personagem' }, `+ ${x.nome}`), h('small.muted', ` ${x.n}×`),
      h('button.x', { title: 'Não é personagem', onclick: () => ignorar(x.nome) }, '×')))),
  );
}

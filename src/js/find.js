// Procurar e substituir (texto atual ou livro todo) e macros de um clique.
import { h, buildRegex, textBlocks, rangeFor, replaceInHtml, parseHtml, debounce, fmtNum, uid, replaceInElement, expandReplacement } from './util.js';
import { S, on, emit, getDoc, setDoc, walkGen, findNode, markBook, nodePath } from './store.js';
import { icon, toast, modal, popover, closePopover, confirmar } from './ui.js';
import { editors } from './editor.js';

const opts = { buscar: '', substituir: '', modo: 'texto', maiusculas: false, palavraInteira: false, escopo: 'livro' };
let results = [];
let cur = -1;
let panel;
let getMain;

export function initFind(panelEl, mainEditorGetter) {
  panel = panelEl;
  getMain = mainEditorGetter;
  on('doc-open', ({ editor }) => { if (!editor.lado && !panel.hidden) highlightOpen(); });
}

export function openFind(replace = false) {
  panel.hidden = false;
  document.body.classList.add('find-open');
  const main = getMain();
  const sel = getSelection().toString();
  if (sel && sel.length < 80 && !sel.includes('\n')) opts.buscar = sel;
  renderPanel();
  const inp = panel.querySelector(replace ? '#f-subst' : '#f-buscar');
  inp?.focus();
  inp?.select();
  if (opts.buscar) runSearch();
}

/** Abre o painel já procurando uma palavra no livro todo (usado pela revisão do livro). */
export function openFindWith({ buscar, id }) {
  Object.assign(opts, { buscar, modo: 'texto', palavraInteira: true, maiusculas: false, escopo: 'livro' });
  panel.hidden = false;
  document.body.classList.add('find-open');
  renderPanel();
  runSearch();
  const i = id ? results.findIndex((r) => r.id === id) : 0;
  if (results.length) go(Math.max(0, i));
}

export function closeFind() {
  panel.hidden = true;
  document.body.classList.remove('find-open');
  for (const e of editors) e.setSearchHighlights([], null);
  results = [];
}

function renderPanel() {
  const field = (id, label, key, ph) => h('label.field.tight', h('span.lbl', label), h('input.input', {
    id, value: opts[key], placeholder: ph,
    oninput: (e) => { opts[key] = e.target.value; if (key === 'buscar') searchSoon(); },
    onkeydown: (e) => {
      if (e.key === 'Enter') { e.preventDefault(); if (key === 'substituir') replaceCurrent(); else step(e.shiftKey ? -1 : 1); }
      if (e.key === 'Escape') { e.preventDefault(); closeFind(); getMain().page.focus(); }
    },
  }));
  const check = (key, label) => h('label.check', h('input', { type: 'checkbox', checked: opts[key], onchange: (e) => { opts[key] = e.target.checked; runSearch(); } }), label);
  const modo = h('div.seg.small', [['texto', 'Texto'], ['curinga', 'Curingas'], ['regex', 'Regex']].map(([k, l]) => h('button', {
    class: opts.modo === k ? 'on' : '', title: k === 'curinga' ? '* = qualquer sequência, ? = um caractere' : k === 'regex' ? 'Expressão regular (avançado). Use $1 na substituição.' : 'Texto exato',
    onclick: () => { opts.modo = k; renderPanel(); runSearch(); },
  }, l)));
  const escopo = h('select.input', { onchange: (e) => { opts.escopo = e.target.value; runSearch(); } },
    [['texto', 'Só no texto aberto'], ['livro', 'No livro todo'], ['tudo', 'Livro e notas']].map(([k, l]) => h('option', { value: k, selected: opts.escopo === k }, l)));

  panel.replaceChildren(
    h('div.panel-head', h('h3', 'Procurar e substituir'), h('button.icon-btn', { title: 'Fechar (Esc)', onclick: closeFind }, icon('x'))),
    h('div.panel-body',
      field('f-buscar', 'Procurar', 'buscar', 'Palavra ou trecho'),
      field('f-subst', 'Substituir por', 'substituir', 'Deixe vazio para apagar'),
      modo,
      h('div.checks', check('maiusculas', 'Diferenciar maiúsculas'), check('palavraInteira', 'Palavra inteira')),
      escopo,
      h('div.find-actions',
        h('button.btn.small', { onclick: () => step(-1), title: 'Anterior (Shift+Enter)' }, icon('up', 14)),
        h('button.btn.small', { onclick: () => step(1), title: 'Próximo (Enter)' }, icon('down', 14)),
        h('span.grow'),
        h('button.btn.small', { onclick: replaceCurrent }, 'Substituir'),
        h('button.btn.small.primary', { onclick: replaceAll }, 'Substituir todos'),
      ),
      h('div.find-status#find-status'),
      h('div.find-results#find-results'),
    ),
  );
  renderResults();
}

const searchSoon = debounce(() => runSearch(), 220);

function scopeNodes() {
  const main = getMain();
  if (opts.escopo === 'texto') return main.docId ? [findNode(main.docId).node] : [];
  const list = [...walkGen(S.book.manuscrito)].map((x) => x.node);
  if (opts.escopo === 'tudo') list.push(...[...walkGen(S.book.notas)].map((x) => x.node));
  return list;
}

export function runSearch() {
  for (const e of editors) if (e.docId) e.save();
  results = [];
  cur = -1;
  const re = buildRegex(opts);
  const status = document.getElementById('find-status');
  if (re?.erro) { status.textContent = 'Expressão inválida: ' + re.erro; status.className = 'find-status err'; renderResults(); return; }
  if (!re) { renderResults(); highlightOpen(); return; }
  for (const node of scopeNodes()) {
    const div = parseHtml(getDoc(node.id));
    textBlocks(div).forEach((b, bi) => {
      re.lastIndex = 0;
      for (const m of b.text.matchAll(re)) {
        if (!m[0].length) continue;
        const a = Math.max(0, m.index - 40);
        results.push({
          id: node.id, bi, s: m.index, e: m.index + m[0].length,
          antes: (a > 0 ? '…' : '') + b.text.slice(a, m.index), achado: m[0], depois: b.text.slice(m.index + m[0].length, m.index + m[0].length + 50),
        });
      }
    });
  }
  // começa a partir do texto aberto
  const main = getMain();
  const first = results.findIndex((r) => r.id === main.docId);
  cur = first >= 0 ? first - 1 : -1;
  renderResults();
  highlightOpen();
}

function renderResults() {
  const box = document.getElementById('find-results');
  const status = document.getElementById('find-status');
  if (!box) return;
  if (status && !status.classList.contains('err')) {
    const docs = new Set(results.map((r) => r.id)).size;
    status.textContent = opts.buscar ? (results.length ? `${fmtNum(results.length)} ${results.length === 1 ? 'ocorrência' : 'ocorrências'} em ${docs} ${docs === 1 ? 'texto' : 'textos'}` : 'Nada encontrado.') : '';
  }
  status?.classList.remove('err');
  box.replaceChildren();
  let lastId = null;
  results.slice(0, 500).forEach((r, i) => {
    if (r.id !== lastId) {
      lastId = r.id;
      const f = findNode(r.id);
      box.append(h('div.fr-doc', f ? nodePath(r.id).join(' › ') : '?'));
    }
    box.append(h('button.fr-item', { class: 'fr-item' + (i === cur ? ' cur' : ''), onclick: () => go(i) },
      h('span.muted', r.antes), h('mark', r.achado), h('span.muted', r.depois)));
  });
  if (results.length > 500) box.append(h('div.muted.small', `…e mais ${fmtNum(results.length - 500)}.`));
}

function liveRanges(editor) {
  const re = buildRegex(opts);
  if (!re || re.erro || !editor.docId) return [];
  const out = [];
  textBlocks(editor.page).forEach((b, bi) => {
    re.lastIndex = 0;
    for (const m of b.text.matchAll(re)) if (m[0].length) out.push({ r: rangeFor(b, m.index, m.index + m[0].length), bi, s: m.index });
  });
  return out;
}

function highlightOpen() {
  for (const e of editors) {
    if (panel.hidden) { e.setSearchHighlights([], null); continue; }
    const rs = liveRanges(e);
    const c = results[cur];
    const curR = c && c.id === e.docId && !e.lado ? rs.find((x) => x.bi === c.bi && x.s === c.s)?.r : null;
    e.setSearchHighlights(rs.map((x) => x.r), curR);
  }
}

function step(d) {
  if (!results.length) { runSearch(); if (!results.length) return; }
  go((cur + d + results.length) % results.length);
}

function go(i) {
  cur = i;
  const r = results[i];
  const main = getMain();
  if (main.docId !== r.id) emit('open-doc', r.id);
  const blocks = textBlocks(main.page);
  const b = blocks[r.bi];
  if (!b) return;
  const range = rangeFor(b, r.s, r.e);
  highlightOpen();
  const rect = range.getBoundingClientRect();
  const sr = main.scroller.getBoundingClientRect();
  main.scroller.scrollBy({ top: rect.top - sr.top - sr.height / 3, behavior: 'smooth' });
  const sel = getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
  renderResults();
  document.querySelector('.fr-item.cur')?.scrollIntoView({ block: 'nearest' });
}

function replaceCurrent() {
  const main = getMain();
  const r = results[cur];
  if (!r || r.id !== main.docId) { step(1); return; }
  const re = buildRegex(opts);
  const b = textBlocks(main.page)[r.bi];
  const m = [...b.text.matchAll(re)].find((x) => x.index === r.s);
  if (!m) { runSearch(); return; }
  const text = expandReplacement(opts.substituir, m, opts.modo);
  const range = rangeFor(b, r.s, r.e);
  main.page.focus();
  const sel = getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
  if (text) document.execCommand('insertText', false, text); else document.execCommand('delete');
  main.save();
  const keep = cur;
  runSearch();
  if (results.length) go(Math.min(keep, results.length - 1));
}

async function replaceAll() {
  const re = buildRegex(opts);
  if (!re || re.erro) return;
  for (const e of editors) if (e.docId) e.save();
  const ids = [...new Set(results.map((r) => r.id))];
  if (!ids.length) return;
  const total = results.length;
  if (ids.length > 1 && !await confirmar('Substituir em todo o livro?', `Serão ${fmtNum(total)} substituições em ${ids.length} textos. Você pode desfazer logo em seguida.`, { okTexto: 'Substituir' })) return;
  const backup = new Map();
  for (const id of ids) {
    const before = getDoc(id);
    const { html } = replaceInHtml(before, re, opts.substituir, opts.modo);
    backup.set(id, before);
    setDoc(id, html);
  }
  toast(`${fmtNum(total)} substituições feitas.`, { acao: 'Desfazer', tempo: 9000, onAcao: () => { for (const [id, html] of backup) setDoc(id, html); runSearch(); } });
  runSearch();
}

// =================== MACROS ===================

export function macroMenu(anchor) {
  const main = getMain();
  const list = h('div.macro-menu');
  list.append(h('div.mm-title', 'Macros'));
  if (!S.book.macros.length) list.append(h('div.muted.small', 'Nenhuma macro ainda.'));
  for (const m of S.book.macros) {
    list.append(h('div.mm-row',
      h('div.mm-name', icon('zap', 14), h('span', m.nome), m.atalho ? h('kbd', `Ctrl+Alt+${m.atalho}`) : null),
      h('div.mm-btns',
        h('button.btn.small', { disabled: !main.docId, onclick: () => { closePopover(); runMacro(m, 'texto'); } }, 'Neste texto'),
        h('button.btn.small', { onclick: () => { closePopover(); runMacro(m, 'livro'); } }, 'No livro todo'),
      ),
    ));
  }
  list.append(h('div.mm-foot', h('button.link', { onclick: () => { closePopover(); macroEditor(); } }, icon('settings', 14), 'Criar e editar macros…')));
  popover(anchor, list, { align: 'right' });
}

export function runMacroByShortcut(n) {
  const m = S.book.macros.find((x) => Number(x.atalho) === n);
  if (!m) return false;
  runMacro(m, 'texto');
  return true;
}

function applySteps(html, passos) {
  let total = 0;
  const div = parseHtml(html);
  for (const p of passos) {
    const re = buildRegex(p);
    if (!re || re.erro) continue;
    total += replaceInElement(div, re, p.formato && !p.substituir ? null : p.substituir, p.modo, false, p.formato || '');
  }
  return { html: div.innerHTML, n: total };
}

export async function runMacro(m, escopo) {
  const main = getMain();
  for (const e of editors) if (e.docId) e.save();
  const ids = escopo === 'texto' ? (main.docId ? [main.docId] : []) : [...walkGen(S.book.manuscrito)].map((x) => x.node.id);
  const backup = new Map();
  let total = 0;
  let docs = 0;
  for (const id of ids) {
    const before = getDoc(id);
    const { html, n } = applySteps(before, m.passos);
    if (n && html !== before) {
      backup.set(id, before);
      setDoc(id, html);
      total += n;
      docs++;
    }
  }
  if (!total) { toast(`${m.nome}: nada para mudar.`); return; }
  toast(`${m.nome}: ${fmtNum(total)} ${total === 1 ? 'alteração' : 'alterações'}${docs > 1 ? ` em ${docs} textos` : ''}.`, {
    acao: 'Desfazer', tempo: 10000,
    onAcao: () => { for (const [id, html] of backup) setDoc(id, html); toast('Macro desfeita.'); },
  });
}

const FORMATOS = [['', 'Só substituir'], ['i', 'Pôr em itálico'], ['b', 'Pôr em negrito'], ['u', 'Sublinhar'], ['-i', 'Tirar itálico'], ['-b', 'Tirar negrito']];

export function macroEditor() {
  let sel = S.book.macros[0]?.id || null;
  modal({
    titulo: 'Macros',
    largura: 920,
    corpo: (body) => {
      const draw = () => {
        const left = h('div.me-list',
          ...S.book.macros.map((m) => h('button.me-item', { class: 'me-item' + (m.id === sel ? ' sel' : ''), onclick: () => { sel = m.id; draw(); } }, icon('zap', 14), m.nome || 'Sem nome')),
          h('button.btn.small.ghost', {
            onclick: () => {
              const used = new Set(S.book.macros.map((x) => Number(x.atalho)));
              const free = [1, 2, 3, 4, 5, 6, 7, 8, 9].find((n) => !used.has(n)) || 0;
              const m = { id: uid('m'), nome: 'Nova macro', atalho: free, passos: [{ buscar: '', substituir: '', modo: 'texto', maiusculas: false, palavraInteira: false }] };
              S.book.macros.push(m);
              sel = m.id;
              markBook();
              draw();
            },
          }, icon('plus', 14), 'Nova macro'),
        );
        const m = S.book.macros.find((x) => x.id === sel);
        const right = h('div.me-detail');
        if (m) {
          right.append(
            h('div.me-top',
              h('label.field.grow', h('span.lbl', 'Nome'), h('input.input', { value: m.nome, oninput: (e) => { m.nome = e.target.value; markBook(); } })),
              h('label.field', h('span.lbl', 'Atalho'), h('select.input', { onchange: (e) => { m.atalho = Number(e.target.value); markBook(); } },
                h('option', { value: 0 }, 'Nenhum'), [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => h('option', { value: n, selected: Number(m.atalho) === n }, `Ctrl+Alt+${n}`)))),
              h('button.icon-btn', {
                title: 'Apagar macro', style: { alignSelf: 'flex-end', marginBottom: '4px' },
                onclick: async () => {
                  if (!await confirmar('Apagar macro?', `“${m.nome}” será apagada.`, { okTexto: 'Apagar', perigo: true })) return;
                  S.book.macros = S.book.macros.filter((x) => x !== m); sel = S.book.macros[0]?.id; markBook(); draw();
                },
              }, icon('trash')),
            ),
            h('p.muted.small', 'A macro faz os passos em ordem, de cima para baixo. Cada passo procura um trecho e troca por outro, ou aplica uma formatação nele.'),
          );
          const steps = h('div.me-steps');
          m.passos.forEach((p, i) => {
            const err = buildRegex(p)?.erro;
            steps.append(h('div.me-step', { class: 'me-step' + (err ? ' err' : '') },
              h('span.me-n', String(i + 1)),
              h('div.me-fields',
                h('div.me-line',
                  h('input.input', { value: p.buscar, placeholder: 'Procurar', title: err || '', oninput: (e) => { p.buscar = e.target.value; markBook(); test(); } }),
                  h('span.me-arrow', '→'),
                  h('input.input', { value: p.substituir, placeholder: p.formato ? '(mantém o texto)' : 'Substituir por (vazio apaga)', oninput: (e) => { p.substituir = e.target.value; markBook(); test(); } }),
                ),
                h('div.me-line.small',
                  h('select.input.small', { onchange: (e) => { p.modo = e.target.value; markBook(); draw(); } },
                    [['texto', 'Texto exato'], ['curinga', 'Curingas * ?'], ['regex', 'Regex']].map(([k, l]) => h('option', { value: k, selected: p.modo === k }, l))),
                  h('select.input.small', { onchange: (e) => { p.formato = e.target.value; markBook(); draw(); } },
                    FORMATOS.map(([k, l]) => h('option', { value: k, selected: (p.formato || '') === k }, l))),
                  h('label.check', h('input', { type: 'checkbox', checked: !!p.maiusculas, onchange: (e) => { p.maiusculas = e.target.checked; markBook(); test(); } }), 'Maiúsc.'),
                  h('label.check', h('input', { type: 'checkbox', checked: !!p.palavraInteira, onchange: (e) => { p.palavraInteira = e.target.checked; markBook(); test(); } }), 'Palavra inteira'),
                  h('input.input.small.grow', { value: p.descricao || '', placeholder: 'Anotação (opcional)', oninput: (e) => { p.descricao = e.target.value; markBook(); } }),
                ),
              ),
              h('div.me-step-btns',
                h('button.icon-btn', { title: 'Subir', disabled: i === 0, onclick: () => { m.passos.splice(i - 1, 0, m.passos.splice(i, 1)[0]); markBook(); draw(); } }, icon('up', 14)),
                h('button.icon-btn', { title: 'Descer', disabled: i === m.passos.length - 1, onclick: () => { m.passos.splice(i + 1, 0, m.passos.splice(i, 1)[0]); markBook(); draw(); } }, icon('down', 14)),
                h('button.icon-btn', { title: 'Remover passo', onclick: () => { m.passos.splice(i, 1); markBook(); draw(); } }, icon('x', 14)),
              ),
            ));
          });
          right.append(steps, h('button.btn.small.ghost', { onclick: () => { m.passos.push({ buscar: '', substituir: '', modo: 'texto' }); markBook(); draw(); } }, icon('plus', 14), 'Adicionar passo'));

          // área de teste
          const input = h('div.me-test-in', { contenteditable: 'true', spellcheck: 'false', html: testSample });
          const output = h('div.me-test-out');
          const count = h('span.muted.small');
          const test = () => {
            const r = applySteps(input.innerHTML, m.passos);
            output.innerHTML = r.html;
            count.textContent = `${r.n} ${r.n === 1 ? 'alteração' : 'alterações'}`;
          };
          input.addEventListener('input', () => { testSample = input.innerHTML; test(); });
          right.append(h('div.me-test',
            h('div', h('span.lbl', 'Teste aqui (edite à vontade)'), input),
            h('div', h('span.lbl', 'Resultado ', count), output)));
          test();
        } else {
          right.append(h('div.empty-state', h('p', 'Crie uma macro para repetir uma sequência de correções com um clique.')));
        }
        body.replaceChildren(h('div.me-layout', left, right));
      };
      draw();
    },
    botoes: [{ texto: 'Fechar', primario: true, valor: true }],
  });
}
let testSample = '<p>- Olá - disse ela...  "Você veio"? Ele respondeu  : \'sim\'.</p><p>-Então vamos, João.</p>';

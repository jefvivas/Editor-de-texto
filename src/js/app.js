// Escrivaninha — inicialização e ligação entre as partes.
import { h, $, $$, fmtNum, debounce, esc } from './util.js';
import {
  S, on, emit, createProject, openProject, flush, findNode, findFicha, nodeWords, docWords, bookWords, todayWords, markBook, allNodes, allFichas, saveVersion, getDoc, nodePath,
} from './store.js';
import { icon, hydrateIcons, toast, modal, ask, contextMenu } from './ui.js';
import { Editor, revisao, activeEditor, refreshAllEditors, editors, setActiveEditor } from './editor.js';
import { initTree, render as renderTree, newItem, getSelectedId, startRename } from './tree.js';
import { initFichas, render as renderFichas, showFicha, fichaForm, fichaCard, fichaFromSelection, CATS } from './fichas.js';
import { initBoard, render as renderBoard, showBoard } from './board.js';
import { initTimeline, render as renderTimeline } from './timeline.js';
import { initStats, render as renderStats } from './stats.js';
import { initFind, openFind, openFindWith, closeFind, macroMenu, macroEditor, runMacroByShortcut, runMacro } from './find.js';
import { typoPopover, openBookReview, bookPages } from './analise.js';
import { dialogPopover } from './dialogos.js';
import { initMapa, render as renderMapa } from './mapa.js';
import { filterTrama } from './board.js';
import { initLeitura, alternar as alternarLeitura, fecharLeitura, estadoLeitura } from './leitura.js';
import { importarArquivo } from './importar.js';
import { initFoco, entrar as entrarFoco, sair as sairFoco } from './foco.js';
import { initAtualizacao, secaoPrograma } from './atualizacao.js';
import { openHistory } from './history.js';
import { openExport, previewPrint } from './export.js';

let mainEd;
let sideEd;
let view = 'escrever';
let backupTimer = null;
let lastBackup = null;
let sideMode = null; // { tipo: 'doc'|'ficha', id }

// ---------- tema ----------
const TEMAS = ['claro', 'sepia', 'escuro'];
async function applyTheme(t) {
  document.documentElement.dataset.theme = t;
  const btn = $('#btn-theme');
  if (btn) btn.replaceChildren(icon(t === 'escuro' ? 'sun' : 'moon'));
}

// ---------- início ----------
async function boot() {
  hydrateIcons();
  const prefs = await api.prefs.get();
  applyTheme(prefs.tema || 'claro');
  revisao.maquina = !!prefs.maquina;
  document.execCommand('defaultParagraphSeparator', false, 'p');

  if (window.__SMOKE__) return; // o teste automático controla a abertura
  if (prefs.ultimo) {
    try { await openProject(prefs.ultimo); return startApp(); } catch (e) { console.warn('não abriu o último livro', e); }
  }
  showWelcome();
}

async function showWelcome() {
  $('#app').hidden = true;
  $('#welcome').hidden = false;
  const prefs = await api.prefs.get();
  const box = $('#recent');
  const recentes = prefs.recentes || [];
  box.replaceChildren(...(recentes.length ? recentes.map((r) => h('button.recent-item', {
    onclick: async () => {
      try { await openProject(r.dir); startApp(); } catch (e) {
        toast('Não consegui abrir: ' + e.message, { tipo: 'err' });
        await api.prefs.set({ recentes: recentes.filter((x) => x.dir !== r.dir) });
        showWelcome();
      }
    },
  }, icon('book', 18), h('span', h('b', r.titulo), h('small', r.dir)))) : [h('p.muted.small', 'Os livros abertos recentemente aparecem aqui.')]));
}

$('#new-book').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const titulo = String(fd.get('titulo')).trim();
  if (!titulo) return;
  const dir = await api.project.pickFolder('Onde guardar o livro? (uma pasta nova será criada aqui)');
  if (!dir) return;
  await createProject(dir, titulo, String(fd.get('autor') || '').trim());
  startApp();
  toast(`Livro criado em ${S.dir}`, { tempo: 6000 });
});

$('#btn-new-from-word').addEventListener('click', async () => {
  const form = $('#new-book');
  const arq = await api.importar();
  if (!arq) return;
  const titulo = String(form.titulo.value).trim() || arq.nome;
  const dir = await api.project.pickFolder('Onde guardar o livro? (uma pasta nova será criada aqui)');
  if (!dir) return;
  await createProject(dir, titulo, String(form.autor.value || '').trim());
  startApp();
  await importarArquivo(arq);
});

$('#btn-open-book').addEventListener('click', async () => {
  const dir = await api.project.pickFolder('Abrir a pasta de um livro');
  if (!dir) return;
  try { await openProject(dir); startApp(); } catch (e) { toast(e.message, { tipo: 'err', tempo: 6000 }); }
});

let started = false;
function startApp() {
  $('#welcome').hidden = true;
  $('#app').hidden = false;
  api.win.title(`${S.book.titulo} — Escrivaninha`);
  $('#book-title').textContent = S.book.titulo;
  $('#book-title').title = S.dir;
  if (!started) { wireOnce(); started = true; }
  renderTree();
  const first = S.book.ultimoAberto && findNode(S.book.ultimoAberto) ? S.book.ultimoAberto : allNodes()[0]?.id;
  mainEd.open(first || null);
  setView('escrever');
  updateStatus();
  scheduleBackup(true);
}

function wireOnce() {
  mainEd = new Editor($('#pane-main'));
  sideEd = new Editor(h('div.pane-inner'), { lado: true });
  setActiveEditor(mainEd);

  initTree({ onOpen: (id) => openDoc(id) });
  initFichas($('#view-fichas'));
  initBoard($('#view-quadro'));
  initTimeline($('#view-tempo'));
  initStats($('#view-metas'));
  initMapa($('#view-mapa'));
  initLeitura($('#leitura-bar'), () => mainEd);
  $('#btn-ouvir').addEventListener('mousedown', (e) => e.preventDefault());
  $('#btn-ouvir').addEventListener('click', () => alternarLeitura());
  initFind($('#find-panel'), () => mainEd);

  // abas
  for (const b of $$('#view-tabs button')) b.addEventListener('click', () => setView(b.dataset.view));

  // barra de formatação
  for (const b of $$('#formatbar [data-cmd]')) {
    b.addEventListener('mousedown', (e) => e.preventDefault()); // não tira o cursor do texto
    b.addEventListener('click', () => {
      const ed = activeEditor || mainEd;
      if (b.dataset.cmd === 'comentar') ed.addComment(); else ed.cmd(b.dataset.cmd);
    });
  }
  $('#block-style').addEventListener('change', (e) => { (activeEditor || mainEd).cmd(e.target.value); e.target.blur(); });
  for (const b of $$('[data-rev]')) {
    b.classList.toggle('on', !!revisao[b.dataset.rev]);
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('click', () => {
      const k = b.dataset.rev;
      revisao[k] = !revisao[k];
      b.classList.toggle('on', revisao[k]);
      for (const ed of editors) ed.analyze();
    });
  }
  $('#btn-split').addEventListener('click', () => toggleSide());
  $('#btn-focus').addEventListener('click', () => toggleFocus());
  initFoco({ sair: () => toggleFocus(false), ouvir: () => alternarLeitura() });
  initAtualizacao({ salvar: () => saveAll() });
  $('#btn-sidebar').addEventListener('click', () => document.body.classList.toggle('no-sidebar'));
  $('#btn-find').addEventListener('click', () => { setView('escrever'); openFind(); });
  $('#btn-macros').addEventListener('click', (e) => macroMenu(e.currentTarget));
  $('#btn-export').addEventListener('click', () => openExport(mainEd.docId));
  $('#btn-preview').addEventListener('click', () => previewPrint());
  $('#btn-settings').addEventListener('click', () => openSettings());
  $('#btn-theme').addEventListener('click', async () => {
    const cur = document.documentElement.dataset.theme || 'claro';
    const next = TEMAS[(TEMAS.indexOf(cur) + 1) % TEMAS.length];
    applyTheme(next);
    await api.prefs.set({ tema: next });
    toast({ claro: 'Tema claro', sepia: 'Tema sépia', escuro: 'Tema escuro' }[next], { tempo: 1200 });
  });
  $('#st-backup').addEventListener('click', () => openSettings('seguranca'));
  $('#book-title').addEventListener('click', () => contextMenu($('#book-title').getBoundingClientRect().left, 44, [
    { texto: 'Abrir pasta do livro', icone: 'folder', onclick: () => api.shell.openFolder() },
    { texto: 'Trocar de livro…', icone: 'book', onclick: async () => { await saveAll(); showWelcome(); } },
    { texto: 'Configurações', icone: 'settings', onclick: () => openSettings() },
  ]));

  // eventos entre módulos
  on('open-doc', (id) => openDoc(id));
  on('open-side', (id) => openSide({ tipo: 'doc', id }));
  on('open-side-ficha', (id) => openSide({ tipo: 'ficha', id }));
  on('close-side', () => toggleSide(false));
  on('open-ficha', (id) => { setView('fichas'); showFicha(id); });
  on('show-board', (id) => { setView('quadro'); showBoard(id); });
  on('open-history', (id) => openHistory(id));
  on('ficha-card', ({ id, anchor, cleanup }) => fichaCard(id, anchor, cleanup));
  on('name-typo', (info) => typoPopover(info));
  on('dialog-prob', (info) => dialogPopover(info));
  on('set-revisao', ({ k, v }) => {
    revisao[k] = v;
    $(`[data-rev="${k}"]`)?.classList.toggle('on', !!v);
    for (const ed of editors) ed.analyze();
  });
  on('show-board-trama', (id) => { setView('quadro'); filterTrama(id); });
  on('import', () => { saveAll().then(() => importarArquivo()); });
  on('show-view', (v) => setView(v));
  on('find-word', ({ buscar, id }) => { setView('escrever'); if (id) openDoc(id); openFindWith({ buscar, id }); });
  on('run-macro', ({ macro, escopo }) => runMacro(macro, escopo));
  $('#btn-review').addEventListener('click', () => openBookReview(mainEd.docId));
  on('doc-changed', () => updateStatusSoon());
  on('selection', (ed) => {
    updateStatusSoon();
    const b = ed.currentBlock();
    const tag = b?.tagName?.toLowerCase();
    $('#block-style').value = ['h1', 'h2', 'h3', 'blockquote'].includes(tag) ? tag : 'p';
  });
  on('doc-open', () => updateStatus());
  on('analysis', (ed) => { if (ed === (activeEditor || mainEd)) updateRevCounts(ed); });
  on('editor-focus', (ed) => updateRevCounts(ed));
  on('save-state', (s) => {
    const el = $('#save-state');
    el.textContent = { salvando: 'Salvando…', salvo: 'Salvo', erro: 'Erro ao salvar!' }[s];
    el.className = 'save-state ' + s;
  });
  on('tree-changed', () => updateSidePicker());
  on('fichas-changed', () => updateSidePicker());

  // atalhos
  document.addEventListener('keydown', onKey);

  // fechar o programa: salva tudo
  api.onFlush(async () => { await saveAll(); });
  api.onCtxFicha((texto, cat) => fichaFromSelection(texto, cat));
  window.addEventListener('beforeunload', () => { mainEd.save(); sideEd.save(); });
}

async function saveAll() {
  mainEd?.save();
  sideEd?.save();
  await flush();
}

function openDoc(id) {
  if (!findNode(id)) return;
  setView('escrever');
  mainEd.open(id);
}

function setView(v) {
  view = v;
  for (const b of $$('#view-tabs button')) b.classList.toggle('on', b.dataset.view === v);
  for (const s of $$('.view')) s.classList.toggle('on', s.id === 'view-' + v);
  for (const s of $$('.view')) s.classList.toggle('active', s.id === 'view-' + v);
  if (v !== 'escrever') { mainEd.save(); sideEd.save(); }
  if (v === 'quadro') renderBoard();
  if (v === 'fichas') renderFichas();
  if (v === 'tempo') renderTimeline();
  if (v === 'metas') renderStats();
  if (v === 'mapa') renderMapa();
  if (v === 'escrever') { refreshAllEditors(); }
}

// ---------- tela dividida ----------
function toggleSide(force) {
  const pane = $('#pane-side');
  const show = force ?? pane.hidden;
  if (!show) {
    sideEd.save();
    pane.hidden = true;
    sideEd.close();
    sideMode = null;
    document.body.classList.remove('split');
    return;
  }
  // abre com a primeira nota, se houver
  const firstNote = S.book.notas.length ? allNotes()[0] : null;
  openSide(sideMode || (firstNote ? { tipo: 'doc', id: firstNote.id } : { tipo: 'vazio' }));
}

function allNotes() {
  const out = [];
  const walk = (l) => { for (const n of l) { out.push(n); walk(n.filhos || []); } };
  walk(S.book.notas);
  return out;
}

function openSide(mode) {
  setView('escrever');
  const pane = $('#pane-side');
  pane.hidden = false;
  document.body.classList.add('split');
  sideMode = mode;
  const content = $('#side-content');
  sideEd.save();
  if (mode.tipo === 'doc' && findNode(mode.id)) {
    content.replaceChildren(sideEd.container);
    sideEd.open(mode.id);
  } else if (mode.tipo === 'ficha') {
    sideEd.close();
    const f = findFicha(mode.id);
    content.replaceChildren(f ? h('div.side-ficha', fichaForm(f.ficha, f.cat)) : h('div.empty-state', h('p', 'Ficha não encontrada.')));
  } else {
    sideEd.close();
    content.replaceChildren(h('div.empty-state', h('p', 'Escolha acima o que ver ao lado do texto: uma nota, uma ficha ou outro capítulo.')));
  }
  updateSidePicker();
}

function updateSidePicker() {
  const box = $('#side-pick');
  if (!box || $('#pane-side').hidden) return;
  const sel = h('select.input.small', {
    onchange: (e) => {
      const [tipo, id] = e.target.value.split(':');
      if (tipo) openSide({ tipo, id });
    },
  });
  const cur = sideMode ? `${sideMode.tipo}:${sideMode.id}` : '';
  const grp = (label, items) => {
    if (!items.length) return;
    const g = h('optgroup', { label });
    for (const [v, t] of items) g.append(h('option', { value: v, selected: v === cur }, t));
    sel.append(g);
  };
  sel.append(h('option', { value: '' }, 'Escolha o que ver ao lado…'));
  grp('Notas e pesquisa', allNotes().map((n) => [`doc:${n.id}`, n.titulo]));
  grp('Fichas', allFichas().map((f) => [`ficha:${f.id}`, `${f.nome || 'Sem nome'} (${CATS[f._cat].um.toLowerCase()})`]));
  const ms = [];
  const walk = (l, d) => { for (const n of l) { ms.push([`doc:${n.id}`, ' '.repeat(d) + n.titulo]); walk(n.filhos || [], d + 1); } };
  walk(S.book.manuscrito, 0);
  grp('Manuscrito', ms);
  box.replaceChildren(sel, h('button.icon-btn', { title: 'Fechar painel', onclick: () => toggleSide(false) }, icon('x')));
}

// ---------- modo foco ----------
function toggleFocus(force) {
  const on_ = force ?? !document.body.classList.contains('focus');
  document.body.classList.toggle('focus', on_);
  if (on_) entrarFoco(); else sairFoco();
  revisao.foco = on_;
  if (on_) {
    setView('escrever');
    mainEd.page.focus();
    setTimeout(() => mainEd.typewriter(), 600); // depois que a tela cheia terminar de abrir
  }
  for (const ed of editors) ed.updateFocusDim();
  updateStatus();
}

// ---------- barra de status ----------
const updateStatusSoon = debounce(() => updateStatus(), 250);
function updateStatus() {
  if (!S.book) return;
  const ed = activeEditor || mainEd;
  const parts = [];
  const f = ed?.docId && findNode(ed.docId);
  if (f) {
    parts.push(`${f.node.tipo === 'nota' ? 'Nota' : f.node.titulo}: ${fmtNum(docWords(f.node.id))}`);
    if (f.parent && f.root === 'manuscrito') parts.push(`${f.parent.titulo}: ${fmtNum(nodeWords(f.parent))}`);
  }
  const total = bookWords();
  const bp = bookPages();
  parts.push(`Livro: ${fmtNum(total)} (≈ ${fmtNum(bp.paginas)} pág. · ${bp.tempo} de leitura)`);
  const sel = ed?.selectionWords?.() || 0;
  if (sel) parts.push(`Seleção: ${fmtNum(sel)}`);
  $('#st-words').textContent = parts.join('  ·  ');
  const ft = $('#foco-texto');
  if (ft) ft.textContent = f ? `${f.node.titulo}: ${fmtNum(docWords(f.node.id))} palavras  ·  Livro: ${fmtNum(total)}` : '';
  const hoje = todayWords();
  const meta = Number(S.book.metas.diaria) || 0;
  $('#st-today').textContent = meta ? `Hoje: ${fmtNum(hoje)} / ${fmtNum(meta)}` : `Hoje: ${fmtNum(hoje)}`;
  $('#st-today').classList.toggle('hit', meta > 0 && hoje >= meta);
  $('#focus-words').textContent = meta ? `${fmtNum(hoje)} / ${fmtNum(meta)} hoje` : `${fmtNum(hoje)} palavras hoje`;
  for (const ed2 of editors) ed2.updateWordChip();
}

function updateRevCounts(ed) {
  const st = ed.stats || {};
  for (const k of ['nomes', 'dialogo', 'repeticao', 'longa', 'adverbio']) {
    const n = $(`[data-rev="${k}"] .n`);
    if (n) n.textContent = revisao[k] && st[k] ? String(st[k]) : '';
  }
}

// ---------- backup ----------
let pastaBackupPadrao = '';
/** A pasta onde o backup vai: a escolhida, ou Documentos se a pessoa não desligou. */
function pastaDoBackup() {
  const cfg = S.book.config;
  return cfg.backupPasta || (cfg.backupDesligado ? '' : pastaBackupPadrao);
}

async function scheduleBackup(atOpen = false) {
  clearInterval(backupTimer);
  if (!pastaBackupPadrao) pastaBackupPadrao = await api.backup.pastaPadrao();
  const cfg = S.book.config;
  const btn = $('#st-backup');
  btn.title = pastaDoBackup() ? `Backup em ${pastaDoBackup()}` : '';
  if (!pastaDoBackup()) {
    btn.textContent = 'Backup automático desligado — ligar';
    btn.classList.add('warn');
    return;
  }
  btn.classList.remove('warn');
  btn.textContent = lastBackup ? `Backup: ${lastBackup}` : 'Backup ligado';
  const run = async (motivo) => {
    try {
      await saveAll();
      const dest = await api.backup.run(motivo);
      if (dest) { lastBackup = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }); btn.textContent = `Backup: ${lastBackup}`; }
    } catch (e) {
      console.error(e);
      btn.textContent = 'Falha no backup!';
      btn.classList.add('warn');
    }
  };
  if (atOpen) run('ao abrir');
  backupTimer = setInterval(() => run('automático'), Math.max(5, Number(cfg.backupIntervalo) || 30) * 60000);
  btn._run = run;
}

// ---------- configurações ----------
const FONTES = ['Georgia', 'Cambria', 'Palatino Linotype', 'Book Antiqua', 'Garamond', 'Times New Roman', 'Constantia', 'Sitka Text', 'Segoe UI', 'Calibri', 'Consolas', 'Courier New'];

function openSettings(secao) {
  const c = S.book.config;
  const changed = () => { markBook(); refreshAllEditors(); };
  const num = (label, key, min, max, step = 1, suf = '') => h('label.field', h('span.lbl', label),
    h('div.range-row',
      h('input', { type: 'range', min, max, step, value: c[key], oninput: (e) => { c[key] = Number(e.target.value); e.target.nextSibling.textContent = c[key] + suf; changed(); } }),
      h('span.range-v', c[key] + suf)));
  const check = (label, key) => h('label.check', h('input', { type: 'checkbox', checked: !!c[key], onchange: (e) => { c[key] = e.target.checked; changed(); } }), label);

  const textoPasta = () => (c.backupPasta || (c.backupDesligado ? 'Desligado' : `${pastaBackupPadrao} (padrão)`));
  const backupDir = h('span.path', textoPasta());
  const botaoLigaDesliga = h('button.btn.small.ghost');
  const atualizarBotao = () => {
    const ligado = !!(c.backupPasta || !c.backupDesligado);
    botaoLigaDesliga.textContent = ligado ? 'Desligar' : 'Ligar de novo';
    botaoLigaDesliga.onclick = async () => {
      if (ligado) { c.backupPasta = ''; c.backupDesligado = true; } else { c.backupDesligado = false; }
      backupDir.textContent = textoPasta();
      atualizarBotao();
      markBook();
      await flush(); // o backup lê a configuração do disco: grava a escolha na hora
      scheduleBackup(!ligado);
      toast(ligado ? 'Backup automático desligado.' : 'Backup automático ligado.');
    };
  };
  atualizarBotao();
  modal({
    titulo: 'Configurações',
    largura: 720,
    corpo: (body) => {
      body.append(
        h('div.settings',
          h('section',
            h('h3', 'Livro'),
            h('div.grid2',
              h('label.field', h('span.lbl', 'Título'), h('input.input', { value: S.book.titulo, oninput: (e) => { S.book.titulo = e.target.value; $('#book-title').textContent = e.target.value; api.win.title(`${e.target.value} — Escrivaninha`); markBook(); } })),
              h('label.field', h('span.lbl', 'Autor(a)'), h('input.input', { value: S.book.autor || '', oninput: (e) => { S.book.autor = e.target.value; markBook(); } })),
            ),
            h('p.muted.small', 'Pasta do livro: ', h('button.link', { onclick: () => api.shell.openFolder() }, S.dir)),
          ),
          h('section',
            h('h3', 'Página de escrita'),
            h('label.field', h('span.lbl', 'Fonte'), h('select.input', { onchange: (e) => { c.fonte = e.target.value; changed(); } }, FONTES.map((f) => h('option', { value: f, selected: c.fonte === f, style: { fontFamily: f } }, f)))),
            h('div.grid2',
              num('Tamanho da letra', 'tamanho', 13, 28, 1, ' px'),
              num('Espaço entre linhas', 'entrelinha', 1.2, 2.4, 0.1),
              num('Largura da página', 'largura', 480, 1000, 20, ' px'),
            ),
            h('div.checks', check('Recuo na primeira linha dos parágrafos', 'recuo'), check('Texto justificado', 'justificar'),
              h('label.check', { title: 'Mantém a linha que você está escrevendo no meio da tela' }, h('input', { type: 'checkbox', checked: !!revisao.maquina, onchange: (e) => { revisao.maquina = e.target.checked; api.prefs.set({ maquina: revisao.maquina }); } }), 'Máquina de escrever (linha atual sempre no meio da tela)')),
          ),
          h('section',
            h('h3', 'Revisão'),
            h('div.grid2',
              num('Frase longa a partir de', 'frasesLongas', 15, 80, 1, ' palavras'),
              num('Repetição: distância até', 'repeticaoJanela', 10, 150, 5, ' palavras'),
            ),
          ),
          h('section', { id: 'sec-seguranca' },
            h('h3', 'Segurança do texto'),
            h('p.muted.small', 'Tudo é salvo sozinho enquanto você escreve (pelo menos a cada 5 segundos). O programa também guarda versões antigas de cada texto e copia o livro inteiro para uma pasta de backup ao abrir, de tempos em tempos e ao fechar. Sem escolher nada, a pasta é Documentos; se puder, escolha uma pasta do OneDrive ou do Google Drive, para o backup ficar também na nuvem.'),
            h('label.field', h('span.lbl', 'Pasta de backup automático'),
              h('div.path-row', backupDir,
                h('button.btn.small', {
                  onclick: async () => {
                    const d = await api.project.pickFolder('Pasta para os backups (ex.: dentro do Google Drive)');
                    if (!d) return;
                    c.backupPasta = d;
                    c.backupDesligado = false;
                    backupDir.textContent = textoPasta();
                    atualizarBotao();
                    markBook();
                    await flush();
                    scheduleBackup(true);
                    toast('Backup automático ligado.');
                  },
                }, 'Escolher outra…'),
                botaoLigaDesliga,
              )),
            h('div.grid2',
              num('Fazer backup a cada', 'backupIntervalo', 5, 120, 5, ' min'),
              num('Manter os últimos', 'backupManter', 3, 100, 1, ' backups'),
              num('Guardar versão dos textos a cada', 'versaoMinutos', 5, 60, 5, ' min'),
            ),
            h('div.row-start',
              h('button.btn.small', {
                onclick: async () => {
                  if (!pastaDoBackup()) { toast('O backup está desligado. Ligue antes de fazer um backup.'); return; }
                  await saveAll();
                  const d = await api.backup.run('manual');
                  if (d) toast('Backup feito.', { acao: 'Mostrar', onAcao: () => api.shell.showFolder(d) });
                },
              }, icon('save', 14), 'Fazer backup agora'),
            ),
          ),
          secaoPrograma(),
          h('section',
            h('h3', 'Atalhos'),
            h('div.shortcuts', [
              ['Ctrl+N', 'Nova cena'], ['Ctrl+Shift+N', 'Novo capítulo'], ['Ctrl+P', 'Ir para texto ou ficha'], ['Ctrl+F / Ctrl+H', 'Procurar / substituir'],
              ['Ctrl+1, 2, 3 / Ctrl+0', 'Títulos / texto normal'], ['Ctrl+Shift+Enter', 'Quebra de cena'], ['Ctrl+Alt+M', 'Comentar trecho'], ['Ctrl+Alt+1…9', 'Rodar macro'],
              ['F1', 'Travessão (—)'], ['Ctrl+Shift+F', 'Modo foco'], ['Ctrl+Shift+L', 'Ouvir / pausar leitura'], ['F11', 'Tela cheia'], ['Ctrl+S', 'Salvar agora'], ['Ctrl+Shift+S', 'Salvar versão com nome'],
              ['Ctrl+\\', 'Barra lateral'], ['Alt+1…6', 'Trocar de tela'], ['F2', 'Renomear item'], ['Ctrl+clique num nome', 'Abrir ficha'],
            ].map(([k, d]) => h('div', h('kbd', k), h('span', d)))),
          ),
        ),
      );
      if (secao) setTimeout(() => body.querySelector('#sec-' + secao)?.scrollIntoView({ block: 'start' }), 50);
    },
    botoes: [{ texto: 'Pronto', primario: true, onclick: (close) => { scheduleBackup(); close(); } }],
  });
}

// ---------- ir para (Ctrl+P) ----------
function quickOpen() {
  const items = [
    ...allNodes().map((n) => ({ t: n.titulo, sub: nodePath(n.id).slice(0, -1).join(' › ') || (findNode(n.id).root === 'notas' ? 'Notas' : 'Manuscrito'), go: () => openDoc(n.id), ic: n.tipo === 'nota' ? 'pen' : 'file' })),
    ...allFichas().map((f) => ({ t: f.nome || 'Sem nome', sub: CATS[f._cat].um, go: () => { setView('fichas'); showFicha(f.id); }, ic: CATS[f._cat].icone })),
  ];
  let idx = 0;
  let shown = items;
  const m = modal({
    titulo: 'Ir para…',
    largura: 560,
    corpo: (b, close) => {
      const list = h('div.qo-list');
      const input = h('input.input', { placeholder: 'Nome do capítulo, cena, nota ou personagem', autofocus: true });
      const draw = () => {
        const q = input.value.trim().toLocaleLowerCase('pt-BR').normalize('NFD').replace(/\p{M}/gu, '');
        shown = items.filter((x) => !q || (x.t + ' ' + x.sub).toLocaleLowerCase('pt-BR').normalize('NFD').replace(/\p{M}/gu, '').includes(q)).slice(0, 60);
        idx = Math.min(idx, Math.max(0, shown.length - 1));
        list.replaceChildren(...shown.map((x, i) => h('button.qo-item', { class: 'qo-item' + (i === idx ? ' sel' : ''), onclick: () => { close(); x.go(); } }, icon(x.ic, 14), h('span', x.t), h('small', x.sub))));
      };
      input.addEventListener('input', () => { idx = 0; draw(); });
      input.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown') { e.preventDefault(); idx = Math.min(idx + 1, shown.length - 1); draw(); list.children[idx]?.scrollIntoView({ block: 'nearest' }); }
        if (e.key === 'ArrowUp') { e.preventDefault(); idx = Math.max(idx - 1, 0); draw(); list.children[idx]?.scrollIntoView({ block: 'nearest' }); }
        if (e.key === 'Enter') { e.preventDefault(); const x = shown[idx]; if (x) { close(); x.go(); } }
      });
      b.append(input, list);
      draw();
    },
  });
}

// ---------- atalhos ----------
function onKey(e) {
  if ($('#app').hidden) return;
  const ctrl = e.ctrlKey || e.metaKey;
  const k = e.key.toLowerCase();
  const inModal = !!document.querySelector('.overlay');
  if (e.key === 'F11') { e.preventDefault(); api.win.fullscreen(); return; }
  if (inModal) return;
  if (ctrl && !e.shiftKey && k === 's') { e.preventDefault(); saveAll().then(() => toast('Tudo salvo.', { tempo: 1200 })); return; }
  if (ctrl && e.shiftKey && k === 's') {
    e.preventDefault();
    const id = (activeEditor || mainEd).docId;
    if (!id) return;
    ask('Salvar versão', { label: 'Nome desta versão', valor: 'versão ' + new Date().toLocaleDateString('pt-BR') }).then(async (nome) => {
      if (nome == null) return;
      (activeEditor || mainEd).save();
      await saveVersion(id, getDoc(id), nome || 'manual');
      toast('Versão salva no histórico.');
    });
    return;
  }
  if (ctrl && !e.altKey && k === 'f' && !e.shiftKey) { e.preventDefault(); setView('escrever'); openFind(false); return; }
  if (ctrl && !e.altKey && k === 'h') { e.preventDefault(); setView('escrever'); openFind(true); return; }
  if (ctrl && e.shiftKey && k === 'f') { e.preventDefault(); toggleFocus(); return; }
  if (ctrl && e.shiftKey && k === 'l') { e.preventDefault(); setView('escrever'); alternarLeitura(); return; }
  if (ctrl && !e.altKey && k === 'n') { e.preventDefault(); setView('escrever'); newItem(e.shiftKey ? 'capitulo' : 'cena'); return; }
  if (ctrl && !e.altKey && k === 'p') { e.preventDefault(); quickOpen(); return; }
  if (ctrl && e.key === '\\') { e.preventDefault(); document.body.classList.toggle('no-sidebar'); return; }
  if (ctrl && e.altKey && /^[1-9]$/.test(e.key)) {
    e.preventDefault();
    setView('escrever');
    if (!runMacroByShortcut(Number(e.key))) toast(`Nenhuma macro no atalho Ctrl+Alt+${e.key}.`);
    return;
  }
  if (e.altKey && !ctrl && /^[1-6]$/.test(e.key)) { e.preventDefault(); setView(['escrever', 'quadro', 'mapa', 'fichas', 'tempo', 'metas'][Number(e.key) - 1]); return; }
  if (e.key === 'F2') { const id = getSelectedId(); if (id) { e.preventDefault(); startRename(id); } return; }
  if (e.key === 'Escape') {
    if (document.body.classList.contains('focus')) { toggleFocus(false); return; }
    if (!$('#find-panel').hidden) { closeFind(); return; }
  }
}

// ---------- teste automático ----------
window.addEventListener('smoke', async () => {
  if (window.__BENCH__) { const { runBench } = await import('./bench.js'); runBench({ startApp, mainEd: () => mainEd, setView }); return; }
  if (window.__ATU__) { const { testeAtualizacao } = await import('./smoke.js'); testeAtualizacao(); return; }
  const { runSmoke } = await import('./smoke.js');
  runSmoke({ startApp, mainEd: () => mainEd, sideEd: () => sideEd, setView, openSide, toggleFocus, openSettings, quickOpen });
});

window.addEventListener('error', (e) => console.error('ERRO:', e.message, e.filename, e.lineno));
window.addEventListener('unhandledrejection', (e) => console.error('ERRO (promessa):', e.reason?.stack || e.reason));

boot();

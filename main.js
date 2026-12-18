// Escrivaninha — processo principal (janela, arquivos, backup e exportação)
const { app, BrowserWindow, ipcMain, dialog, Menu, shell, session } = require('electron');
const path = require('path');
const fs = require('fs');
const fsp = fs.promises;
const { buildDocx } = require('./lib/export-docx');
const { buildEpub } = require('./lib/export-epub');
const voz = require('./lib/voz');

const SMOKE = process.env.ESCRIVANINHA_SMOKE; // usado só em testes automáticos

let win = null;
let projectRoot = null;
let quitting = false;

// ---------- preferências do programa ----------
const prefsFile = () => path.join(app.getPath('userData'), 'preferencias.json');
function readPrefs() {
  try { return JSON.parse(fs.readFileSync(prefsFile(), 'utf8')); } catch { return { recentes: [], tema: 'claro' }; }
}
function writePrefs(p) {
  fs.mkdirSync(path.dirname(prefsFile()), { recursive: true });
  fs.writeFileSync(prefsFile(), JSON.stringify(p, null, 2));
}

// ---------- segurança de caminhos ----------
function resolveInProject(rel) {
  if (!projectRoot) throw new Error('Nenhum livro aberto');
  const full = path.resolve(projectRoot, rel);
  if (full !== projectRoot && !full.startsWith(projectRoot + path.sep)) throw new Error('Caminho fora do livro: ' + rel);
  return full;
}

async function atomicWrite(full, data) {
  await fsp.mkdir(path.dirname(full), { recursive: true });
  const tmp = full + '.tmp-' + process.pid;
  await fsp.writeFile(tmp, data);
  // OneDrive/Dropbox às vezes seguram o arquivo por um instante: tenta de novo.
  for (let i = 0; i < 5; i++) {
    try { await fsp.rename(tmp, full); return; } catch (err) {
      if (i === 4) { await fsp.writeFile(full, data); await fsp.rm(tmp, { force: true }); return; }
      await new Promise((r) => setTimeout(r, 150 * (i + 1)));
    }
  }
}

// ---------- janela ----------
function createWindow() {
  win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    show: true,
    backgroundColor: '#f7f5f0',
    title: 'Escrivaninha',
    icon: path.join(__dirname, 'build', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
      backgroundThrottling: !SMOKE,
    },
  });
  win.loadFile(path.join(__dirname, 'src', 'index.html'));

  win.webContents.session.setSpellCheckerLanguages(['pt-BR']);

  // Impede navegação acidental para fora do app (ex.: arrastar um arquivo).
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  // Menu de contexto com corretor ortográfico.
  win.webContents.on('context-menu', (_e, p) => {
    if (!p.isEditable && !p.selectionText) return;
    const items = [];
    if (p.misspelledWord) {
      for (const s of p.dictionarySuggestions.slice(0, 6)) {
        items.push({ label: s, click: () => win.webContents.replaceMisspelling(s) });
      }
      if (!p.dictionarySuggestions.length) items.push({ label: 'Sem sugestões', enabled: false });
      items.push({
        label: 'Adicionar ao dicionário',
        click: () => win.webContents.session.addWordToSpellCheckerDictionary(p.misspelledWord),
      });
      items.push({ type: 'separator' });
    }
    items.push({ label: 'Recortar', role: 'cut', enabled: p.editFlags.canCut });
    items.push({ label: 'Copiar', role: 'copy', enabled: p.editFlags.canCopy });
    items.push({ label: 'Colar', role: 'paste', enabled: p.editFlags.canPaste });
    items.push({ label: 'Selecionar tudo', role: 'selectAll' });
    const sel = (p.selectionText || '').trim();
    if (p.isEditable && sel && sel.length <= 40 && !sel.includes('\n')) {
      const send = (cat) => () => win.webContents.send('ctx:ficha', sel, cat);
      items.push({ type: 'separator' });
      items.push({
        label: `Criar ficha para “${sel}”`,
        submenu: [
          { label: 'Personagem', click: send('personagens') },
          { label: 'Lugar', click: send('lugares') },
          { label: 'Objeto', click: send('objetos') },
          { label: 'Termo do glossário', click: send('termos') },
        ],
      });
    }
    Menu.buildFromTemplate(items).popup({ window: win });
  });

  // Ao fechar: pede ao editor para salvar tudo e faz o backup antes de sair.
  win.on('close', async (e) => {
    if (quitting) return;
    e.preventDefault();
    const done = new Promise((resolve) => {
      ipcMain.once('app:flushed', resolve);
      setTimeout(resolve, 4000);
    });
    win.webContents.send('app:flush');
    await done;
    try { await runBackup('ao fechar'); } catch (err) { console.error('backup ao fechar falhou', err); }
    quitting = true;
    win.close();
  });

  if (SMOKE) {
    win.webContents.on('console-message', (_e, level, message, line, source) => {
      console.log(`[renderer:${level}] ${message} (${path.basename(source || '')}:${line})`);
    });
  }
}

const menuTemplate = [
  {
    label: 'Editar',
    submenu: [
      { role: 'undo', label: 'Desfazer' }, { role: 'redo', label: 'Refazer' }, { type: 'separator' },
      { role: 'cut', label: 'Recortar' }, { role: 'copy', label: 'Copiar' }, { role: 'paste', label: 'Colar' },
      { role: 'selectAll', label: 'Selecionar tudo' },
    ],
  },
  {
    label: 'Exibir',
    submenu: [
      { role: 'togglefullscreen', label: 'Tela cheia' },
      { role: 'zoomIn', label: 'Aumentar zoom' }, { role: 'zoomOut', label: 'Diminuir zoom' }, { role: 'resetZoom', label: 'Zoom normal' },
      { type: 'separator' }, { role: 'toggleDevTools', label: 'Ferramentas do desenvolvedor' },
    ],
  },
];

if (SMOKE) app.setPath('userData', path.join(SMOKE, 'userdata'));

app.whenReady().then(() => {
  Menu.setApplicationMenu(Menu.buildFromTemplate(menuTemplate));
  createWindow();
  if (SMOKE) runSmoke();
  initAtualizacao();
});
app.on('window-all-closed', () => app.quit());
app.on('will-quit', () => voz.encerrar());

// ---------- IPC: voz natural (Piper) ----------
ipcMain.handle('voz:status', () => voz.status());
ipcMain.handle('voz:baixar', (e, id) => voz.baixar(id, (p) => { if (!e.sender.isDestroyed()) e.sender.send('voz:progresso', { id, ...p }); }));
ipcMain.handle('voz:falar', (_e, id, texto) => voz.falar(id, texto));
ipcMain.handle('voz:apagar', (_e, id) => voz.apagar(id));

// ---------- IPC: preferências ----------
ipcMain.handle('prefs:get', () => readPrefs());
ipcMain.handle('prefs:set', (_e, p) => { writePrefs({ ...readPrefs(), ...p }); return true; });

// ---------- IPC: projeto ----------
ipcMain.handle('project:pickFolder', async (_e, title) => {
  const r = await dialog.showOpenDialog(win, {
    title: title || 'Escolher pasta',
    properties: ['openDirectory', 'createDirectory'],
  });
  return r.canceled ? null : r.filePaths[0];
});

ipcMain.handle('project:open', async (_e, dir) => {
  const full = path.resolve(dir);
  if (!fs.existsSync(path.join(full, 'livro.json'))) return { ok: false, erro: 'Essa pasta não tem um livro (livro.json).' };
  projectRoot = full;
  return { ok: true, dir: full };
});

ipcMain.handle('project:create', async (_e, parentDir, folderName) => {
  const safe = folderName.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '').trim() || 'Meu livro';
  let full = path.join(parentDir, safe);
  let n = 2;
  while (fs.existsSync(full)) full = path.join(parentDir, `${safe} (${n++})`);
  await fsp.mkdir(path.join(full, 'textos'), { recursive: true });
  projectRoot = full;
  return { ok: true, dir: full };
});

ipcMain.handle('fs:read', async (_e, rel) => {
  try { return await fsp.readFile(resolveInProject(rel), 'utf8'); } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
});
ipcMain.handle('fs:write', async (_e, rel, content) => { await atomicWrite(resolveInProject(rel), content); return true; });
ipcMain.handle('fs:list', async (_e, rel) => {
  try { return await fsp.readdir(resolveInProject(rel)); } catch { return []; }
});
ipcMain.handle('fs:remove', async (_e, rel) => {
  await fsp.rm(resolveInProject(rel), { recursive: true, force: true });
  return true;
});
ipcMain.handle('fs:readAll', async (_e, relDir, ext) => {
  // Lê todos os arquivos de uma pasta de uma vez (abrir livro rápido).
  const dir = resolveInProject(relDir);
  const out = {};
  let names = [];
  try { names = await fsp.readdir(dir); } catch { return out; }
  await Promise.all(names.filter((n) => n.endsWith(ext)).map(async (n) => {
    out[n.slice(0, -ext.length)] = await fsp.readFile(path.join(dir, n), 'utf8');
  }));
  return out;
});

ipcMain.handle('img:pick', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Escolher imagem',
    properties: ['openFile'],
    filters: [{ name: 'Imagens', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp'] }],
  });
  if (r.canceled) return null;
  const src = r.filePaths[0];
  const name = Date.now().toString(36) + path.extname(src).toLowerCase();
  const dest = resolveInProject(path.join('imagens', name));
  await fsp.mkdir(path.dirname(dest), { recursive: true });
  await fsp.copyFile(src, dest);
  return 'imagens/' + name;
});
ipcMain.handle('img:read', async (_e, rel) => {
  try {
    const buf = await fsp.readFile(resolveInProject(rel));
    const ext = path.extname(rel).slice(1).replace('jpg', 'jpeg');
    return `data:image/${ext};base64,${buf.toString('base64')}`;
  } catch { return null; }
});

// ---------- prévia do livro impresso ----------
ipcMain.handle('preview:open', async (_e, payload) => {
  const pdf = await renderPdf(payload);
  const paginas = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
  const f = path.join(app.getPath('temp'), `escrivaninha-previa-${Date.now()}.pdf`);
  await fsp.writeFile(f, pdf);
  const pw = new BrowserWindow({
    width: 860, height: 1000, title: `Prévia — ${payload.titulo}`, autoHideMenuBar: true,
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: { plugins: true, sandbox: true },
  });
  pw.on('page-title-updated', (e) => e.preventDefault());
  pw.on('closed', () => { fsp.rm(f, { force: true }).catch(() => {}); });
  await pw.loadFile(f);
  if (payload.fecharEm) setTimeout(() => { if (!pw.isDestroyed()) pw.close(); }, payload.fecharEm);
  return { paginas };
});

// ---------- importar do Word / texto ----------
const STYLE_MAP = [
  "p[style-name='Title'] => p.titulo-doc:fresh",
  "p[style-name='Título'] => p.titulo-doc:fresh",
  "p[style-name='Subtitle'] => p.subtitulo-doc:fresh",
  "p[style-name='Subtítulo'] => p.subtitulo-doc:fresh",
  "p[style-name='Título 1'] => h1:fresh",
  "p[style-name='Título 2'] => h2:fresh",
  "p[style-name='Título 3'] => h3:fresh",
  "p[style-name='Quote'] => blockquote > p:fresh",
  "p[style-name='Citação'] => blockquote > p:fresh",
  "br[type='page'] => hr.pagina",
];

function textToHtml(txt, md) {
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const inline = (s) => (md ? esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*(?!\s)(.+?)\*/g, '$1<i>$2</i>').replace(/_(?!\s)(.+?)_/g, '<i>$1</i>') : esc(s));
  return txt.replace(/\r/g, '').split('\n').map((line) => {
    const t = line.trim();
    if (!t) return '';
    if (t === '\f') return '<hr class="pagina">';
    if (md) {
      const m = t.match(/^(#{1,3})\s+(.*)$/);
      if (m) return `<h${m[1].length}>${inline(m[2])}</h${m[1].length}>`;
      if (/^>\s?/.test(t)) return `<blockquote><p>${inline(t.replace(/^>\s?/, ''))}</p></blockquote>`;
    }
    return `<p>${inline(t)}</p>`;
  }).join('');
}

ipcMain.handle('import:pick', async (_e, file) => {
  if (!file) {
    const r = await dialog.showOpenDialog(win, {
      title: 'Importar texto',
      properties: ['openFile'],
      filters: [{ name: 'Word, texto ou Markdown', extensions: ['docx', 'txt', 'md'] }],
    });
    if (r.canceled) return null;
    file = r.filePaths[0];
  }
  const ext = path.extname(file).toLowerCase();
  const nome = path.basename(file, ext);
  if (ext === '.docx') {
    const mammoth = require('mammoth');
    const res = await mammoth.convertToHtml({ path: file }, {
      styleMap: STYLE_MAP,
      includeDefaultStyleMap: true,
      convertImage: mammoth.images.imgElement(() => Promise.resolve({ src: '' })), // imagens não entram
    });
    // O mammoth não traz o alinhamento; lemos do próprio .docx quais parágrafos são centralizados ou à direita.
    const alinhados = { center: [], right: [] };
    try {
      const JSZip = require('jszip');
      const zip = await JSZip.loadAsync(await fsp.readFile(file));
      const xml = await zip.file('word/document.xml').async('string');
      for (const p of xml.split(/<w:p[ >]/).slice(1)) {
        const jc = (p.match(/<w:jc w:val="([^"]+)"/) || [])[1];
        if (!jc || !/^(center|centre|right|end)$/.test(jc)) continue;
        const text = [...p.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join('')
          .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
        if (text) alinhados[/^(right|end)$/.test(jc) ? 'right' : 'center'].push(text);
      }
    } catch (err) { console.warn('alinhamento não lido', err); }
    return { nome, html: res.value, alinhados, avisos: res.messages.filter((m) => m.type === 'warning').length };
  }
  const txt = await fsp.readFile(file, 'utf8');
  return { nome, html: textToHtml(txt, ext === '.md'), avisos: 0 };
});

ipcMain.handle('shell:showFolder', (_e, p) => { shell.showItemInFolder(p || projectRoot); });
ipcMain.handle('shell:openFolder', (_e, p) => shell.openPath(p || projectRoot));
ipcMain.handle('win:fullscreen', (_e, v) => { win.setFullScreen(typeof v === 'boolean' ? v : !win.isFullScreen()); return win.isFullScreen(); });
ipcMain.handle('win:estado', () => ({ telaCheia: win.isFullScreen() }));
ipcMain.handle('win:minimizar', () => { win.minimize(); });
ipcMain.handle('win:fechar', () => { win.close(); });

// ---------- fundo do modo foco (imagem do próprio usuário) ----------
ipcMain.handle('fundo:escolher', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Escolher imagem de fundo', properties: ['openFile'], filters: [{ name: 'Imagens', extensions: ['jpg', 'jpeg', 'png', 'webp'] }] });
  if (r.canceled) return null;
  const src = r.filePaths[0];
  const dir = path.join(app.getPath('userData'), 'fundos');
  await fsp.mkdir(dir, { recursive: true });
  const dest = path.join(dir, 'meu-fundo' + path.extname(src).toLowerCase());
  for (const f of await fsp.readdir(dir)) if (f.startsWith('meu-fundo')) await fsp.rm(path.join(dir, f), { force: true });
  await fsp.copyFile(src, dest);
  return dest;
});
ipcMain.handle('fundo:ler', async (_e, arquivo) => {
  try {
    const dir = path.join(app.getPath('userData'), 'fundos');
    const full = path.resolve(arquivo);
    if (!full.startsWith(dir)) return null;
    const ext = path.extname(full).slice(1).replace('jpg', 'jpeg');
    return `data:image/${ext};base64,${(await fsp.readFile(full)).toString('base64')}`;
  } catch { return null; }
});
ipcMain.handle('win:title', (_e, t) => { win.setTitle(t); });

// ---------- backup automático ----------
function stamp(d = new Date()) {
  const z = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}_${z(d.getHours())}h${z(d.getMinutes())}`;
}

// Sem pasta escolhida, o backup vai para Documentos; só fica desligado se a pessoa desligar.
const pastaBackupPadrao = () => path.join(SMOKE ? path.join(SMOKE, 'Documentos') : app.getPath('documents'), 'Escrivaninha - Backups'); // no teste, nunca a pasta Documentos de verdade
function pastaBackup(cfg) { return cfg.backupPasta || (cfg.backupDesligado ? '' : pastaBackupPadrao()); }
ipcMain.handle('backup:pastaPadrao', () => pastaBackupPadrao());

async function runBackup(motivo) {
  if (!projectRoot) return null;
  let livro;
  try { livro = JSON.parse(await fsp.readFile(path.join(projectRoot, 'livro.json'), 'utf8')); } catch { return null; }
  const cfg = livro.config || {};
  const pasta = pastaBackup(cfg);
  if (!pasta) return null;
  const base = path.join(pasta, path.basename(projectRoot) + ' - backups');
  const dest = path.join(base, stamp());
  if (fs.existsSync(dest)) return dest;
  await fsp.mkdir(base, { recursive: true });
  await fsp.cp(projectRoot, dest, {
    recursive: true,
    filter: (src) => !src.includes('.tmp-'),
  });
  await fsp.writeFile(path.join(dest, 'BACKUP.txt'), `Backup feito ${new Date().toLocaleString('pt-BR')} (${motivo}).\nPara restaurar, abra esta pasta na Escrivaninha.\n`);
  // Mantém só os N mais recentes.
  const manter = Math.max(1, Number(cfg.backupManter) || 20);
  const all = (await fsp.readdir(base)).filter((n) => /^\d{4}-\d{2}-\d{2}_/.test(n)).sort();
  for (const old of all.slice(0, Math.max(0, all.length - manter))) {
    await fsp.rm(path.join(base, old), { recursive: true, force: true });
  }
  return dest;
}
ipcMain.handle('backup:run', async (_e, motivo) => runBackup(motivo || 'manual'));

// ---------- exportação ----------
const FILTERS = {
  docx: [{ name: 'Documento do Word', extensions: ['docx'] }],
  pdf: [{ name: 'PDF', extensions: ['pdf'] }],
  epub: [{ name: 'ePub', extensions: ['epub'] }],
  html: [{ name: 'Página HTML', extensions: ['html'] }],
  txt: [{ name: 'Texto simples', extensions: ['txt'] }],
  md: [{ name: 'Markdown', extensions: ['md'] }],
  json: [{ name: 'Backup completo', extensions: ['json'] }],
};

ipcMain.handle('export:save', async (_e, format, defaultName, payload) => {
  let file = payload.destino;
  if (!file) {
    const r = await dialog.showSaveDialog(win, {
      title: 'Exportar',
      defaultPath: defaultName + '.' + format,
      filters: FILTERS[format],
    });
    if (r.canceled) return null;
    file = r.filePath;
  }
  if (format === 'docx') {
    await fsp.writeFile(file, await buildDocx(payload));
  } else if (format === 'epub') {
    await fsp.writeFile(file, await buildEpub(payload));
  } else if (format === 'pdf') {
    await fsp.writeFile(file, await renderPdf(payload));
  } else {
    await fsp.writeFile(file, payload.texto, 'utf8');
  }
  return file;
});

async function renderPdf({ html, tamanho, titulo, estilo }) {
  const tmp = path.join(app.getPath('temp'), `escrivaninha-pdf-${Date.now()}.html`);
  await fsp.writeFile(tmp, html, 'utf8');
  const pw = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false } });
  const fonte = (estilo && estilo.fonte) || 'Garamond';
  const tam = (estilo && estilo.numeroPagina) || 10;
  try {
    await pw.loadFile(tmp);
    // As margens (espelhadas no formato de livro) vêm do @page do HTML.
    return await pw.webContents.printToPDF({
      pageSize: tamanho || 'A5',
      preferCSSPageSize: true,
      printBackground: true,
      displayHeaderFooter: true,
      headerTemplate: '<span></span>',
      footerTemplate: `<div style="width:100%;text-align:center;font-family:'${fonte.replace(/'/g, '')}',Garamond,Georgia,serif;font-size:${tam}pt;color:#111;margin-bottom:0.4cm"><span class="pageNumber"></span></div>`,
      generateDocumentOutline: true,
      generateTaggedPDF: true,
      title: titulo,
    });
  } finally {
    pw.destroy();
    fsp.rm(tmp, { force: true }).catch(() => {});
  }
}

// ---------- teste automático (smoke) ----------
function runSmoke() {
  const out = process.env.ESCRIVANINHA_SMOKE;
  win.setAlwaysOnTop(true); // garante que a janela continua sendo desenhada durante o teste
  ipcMain.handle('smoke:shot', async (_e, name) => {
    win.moveTop();
    win.webContents.invalidate();
    await new Promise((r) => setTimeout(r, 400));
    let img;
    try { await win.webContents.capturePage(); await new Promise((r) => setTimeout(r, 250)); img = await win.webContents.capturePage(); } catch (err) { console.log('captura falhou: ' + name + ' ' + err.message); return null; }
    const f = path.join(out, name + '.png');
    await fsp.writeFile(f, img.toPNG());
    return f;
  });
  ipcMain.handle('smoke:done', () => { quitting = true; setTimeout(() => app.quit(), 200); });
  win.webContents.once('did-finish-load', () => {
    win.webContents.executeJavaScript(`window.__SMOKE__ = ${JSON.stringify(out)}; window.__BENCH__ = ${JSON.stringify(process.env.ESCRIVANINHA_BENCH || '')}; window.__ATU__ = ${process.env.ESCRIVANINHA_UPDATE_URL ? 'true' : 'false'}; window.dispatchEvent(new Event('smoke'))`);
  });
  setTimeout(() => { console.log('SMOKE TIMEOUT'); quitting = true; app.quit(); }, 90000);
}

// ---------- atualização automática (GitHub Releases) ----------
// Procura uma versão nova ao abrir e a cada 4 horas, baixa em segundo plano
// e instala quando a pessoa escolher "Reiniciar e atualizar" (ou ao fechar o programa).
let atualizacao = { estado: 'parado' };
function avisarAtualizacao(dados) {
  atualizacao = { ...atualizacao, ...dados };
  if (win && !win.isDestroyed()) win.webContents.send('atualizacao', atualizacao);
}

function initAtualizacao() {
  const urlTeste = process.env.ESCRIVANINHA_UPDATE_URL; // só para testes: servidor local no lugar do GitHub
  if (!app.isPackaged && !urlTeste) return;
  if (SMOKE && !urlTeste) return;
  const { autoUpdater } = require('electron-updater');
  autoUpdater.autoDownload = false; // o download é pedido abaixo, para tratar os erros
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.logger = null;
  if (urlTeste) { autoUpdater.forceDevUpdateConfig = true; autoUpdater.setFeedURL({ provider: 'generic', url: urlTeste }); }

  autoUpdater.on('checking-for-update', () => avisarAtualizacao({ estado: 'procurando' }));
  autoUpdater.on('update-not-available', () => avisarAtualizacao({ estado: 'em-dia', verificado: Date.now() }));
  autoUpdater.on('update-available', (info) => {
    avisarAtualizacao({ estado: 'baixando', versao: info.version, pct: 0 });
    autoUpdater.downloadUpdate().catch(() => {}); // o erro chega pelo evento 'error'
  });
  autoUpdater.on('download-progress', (p) => avisarAtualizacao({ estado: 'baixando', pct: Math.round(p.percent) }));
  autoUpdater.on('update-downloaded', (info) => avisarAtualizacao({ estado: 'pronta', versao: info.version }));
  autoUpdater.on('error', (err) => {
    // repositório privado, sem internet etc.: não atrapalha o uso do programa
    const msg = String(err?.message || err);
    const motivo = atualizacao.estado === 'procurando' && /404|not found|private|authentication|401|403/i.test(msg) ? 'privado'
      : /ENOTFOUND|ECONN|ETIMEDOUT|network|internet|EAI_AGAIN/i.test(msg) ? 'sem-internet' : 'erro';
    avisarAtualizacao({ estado: 'erro', motivo, detalhe: msg.slice(0, 300) });
  });

  const verificar = () => autoUpdater.checkForUpdates().catch(() => {});
  setTimeout(verificar, 10000);
  setInterval(verificar, 4 * 60 * 60 * 1000);

  acoesAtualizacao.verificar = verificar;
  // instala em silêncio e abre o programa de novo (o livro já foi salvo pela interface)
  acoesAtualizacao.instalar = () => setImmediate(() => autoUpdater.quitAndInstall(true, true));
}
const acoesAtualizacao = { verificar: null, instalar: null };
ipcMain.handle('atualizacao:verificar', () => {
  if (!acoesAtualizacao.verificar) return { estado: 'desativado' };
  acoesAtualizacao.verificar();
  return atualizacao;
});
ipcMain.handle('atualizacao:instalar', () => {
  if (atualizacao.estado !== 'pronta' || !acoesAtualizacao.instalar) return false;
  acoesAtualizacao.instalar();
  return true;
});
ipcMain.handle('app:versao', () => app.getVersion());
ipcMain.handle('atualizacao:estado', () => atualizacao);

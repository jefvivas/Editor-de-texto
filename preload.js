// Ponte segura entre a interface e o sistema de arquivos.
const { contextBridge, ipcRenderer } = require('electron');

const inv = (ch) => (...args) => ipcRenderer.invoke(ch, ...args);

contextBridge.exposeInMainWorld('api', {
  prefs: { get: inv('prefs:get'), set: inv('prefs:set') },
  project: {
    pickFolder: inv('project:pickFolder'),
    open: inv('project:open'),
    create: inv('project:create'),
  },
  fs: {
    read: inv('fs:read'),
    write: inv('fs:write'),
    list: inv('fs:list'),
    remove: inv('fs:remove'),
    readAll: inv('fs:readAll'),
  },
  img: { pick: inv('img:pick'), read: inv('img:read') },
  shell: { showFolder: inv('shell:showFolder'), openFolder: inv('shell:openFolder') },
  win: {
    fullscreen: inv('win:fullscreen'),
    title: inv('win:title'),
    estado: inv('win:estado'),
    minimizar: inv('win:minimizar'),
    fechar: inv('win:fechar'),
  },
  fundo: { escolher: inv('fundo:escolher'), ler: inv('fundo:ler') },
  versao: inv('app:versao'),
  atualizacao: {
    estado: inv('atualizacao:estado'),
    verificar: inv('atualizacao:verificar'),
    instalar: inv('atualizacao:instalar'),
    onMudou: (cb) => ipcRenderer.on('atualizacao', (_e, a) => cb(a)),
  },
  backup: { run: inv('backup:run'), pastaPadrao: inv('backup:pastaPadrao') },
  exportar: inv('export:save'),
  importar: inv('import:pick'),
  previa: inv('preview:open'),
  voz: {
    status: inv('voz:status'),
    baixar: inv('voz:baixar'),
    falar: inv('voz:falar'),
    apagar: inv('voz:apagar'),
    onProgresso: (cb) => ipcRenderer.on('voz:progresso', (_e, p) => cb(p)),
  },
  onFlush: (cb) => ipcRenderer.on('app:flush', async () => {
    try { await cb(); } finally { ipcRenderer.send('app:flushed'); }
  }),
  onCtxFicha: (cb) => ipcRenderer.on('ctx:ficha', (_e, texto, cat) => cb(texto, cat)),
  smoke: { shot: inv('smoke:shot'), done: inv('smoke:done') },
});

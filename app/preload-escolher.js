const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('telao', {
  janelas: () => ipcRenderer.invoke('janelas'),
  restaurar: (id) => ipcRenderer.invoke('restaurar', id),
  iniciar: (cfg) => ipcRenderer.invoke('iniciar', cfg),
  parar: () => ipcRenderer.invoke('parar'),
  aoParar: (cb) => ipcRenderer.on('parou', () => cb()),
  aoStatus: (cb) => ipcRenderer.on('status', (_e, lista) => cb(lista)),
  auto: ipcRenderer.sendSync('auto'),
  aoTelaCheia: (cb) => ipcRenderer.on('tela-cheia', () => cb()),
});

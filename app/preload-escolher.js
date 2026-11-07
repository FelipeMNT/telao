const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('telao', {
  janelas: () => ipcRenderer.invoke('janelas'),
  iniciar: (cfg) => ipcRenderer.invoke('iniciar', cfg),
  parar: () => ipcRenderer.invoke('parar'),
  aoParar: (cb) => ipcRenderer.on('parou', () => cb()),
  aoStatus: (cb) => ipcRenderer.on('status', (_e, lista) => cb(lista)),
});

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('telao', {
  janelas: () => ipcRenderer.invoke('janelas'),
  restaurar: (id) => ipcRenderer.invoke('restaurar', id),
  iniciar: (cfg) => ipcRenderer.invoke('iniciar', cfg),
  parar: () => ipcRenderer.invoke('parar'),
  aoParar: (cb) => ipcRenderer.on('parou', () => cb()),
  aoStatus: (cb) => ipcRenderer.on('status', (_e, lista) => cb(lista)),
  aoJogadores: (cb) => ipcRenderer.on('jogadores', (_e, dados) => cb(dados)),
  liberar: (chave) => ipcRenderer.invoke('liberar', chave),
  tirar: (chave) => ipcRenderer.invoke('tirar', chave),
  baixarDriver: () => ipcRenderer.invoke('baixar-driver'),
  auto: ipcRenderer.sendSync('auto'),
  aoTelaCheia: (cb) => ipcRenderer.on('tela-cheia', () => cb()),
});

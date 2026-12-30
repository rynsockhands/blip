const { contextBridge, ipcRenderer, webUtils } = require('electron');
contextBridge.exposeInMainWorld('blipDesktop', {
  pathOf: f => { try { return webUtils.getPathForFile(f) || ''; } catch { return ''; } }, file: p => ipcRenderer.invoke('file', p), gpu: () => ipcRenderer.invoke('gpu'),
  pick: n => ipcRenderer.invoke('pick', n), write: (id, d, pos) => ipcRenderer.invoke('write', id, d, pos), restart: id => ipcRenderer.invoke('restart', id), finish: id => ipcRenderer.invoke('finish', id), drop: id => ipcRenderer.invoke('drop', id), reveal: f => ipcRenderer.send('reveal', f),
  check: () => ipcRenderer.invoke('update-check'), get: () => ipcRenderer.invoke('update-get'), install: () => ipcRenderer.invoke('update-install'), releases: () => ipcRenderer.send('releases'), onUpdate: fn => ipcRenderer.on('update', (_e, n) => fn(n)),
  onOpen: fn => ipcRenderer.on('open', (_e, l) => fn(l)), onFlush: fn => ipcRenderer.on('flush', () => fn()), flushed: () => ipcRenderer.send('flushed'), ready: () => ipcRenderer.send('ready'), titlebar: (a, b, c) => ipcRenderer.send('titlebar', a, b, c),
});

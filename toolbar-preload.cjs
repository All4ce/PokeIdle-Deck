const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('deck', {
  action: (action, id) => ipcRenderer.send('deck-action', action, id),
  saveFarmRule: (id, item, values) => ipcRenderer.send('deck-farm-rule', id, item, values),
  setHuntMode: (id, mode) => ipcRenderer.send('deck-hunt-mode', id, mode),
  setUnrankedHuntSwitch: (id, enabled) => ipcRenderer.send('deck-unranked-hunt-switch', id, enabled),
  layout: (revision, rectangles) => ipcRenderer.send('deck-layout', revision, rectangles),
  listen: (callback) => ipcRenderer.on('deck-state', (_event, state) => callback(state)),
});

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('deck', {
  action: (action, id) => ipcRenderer.send('deck-action', action, id),
  layout: (revision, rectangles) => ipcRenderer.send('deck-layout', revision, rectangles),
  listen: (callback) => ipcRenderer.on('deck-state', (_event, state) => callback(state)),
});

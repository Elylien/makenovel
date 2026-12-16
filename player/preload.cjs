'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('shelf', {
  pick: () => ipcRenderer.invoke('shelf:pick'),
  recent: id => ipcRenderer.invoke('shelf:recent', id),
  locate: id => ipcRenderer.invoke('shelf:locate', id),
  forget: id => ipcRenderer.invoke('shelf:forget', id),
  cancel: () => ipcRenderer.invoke('shelf:cancel'),
  help: topic => ipcRenderer.invoke('shelf:help', topic),
  theme: theme => ipcRenderer.invoke('shelf:theme', theme),
  listen: callback => ipcRenderer.on('shelf:state', (_event, state) => callback(state)),
});
window.addEventListener('dragover', event => event.preventDefault());
window.addEventListener('drop', event => {
  event.preventDefault();
  const file = event.dataTransfer.files[0];
  if (file) void ipcRenderer.invoke('shelf:drop', webUtils.getPathForFile(file));
});

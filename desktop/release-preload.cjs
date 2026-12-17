'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('studioAppearance', {
  choose: (value, initial) => ipcRenderer.invoke('makenovel-tool-theme', value, initial),
  listen: callback => ipcRenderer.on('makenovel-theme', (_event, value) => callback(value)),
});
const ready = new Promise(resolve => ipcRenderer.once('makenovel-release-ready', (_event, channel) => resolve(channel)));
async function invoke(action, value) {
  return ipcRenderer.invoke(await ready, action, value);
}
contextBridge.exposeInMainWorld('studioRelease', {
  check: kind => invoke('check', kind), open: target => invoke('open', target),
  publish: (token, includeCredits, keepDirectory) => invoke('publish', { token, includeCredits, keepDirectory }),
  verifyExtraction: () => invoke('verify-extraction'),
  play: () => invoke('play'), locate: () => invoke('locate'),
});

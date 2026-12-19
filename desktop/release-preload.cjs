'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('studioAppearance', {
  choose: (value, initial) => ipcRenderer.invoke('makenovel-tool-theme', value, initial),
  listen: callback => ipcRenderer.on('makenovel-theme', (_event, value) => callback(value)),
});
const ready = new Promise(resolve => ipcRenderer.once('makenovel-release-ready', (_event, channel, format) => resolve({ channel, format })));
async function invoke(action, value) {
  return ipcRenderer.invoke((await ready).channel, action, value);
}
contextBridge.exposeInMainWorld('studioRelease', {
  onFormat(callback) {
    ready.then(({ format }) => callback(format));
    ipcRenderer.on('makenovel-release-format', (_event, format) => callback(format));
  },
  onCreditsChanged: callback => ipcRenderer.on('makenovel-release-credits-changed', () => callback()),
  check: kind => invoke('check', kind), open: target => invoke('open', target),
  publish: (token, includeCredits, keepDirectory) => invoke('publish', { token, includeCredits, keepDirectory }),
  verifyExtraction: () => invoke('verify-extraction'),
  createCheck: () => invoke('create-check'),
  play: () => invoke('play'), locate: () => invoke('locate'),
});

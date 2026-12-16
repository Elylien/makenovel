const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('studioAppearance', {
  choose: (value, initial) => ipcRenderer.invoke('makenovel-tool-theme', value, initial),
  listen: callback => ipcRenderer.on('makenovel-theme', (_event, value) => callback(value)),
});
const ready = new Promise(resolve => ipcRenderer.once('makenovel-voice-ready', (_, channel) => resolve(channel)));
contextBridge.exposeInMainWorld('voiceDesk', { invoke: async (action, id) => ipcRenderer.invoke(await ready, action, id) });

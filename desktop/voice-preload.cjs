const { contextBridge, ipcRenderer } = require('electron');
const ready = new Promise(resolve => ipcRenderer.once('makenovel-voice-ready', (_, channel) => resolve(channel)));
contextBridge.exposeInMainWorld('voiceDesk', { invoke: async (action, id) => ipcRenderer.invoke(await ready, action, id) });

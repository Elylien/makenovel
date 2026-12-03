const { contextBridge, ipcRenderer } = require('electron');
let ready;
const channel = new Promise(resolve => { ready = resolve; });
ipcRenderer.once('makenovel-workbench-channel', (_event, name) => ready(name));
contextBridge.exposeInMainWorld('authorWorkbench', {
  invoke: async (action, value) => ipcRenderer.invoke(await channel, { action, value }),
  onAssetTarget: listener => { ipcRenderer.on('makenovel-workbench-asset', (_event, path) => listener(path)); },
  onOpenSearch: listener => { ipcRenderer.on('makenovel-workbench-search', () => listener()); },
});

const { contextBridge, ipcRenderer } = require('electron');
ipcRenderer.on('makenovel-context-help', () => {
  const tab = document.querySelector('[role="tab"][aria-selected="true"]')?.id;
  const topics = { 'tab-routes': 'routes', 'tab-references': 'assets', 'tab-search': 'search-replace', 'tab-review': 'collaboration', 'tab-edit': 'writing' };
  const topic = topics[tab] || 'workbench';
  void ipcRenderer.invoke('makenovel-workbench-help', topic).catch(error => console.warn(error.message));
});
contextBridge.exposeInMainWorld('studioAppearance', {
  choose: (value, initial) => ipcRenderer.invoke('makenovel-tool-theme', value, initial),
  listen: callback => ipcRenderer.on('makenovel-theme', (_event, value) => callback(value)),
});
let ready;
const channel = new Promise(resolve => { ready = resolve; });
ipcRenderer.once('makenovel-workbench-channel', (_event, name) => ready(name));
contextBridge.exposeInMainWorld('authorWorkbench', {
  invoke: async (action, value) => ipcRenderer.invoke(await channel, { action, value }),
  onAssetTarget: listener => { ipcRenderer.on('makenovel-workbench-asset', (_event, path) => listener(path)); },
  onSourceTarget: listener => { ipcRenderer.on('makenovel-workbench-source', (_event, target) => listener(target)); },
  onOpenSearch: listener => { ipcRenderer.on('makenovel-workbench-search', () => listener()); },
});

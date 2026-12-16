const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('studioAppearance', {
  choose: (value, initial) => ipcRenderer.invoke('makenovel-tool-theme', value, initial),
  listen: callback => ipcRenderer.on('makenovel-theme', (_event, value) => callback(value)),
});
const channel = new Promise(resolve => ipcRenderer.once('makenovel-figure-alignment-channel', (_event, key) => resolve(key)));
async function invoke(action,value) {
  const response = await ipcRenderer.invoke(await channel,action,value);
  if (response.error) throw new Error(response.error);
  return response.result;
}
contextBridge.exposeInMainWorld('figureAlignment', {
  list: () => invoke('list'), inspect: value => invoke('inspect',value), loadPlan: name => invoke('loadPlan',name),
  savePlan: value => invoke('savePlan',value), generate: value => invoke('generate',value),
});

const { contextBridge, ipcRenderer } = require('electron');
const ready = new Promise(resolve => ipcRenderer.once('makenovel-asset-credits-channel', (_event, channel) => resolve(channel)));
async function invoke(action, value) {
  const result = await ipcRenderer.invoke(await ready, action, value);
  if (result?.error) throw new Error(result.error);
  return result;
}
contextBridge.exposeInMainWorld('assetCredits', {
  list: () => invoke('list'), save: value => invoke('save', value), exportFile: value => invoke('export', value),
});

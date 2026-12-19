const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('studioAppearance', {
  choose: (value, initial) => ipcRenderer.invoke('makenovel-tool-theme', value, initial),
  listen: callback => ipcRenderer.on('makenovel-theme', (_event, value) => callback(value)),
});
const ready = new Promise(resolve => ipcRenderer.once('makenovel-asset-credits-channel', (_event, channel, target) => resolve({ channel, target })));
async function invoke(action, value) {
  const result = await ipcRenderer.invoke((await ready).channel, action, value);
  if (result?.error) throw new Error(result.error);
  return result;
}
contextBridge.exposeInMainWorld('assetCredits', {
  onOpen(callback) {
    ready.then(({ target }) => callback(target));
    ipcRenderer.on('makenovel-asset-credits-target', (_event, target) => callback(target));
  },
  list: () => invoke('list'), save: value => invoke('save', value), exportFile: value => invoke('export', value),
});

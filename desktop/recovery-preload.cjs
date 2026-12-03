const { contextBridge, ipcRenderer } = require('electron');
const ready = new Promise(resolve => ipcRenderer.once('makenovel-recovery-channel', (_event, channel) => resolve(channel)));
async function invoke(action, ...args) {
  const result = await ipcRenderer.invoke(await ready, action, ...args);
  if (result?.error) throw new Error(result.error);
  return result;
}
contextBridge.exposeInMainWorld('projectRecovery', {
  list: () => invoke('list'),
  create: label => invoke('create', label),
  preview: id => invoke('preview', id),
  restore: (id, name) => invoke('restore', id, name),
  open: name => invoke('open', name),
});

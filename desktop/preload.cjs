'use strict';
const { contextBridge, ipcRenderer } = require('electron');
// Install the bridge only on the top-level editor frame. Its same-origin
// author content is trusted and may access window.parent; this is not an
// untrusted-game sandbox. Independent player windows have no preload at all.
if (process.isMainFrame) {
  contextBridge.exposeInMainWorld('electronFuncs', {
    dialog: { selectDirectory: defaultPath => ipcRenderer.invoke('makenovel-select-directory', defaultPath) },
  });
  const argument = name => process.argv.find(value => value.startsWith(name + '='))?.slice(name.length + 1) || '';
  let gameName = '';
  try { gameName = decodeURIComponent(argument('--makenovel-project')); } catch {}
  const previewSessionId = argument('--makenovel-preview-session');
  contextBridge.exposeInMainWorld('makenovelDesktop', {
    version: '0.0.30', kind: gameName ? 'editor' : 'library', gameName,
    previewSessionId,
    openProject: name => ipcRenderer.invoke('makenovel-open-project', name),
    openAssetManager: path => ipcRenderer.invoke('makenovel-open-asset-manager', path),
    onAssetChanged: listener => {
      const changed = (_event, change) => listener(change);
      ipcRenderer.on('makenovel-asset-changed', changed);
      return () => ipcRenderer.removeListener('makenovel-asset-changed', changed);
    },
    openLibrary: () => ipcRenderer.invoke('makenovel-open-library'),
    getWindowContext: () => ipcRenderer.invoke('makenovel-window-context'),
  });
}

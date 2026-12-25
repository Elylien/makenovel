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
  // The library may still be loading its project list when the menu asks to
  // show the tutorial. Only its own subscriber can consume that request.
  let pendingWelcome = false;
  ipcRenderer.on('makenovel-context-help', () => {
    const topic = document.querySelector('[data-template-change]') ? 'templates'
      : document.querySelector('[data-makenovel-director-panel]') ? 'stage'
      : document.querySelector('[data-scene-versions]') ? 'recovery'
      : document.querySelector('[data-dialogue-editor]') ? 'dialogue'
      : document.querySelector('[data-makenovel-branch-wizard]') ? 'branches'
      : document.querySelector('[data-makenovel-ai-branch-editor]') ? 'ai'
      : document.querySelector('[data-flowchart-editor]') ? 'flowchart'
      : document.activeElement?.closest('[data-source-start-line]')?.querySelector('[aria-label="替换鉴赏文件"]') ? 'gallery'
      : document.querySelector('#game-editor-panel iframe[title="JSON 源码"]') ? 'json-files'
      // The main process resolves the current library route. The old tab or
      // preview may still be visible during a switch.
      : !gameName ? 'library'
      : 'writing';
    void ipcRenderer.invoke('makenovel-studio', 'help', topic).catch(error => console.warn(error.message));
  });
  if (!gameName) ipcRenderer.on('makenovel-experience', (_event, action) => {
    if (action === 'reopen') pendingWelcome = true;
    if (action === 'visit' || action === 'catalog') pendingWelcome = false;
  });
  contextBridge.exposeInMainWorld('makenovelDesktop', {
    version: '0.0.35', kind: gameName ? 'editor' : 'library', gameName,
    studio: (action, value) => ipcRenderer.invoke('makenovel-studio', action, value),
    onExperience: (listener, replayWelcome = false) => {
      let active = true;
      const changed = (_event, action) => {
        if (replayWelcome && action === 'reopen') pendingWelcome = false;
        listener(action);
      };
      ipcRenderer.on('makenovel-experience', changed);
      if (replayWelcome && pendingWelcome) queueMicrotask(() => {
        if (active && pendingWelcome) changed(null, 'reopen');
      });
      return () => { active = false; ipcRenderer.removeListener('makenovel-experience', changed); };
    },
    previewSessionId,
    openProject: name => ipcRenderer.invoke('makenovel-open-project', name),
    openAssetManager: (path, mode) => ipcRenderer.invoke('makenovel-open-asset-manager', path, mode),
    onAssetWriteCheck: listener => {
      const check = (_event, token) => {
        let clean = false;
        try { clean = listener() === true; } catch { /* An unavailable editor cannot consent to a write. */ }
        ipcRenderer.send('makenovel-asset-write-state', token, clean);
      };
      ipcRenderer.on('makenovel-asset-write-check', check);
      return () => ipcRenderer.removeListener('makenovel-asset-write-check', check);
    },
    onAssetChanged: listener => {
      const changed = (_event, change) => listener(change);
      ipcRenderer.on('makenovel-asset-changed', changed);
      return () => ipcRenderer.removeListener('makenovel-asset-changed', changed);
    },
    openLibrary: () => ipcRenderer.invoke('makenovel-open-library'),
    getWindowContext: () => ipcRenderer.invoke('makenovel-window-context'),
  });
}

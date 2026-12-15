// MakeNovel's main-process entry adapter. The reviewed upstream main.js stays intact.
// Keep app.name and userData unchanged so existing player data remains in place.
const { app, BrowserWindow, dialog } = require('electron');
const path = require('node:path');
const { realpathSync } = require('node:fs');

function ownPackagePath() {
  const location = path.resolve(app.getAppPath());
  try { return realpathSync.native(location); } catch { return location; }
}

// Each launch resolves only its own package so junction aliases compare equally.
const packagePath = ownPackagePath();
const samePath = (left, right) => typeof right === 'string' &&
  (process.platform === 'win32' ? left.toLowerCase() === path.resolve(right).toLowerCase() : left === path.resolve(right));

if (!app.requestSingleInstanceLock({ makenovelPlayerGuard: 1, packagePath })) {
  // In particular, do not initialize Steam, logging, windows or player storage.
  app.quit();
} else {
  let pendingActivation = false;
  let pendingConflict = false;
  let showingConflict = false;
  let savingBeforeQuit = false;
  let readyToQuit = false;

  function finishPlayerProgress(event) {
    if (readyToQuit) return;
    const windows = BrowserWindow.getAllWindows().filter(window => !window.isDestroyed());
    if (windows.length === 0) return;
    event.preventDefault();
    if (savingBeforeQuit) return;
    savingBeforeQuit = true;

    let deadline;
    const timeout = new Promise(resolve => { deadline = setTimeout(resolve, 5000); });
    const saved = Promise.allSettled(windows.map(async window => {
      await window.webContents.executeJavaScript('window.__makenovelFlushPlayerProgress?.()');
    }));
    void Promise.race([saved, timeout]).then(() => {
      clearTimeout(deadline);
      readyToQuit = true;
      app.quit();
    });
  }

  function activate() {
    if (!pendingActivation) return;
    const window = BrowserWindow.getAllWindows().find(candidate => !candidate.isDestroyed());
    if (!window) return; // A second launch may arrive before upstream creates its window.
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
    pendingActivation = false;
    const conflict = pendingConflict;
    pendingConflict = false;
    if (conflict && !showingConflict) {
      showingConflict = true;
      void dialog.showMessageBox(window, {
        type: 'info', title: '游戏已在运行', buttons: ['知道了'], noLink: true,
        message: '另一个游戏正在使用此玩家数据目录。',
        detail: '为保护存档，请先正常退出当前游戏，再启动刚才选择的游戏。现有存档仍保留在原位置。',
      }).catch(() => {}).finally(() => { showingConflict = false; });
    }
  }

  app.on('second-instance', (_event, _argv, _workingDirectory, data) => {
    pendingActivation = true;
    // Additional data is used only for this notice, never to load a path or URL.
    pendingConflict ||= !data || data.makenovelPlayerGuard !== 1 || !samePath(packagePath, data.packagePath);
    activate();
  });
  app.on('before-quit', finishPlayerProgress);
  app.on('browser-window-created', (_event, window) => {
    window.on('close', finishPlayerProgress);
    window.once('ready-to-show', activate);
    window.webContents.once('did-finish-load', activate);
  });
  void app.whenReady().then(activate);
  require('./main.js');
}

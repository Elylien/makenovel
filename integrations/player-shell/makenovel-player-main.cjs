// MakeNovel's main-process entry adapter. The reviewed upstream main.js stays intact.
// Keep app.name and userData unchanged so existing player data remains in place.
const { app, BrowserWindow, dialog, Menu } = require('electron');
const path = require('node:path');
const { readFileSync, realpathSync, statSync } = require('node:fs');
const { pathToFileURL } = require('node:url');
const { confirmProgressClose } = require('./close-progress.cjs');
const { createHandbook } = require('./help-window.cjs');

function ownPackagePath() {
  const location = path.resolve(app.getAppPath());
  try { return realpathSync.native(location); } catch { return location; }
}

// The locked template opts every game into Steam's in-process GPU workaround.
// On Windows it can leave WebGAL.exe running after the last window closes.
// Preserve Steam launches, explicit overrides and unknown configurations.
function useSeparateGpu() {
  if (process.platform !== 'win32' || !app.isPackaged || app.commandLine.hasSwitch('in-process-gpu') ||
      process.env.SteamAppId || process.env.SteamGameId || process.env.SteamOverlayGameId) return false;
  try {
    const config = path.join(app.getAppPath(), 'public', 'game', 'config.txt');
    const info = statSync(config);
    if (!info.isFile() || info.size > 1024 * 1024) return false;
    return !/^[ \t\uFEFF]*Steam_AppID[ \t]*:[ \t]*[^\s;|]/m.test(readFileSync(config, 'utf8'));
  } catch { return false; }
}

// The locked main.js calls loadFile('./public/index.html') after construction.
// Electron can interpret a literal %20 in a directory name as a space. Adapt
// only that first call on this game window. Never change shared prototypes,
// the reviewed shell files or the profile used for player saves.
function protectEntryPath(win) {
  const root = app.getAppPath();
  if (!root.includes('%')) return;
  const original = win.loadFile;
  win.loadFile = function (file, ...args) {
    win.loadFile = original;
    if (file === './public/index.html' && args.length === 0) {
      return win.loadURL(pathToFileURL(path.join(root, 'public', 'index.html')).href);
    }
    return original.call(win, file, ...args);
  };
}

// The upstream window requests a 1600 × 900 client area. On Windows removing
// the menu can grow the frame again after Electron fitted it to the desktop.
// Fit the outer window once, in the display's logical coordinates.
function fitInitialWindow(win) {
  if (win.isDestroyed() || win.isMinimized() || win.isMaximized() || win.isFullScreen()) return;
  const bounds = win.getBounds();
  const { workArea } = require('electron').screen.getDisplayMatching(bounds);
  if (workArea.width <= 0 || workArea.height <= 0) return;
  const width = Math.min(bounds.width, workArea.width);
  const height = Math.min(bounds.height, workArea.height);
  const x = Math.max(workArea.x, Math.min(bounds.x, workArea.x + workArea.width - width));
  const y = Math.max(workArea.y, Math.min(bounds.y, workArea.y + workArea.height - height));
  if (x !== bounds.x || y !== bounds.y || width !== bounds.width || height !== bounds.height) {
    win.setBounds({ x, y, width, height });
  }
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
  const handbook = createHandbook({ BrowserWindow, host: 'standalone' });
  const gameWindows = () => BrowserWindow.getAllWindows().filter(win => !win.isDestroyed() && !handbook.owns(win));

  function finishPlayerProgress(event) {
    if (readyToQuit) return;
    const windows = gameWindows();
    if (windows.length === 0) return;
    event.preventDefault();
    if (savingBeforeQuit) return;
    savingBeforeQuit = true;

    void Promise.all(windows.map(window => confirmProgressClose(window, dialog))).then(results => {
      savingBeforeQuit = false;
      if (!results.every(Boolean) || gameWindows().some(win => !windows.includes(win))) return;
      readyToQuit = true;
      app.quit();
    }).catch(() => { savingBeforeQuit = false; });
  }

  function activate() {
    if (!pendingActivation) return;
    const [window] = gameWindows();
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
    if (handbook.owns(window)) return;
    protectEntryPath(window);
    const showHelp = topic => {
      if (savingBeforeQuit || readyToQuit) return;
      void handbook.openGame(window, topic).catch(error => dialog.showErrorBox('帮助中心', error.message));
    };
    handbook.bind(window, () => showHelp('play'));
    if (Menu) {
      window.setMenu(Menu.buildFromTemplate([{ label: '帮助', submenu: [
        { label: '操作与帮助', click: () => showHelp('play') },
        { label: '存档与备份', click: () => showHelp('saves') },
        { label: '常见问题', click: () => showHelp('troubleshooting') },
      ] }]));
      window.setAutoHideMenuBar(true);
      window.setMenuBarVisibility(false);
    }
    window.on('close', finishPlayerProgress);
    window.once('ready-to-show', () => {
      fitInitialWindow(window);
      activate();
    });
    window.webContents.once('did-finish-load', activate);
  });
  void app.whenReady().then(() => {
    if (app.isPackaged) {
      const { session, ipcMain } = require('electron');
      require('./asset-check.cjs').registerAssetCheck({
        session: session.defaultSession, ipcMain, appRoot: app.getAppPath(),
        owns: sender => gameWindows().some(win => win.webContents === sender),
      });
    }
    activate();
  });
  const existingQuitHooks = new Set(app.listeners('before-quit'));
  const separateGpu = useSeparateGpu();
  require('./main.js');
  if (separateGpu) {
    // main.js sets this synchronously, then steamworks.js adds it again after
    // creating the first window. Keep acceleration enabled in its own process.
    const restoreGpuMode = () => app.commandLine.removeSwitch('in-process-gpu');
    restoreGpuMode();
    void app.whenReady().then(restoreGpuMode);
  }
  // The locked shell calls app.quit() from the window's close listener too.
  // Its Steam/shortcut teardown must not run when the player chooses to stay.
  for (const listener of app.listeners('before-quit')) {
    if (existingQuitHooks.has(listener)) continue;
    app.removeListener('before-quit', listener);
    app.on('before-quit', function (...args) {
      if (readyToQuit || !gameWindows().length) listener.apply(this, args);
    });
  }
}

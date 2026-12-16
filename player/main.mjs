import { app, BrowserWindow, dialog, ipcMain, Menu, protocol, session, nativeTheme } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createLibrary, isPackPath, packageArgument } from './library.mjs';
import { createGameProtocol, loadEngine } from './protocol.mjs';
import closeProgress from '../integrations/player-shell/close-progress.cjs';
import handbooks from '../desktop/help-window.cjs';

const name = 'MakeNovel Player';
const root = import.meta.dirname;
const homeURL = pathToFileURL(path.join(root, 'shelf.html')).href;
app.setName(name);
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
protocol.registerSchemesAsPrivileged([{
  scheme: 'mnplay', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
}]);

const initialFile = packageArgument(process.argv, process.cwd());
const library = createLibrary(app.getPath('userData'));
let shelf, engine, openPack, active, opening;
let pendingFile, quitting = false, initialized = false;
let notice = '';
let refreshId = 0;
let appearance = 'system';
let explainShelf = !initialFile;
const handbook = handbooks.createHandbook({ BrowserWindow, host: 'player', theme: () => appearance });
function openHelp(win, topic) {
  if (!win || win.isDestroyed() || active?.saving) return;
  const opening = win === shelf ? handbook.open(win, topic) : handbook.openGame(win, topic);
  void opening.catch(error => dialog.showErrorBox('帮助中心', error.message));
}
const gameSession = () => session.fromPartition('persist:makenovel-books');

function focus(win) {
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function publish(state) {
  if (shelf && !shelf.isDestroyed()) shelf.webContents.send('shelf:state', state);
}

async function refresh(message = notice) {
  const id = ++refreshId;
  notice = '';
  const entries = await library.list();
  if (id === refreshId && !opening && !active) publish({ entries, message, busy: false, explainShelf });
}

function protect(win, gameEntry) {
  win.setMenu(null);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  // Restoring a backup pauses writes until WebGAL reloads the same game.
  win.webContents.on('will-navigate', (event, url) => {
    if (!gameEntry || url !== gameEntry || win.webContents.getURL() !== gameEntry) event.preventDefault();
  });
  win.webContents.on('will-attach-webview', event => event.preventDefault());
}

function protectSession(target) {
  target.setPermissionCheckHandler(() => false);
  target.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
}

async function leaveGame(game) {
  if (game.saving) return;
  game.saving = true;
  const win = game.win;
  const leave = await closeProgress.confirmProgressClose(win, dialog, {
    leave: quitting ? '退出播放器' : '返回书架',
  }).catch(() => false);
  if (active !== game || win.isDestroyed()) return;
  if (leave) win.destroy();
  else { game.saving = false; quitting = false; }
}

async function play(file, pack) {
  const game = { pack, file, protocol: createGameProtocol(pack, engine), saving: false };
  const win = game.win = new BrowserWindow({
    title: `${pack.summary.title} · ${name}`, width: 1280, height: 720, useContentSize: true,
    minWidth: 640, minHeight: 360, backgroundColor: '#111318', show: false,
    webPreferences: { session: gameSession(), preload: path.join(root, 'game-preload.cjs'),
      sandbox: true, nodeIntegration: false, contextIsolation: true, webSecurity: true },
  });
  active = game;
  protect(win, game.protocol.url);
  handbook.bind(win, () => openHelp(win, 'play'));
  win.on('page-title-updated', event => event.preventDefault());
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || input.isAutoRepeat) return;
    if (input.key === 'F10' || (input.control && input.shift && input.code === 'KeyH')) {
      event.preventDefault();
      win.close();
    }
  });
  win.on('close', event => { event.preventDefault(); void leaveGame(game); });
  win.once('closed', () => {
    active = null;
    explainShelf = true;
    void pack.close().catch(console.error);
    if (quitting) { app.quit(); return; }
    focus(shelf);
    void refresh();
  });
  win.webContents.once('render-process-gone', () => {
    notice = '游戏窗口已停止响应。最新进度无法确认，请从上一次成功保存的位置继续。';
    if (!win.isDestroyed()) win.close();
  });
  try {
    await win.loadURL(game.protocol.url);
    if (win.isDestroyed()) return;
    await library.remember(file, pack.summary).catch(() => {
      notice = '本次未能添加最近记录，请检查播放器资料目录的写入权限。';
    });
    if (win.isDestroyed()) return;
    shelf.hide();
    focus(win);
  } catch (error) {
    if (!win.isDestroyed()) win.destroy();
    throw error;
  }
}

async function chooseFile() {
  const result = await dialog.showOpenDialog(shelf, {
    title: '选择 MakeNovel 作品包', properties: ['openFile'],
    filters: [{ name: 'MakeNovel 作品包', extensions: ['mnpkg'] }],
  });
  return result.canceled ? null : result.filePaths[0];
}

async function open({ file, recent, locate = false } = {}) {
  if (opening || active || quitting) {
    focus(active?.win || shelf);
    if (active && file && file !== active.file && !active.saving) {
      await dialog.showMessageBox(active.win, { type: 'info', title: name, message: '已有作品正在游玩。',
        detail: '请先按 F10 返回书架，再打开另一部作品。', buttons: ['知道了'] });
    }
    return;
  }
  const controller = opening = new AbortController();
  let pack;
  try {
    const record = recent && library.find(recent);
    if (recent && !record) throw new Error('最近记录已变更，请重新选择作品包。');
    file = file ?? (record && !locate ? record.path : await chooseFile());
    if (!file || quitting) return;
    if (!isPackPath(file)) throw new Error('请打开 .mnpkg 格式的作品包。');
    let last = -1;
    pack = await openPack(file, {
      signal: controller.signal,
      onProgress: (done, total) => {
        const percent = Math.floor(done * 100 / total);
        if (percent === last || shelf.isDestroyed()) return;
        last = percent;
        shelf.setProgressBar(done / total);
        publish({ busy: true, percent, message: `正在核对作品包 · ${percent}%` });
      },
    });
    if (controller.signal.aborted) return;
    if (recent && pack.summary.manifestHash !== recent) {
      if (!locate) library.markChanged(recent);
      throw new Error('这个包与原记录的版本不同。进度已保留，请找回原包，或使用“打开作品包”单独游玩新版。');
    }
    await play(file, pack);
  } catch (error) {
    if (!controller.signal.aborted) {
      notice = error.code === 'ENOENT' ? '未找到作品包。文件已移动时，请选择“重新定位”。'
        : error.message || '作品包打开失败，请重新选择。';
    }
  } finally {
    if (pack && active?.pack !== pack) await pack.close().catch(console.error);
    opening = null;
    if (!shelf.isDestroyed()) {
      shelf.setProgressBar(-1);
      if (!active && !quitting) {
        explainShelf = true;
        await refresh();
      }
    }
  }
}

function onShelf(channel, action) {
  ipcMain.handle('shelf:' + channel, async (event, value) => {
    if (!shelf || shelf.isDestroyed() || event.sender !== shelf.webContents ||
        event.senderFrame !== shelf.webContents.mainFrame || event.senderFrame.url !== homeURL) return;
    try { await action(value); }
    catch (error) { await refresh(error.message); }
  });
}

async function launch() {
  Menu.setApplicationMenu(null);
  const packaged = app.isPackaged;
  const reader = packaged ? '../game-manifest/pack-reader.mjs' : '../integrations/game-manifest/pack-reader.mjs';
  ({ openPack } = await import(reader));
  const enginePath = path.resolve(root, packaged ? '../engine' : '../vendor/WebGAL/packages/webgal/dist');
  const receipt = path.resolve(root, packaged ? '../engine-files.json' : '../.local/runtime-sync/runtime-build.json');
  const { engineFiles } = JSON.parse(await fs.readFile(receipt, 'utf8'));
  delete engineFiles['webgal-serviceworker.js'];
  engine = await loadEngine(enginePath, engineFiles);
  protectSession(session.defaultSession);
  const target = gameSession();
  protectSession(target);
  target.protocol.handle('mnplay', request => active?.protocol.handle(request) ?? new Response(null, { status: 404 }));
  target.webRequest.onBeforeRequest((details, callback) => {
    callback({ cancel: !/^(mnplay|blob|data):/.test(details.url) });
  });
  notice = await library.load() || '';
  shelf = new BrowserWindow({
    width: 990, height: 720, minWidth: 620, minHeight: 540, show: false, backgroundColor: '#f5f6f8', title: name,
    webPreferences: { preload: path.join(root, 'preload.cjs'), sandbox: true, nodeIntegration: false, contextIsolation: true },
  });
  protect(shelf);
  handbook.bind(shelf, () => openHelp(shelf, 'shelf'));
  onShelf('help', topic => { if (!active) openHelp(shelf, topic); });
  onShelf('theme', value => {
    appearance = handbooks.themeName(value);
    nativeTheme.themeSource = appearance;
    handbook.syncTheme();
  });
  onShelf('pick', () => open());
  onShelf('drop', file => open({ file }));
  onShelf('cancel', () => opening?.abort());
  onShelf('recent', id => open({ recent: id }));
  onShelf('locate', id => open({ recent: id, locate: true }));
  onShelf('forget', async id => {
    if (opening || active || !library.find(id)) return;
    await library.forget(id);
    await refresh('已移出最近游玩，作品包和存档均已保留。');
  });
  shelf.on('close', event => {
    if (active) { event.preventDefault(); focus(active.win); return; }
    opening?.abort();
  });
  await shelf.loadURL(homeURL);
  if (pendingFile) explainShelf = false;
  focus(shelf);
  await refresh();
  initialized = true;
  if (pendingFile || initialFile) await open({ file: pendingFile || initialFile });
}

if (!app.requestSingleInstanceLock({ file: initialFile })) app.quit();
else {
  app.on('second-instance', (_event, _argv, _cwd, data) => {
    const file = isPackPath(data?.file) ? data.file : null;
    if (!initialized) { if (file) pendingFile = file; return; }
    if (file) void open({ file });
    else focus(active?.win || shelf);
  });
  app.on('before-quit', event => {
    quitting = true;
    opening?.abort();
    if (active) { event.preventDefault(); void leaveGame(active); }
  });
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(launch).catch(error => {
    dialog.showErrorBox('无法启动 MakeNovel Player', error.message);
    app.quit();
  });
}

'use strict';
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { createCreditsStore, readProjectCatalog } = require('./asset-credits.cjs');
const { exportCreditsFile } = require('./asset-credits-export.cjs');

const windows = new WeakMap();
const writes = new Set();
const hasCreditsWrite = () => writes.size > 0;

function openCreditsWindow({ parent, gameName, authorToolsRoot, origin, verifiedAuthorDataRoot, hasPendingWrite, manifestCli,
  target, onSaved }) {
  const { app, BrowserWindow, ipcMain, dialog } = require('electron');
  const existing = windows.get(parent);
  if (existing && !existing.isDestroyed()) {
    if (target) {
      const send = () => existing.webContents.send('makenovel-asset-credits-target', target);
      if (existing.webContents.isLoadingMainFrame()) existing.webContents.once('did-finish-load', send);
      else send();
    }
    if (existing.isMinimized()) existing.restore();
    existing.show(); existing.focus(); return existing;
  }
  const win = new BrowserWindow({ parent, show: false, width: 1150, height: 790, minWidth: 700, minHeight: 520,
    title: gameName + ' · 素材署名与发行清单', backgroundColor: '#f5f6f8', webPreferences: {
      preload: path.join(__dirname, 'asset-credits-preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false } });
  const file = path.join(__dirname, 'asset-credits.html');
  const page = pathToFileURL(file).href;
  const channel = 'makenovel-asset-credits-' + win.id;
  windows.set(parent, win);
  win.setMenu(null);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', event => event.preventDefault());
  win.webContents.on('did-finish-load', () => {
    win.webContents.send('makenovel-asset-credits-channel', channel, target);
    target = undefined;
  });
  win.webContents.on('page-title-updated', event => event.preventDefault());
  win.webContents.on('will-prevent-unload', event => {
    const response = dialog.showMessageBoxSync(win, { type: 'question', message: '放弃尚未保存的署名登记？',
      buttons: ['继续编辑', '放弃并关闭'], defaultId: 0, cancelId: 0 });
    if (response === 1) event.preventDefault();
  });
  win.once('ready-to-show', () => { win.show(); win.focus(); });

  async function choose(kind) {
    const credits = kind === 'credits';
    const extension = credits ? 'txt' : 'json';
    const title = credits ? '导出片尾署名' : '导出内部素材审核清单';
    const basename = gameName + (credits ? '-片尾署名.txt' : '-素材审核.json');
    const choice = await dialog.showSaveDialog(win, { title, defaultPath: path.join(app.getPath('documents'), basename),
      filters: [{ name: credits ? '纯文本' : '审核清单 JSON', extensions: [extension] }],
      properties: ['createDirectory', 'showOverwriteConfirmation'] });
    return choice.canceled ? null : choice.filePath;
  }

  ipcMain.handle(channel, async (event, action, value) => {
    try {
      if (event.sender !== win.webContents || event.senderFrame !== event.sender.mainFrame || event.senderFrame.url !== page)
        throw new Error('素材署名窗口来源无效。');
      const root = await verifiedAuthorDataRoot();
      const tools = await import(pathToFileURL(path.join(authorToolsRoot, 'author-tools.mjs')).href);
      const client = tools.createClient({ origin, timeoutMs: 60000 });
      const gamesRoot = path.join(root, 'games');
      const store = createCreditsStore({ projectDir: path.join(gamesRoot, gameName),
        readCatalog: () => readProjectCatalog(tools, client, gameName) });
      if (action === 'list') return await store.list();
      if (hasPendingWrite()) throw new Error('请等待当前作品写入完成。');
      writes.add(win);
      try {
        if (action === 'save') {
          const next = await store.save(value);
          onSaved?.(parent);
          return next;
        }
        if (action === 'export') return await exportCreditsFile(value, { choose, list: () => store.list(), gamesRoot, manifestCli });
        throw new Error('未知署名操作。');
      } finally { writes.delete(win); }
    } catch (error) { return { error: error.message }; }
  });
  win.on('close', event => { if (writes.has(win)) event.preventDefault(); });
  win.once('closed', () => { windows.delete(parent); ipcMain.removeHandler(channel); });
  void win.loadURL(page).catch(error => {
    if (!win.isDestroyed()) { dialog.showErrorBox('打开素材署名失败', error.message); win.close(); }
  });
  return win;
}
module.exports = { openCreditsWindow, hasCreditsWrite };

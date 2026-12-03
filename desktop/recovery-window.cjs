'use strict';
const { createHash } = require('node:crypto');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { createRecoveryStore } = require('./project-recovery.cjs');

const windows = new WeakMap();
let writing = false;
function openRecoveryWindow({ parent, gameName, verifiedAuthorDataRoot, profileRoot, openProject, hasPendingWrite }) {
  const { BrowserWindow, ipcMain, dialog } = require('electron');
  const previous = windows.get(parent);
  if (previous && !previous.isDestroyed()) {
    if (previous.isMinimized()) previous.restore();
    previous.show(); previous.focus(); return previous;
  }
  const win = new BrowserWindow({ parent, show: false, width: 968, height: 720, minWidth: 640, minHeight: 480,
    title: '作品恢复仓', backgroundColor: '#f4f7fb',
    webPreferences: { preload: path.join(__dirname, 'recovery-preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false } });
  const file = path.join(__dirname, 'recovery.html');
  const page = pathToFileURL(file).href;
  const channel = `makenovel-recovery-${win.id}`;
  windows.set(parent, win);
  win.setMenu(null);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', event => event.preventDefault());
  win.webContents.on('did-finish-load', () => win.webContents.send('makenovel-recovery-channel', channel));
  win.once('ready-to-show', () => { win.show(); win.focus(); });
  const restored = new Set();
  let selected = null, handling = false;
  ipcMain.handle(channel, async (event, action, value, name) => {
    try {
      if (event.sender !== win.webContents || event.senderFrame !== event.sender.mainFrame || event.senderFrame.url !== page) {
        throw new Error('恢复仓窗口来源无效。');
      }
      if (handling) throw new Error('请等待当前操作结束。');
      handling = true;
      try {
        const authorRoot = await verifiedAuthorDataRoot();
        const libraryKey = createHash('sha256').update(path.resolve(authorRoot).toLowerCase()).digest('hex');
        const store = createRecoveryStore({ authorRoot, vaultRoot: path.join(profileRoot, 'project-recovery', libraryKey) });
        if (action === 'list') return { gameName, checkpoints: await store.list(gameName) };
        if (action === 'preview') {
          selected = null;
          const result = await store.preview(value);
          if (gameName && result.checkpoint.gameName.toLowerCase() !== gameName.toLowerCase()) throw new Error('请选择当前作品的还原点。');
          selected = value;
          return result;
        }
        if (action === 'open' && restored.has(value)) { await openProject(value); return true; }
        if (action !== 'restore' && action !== 'create') throw new Error('此操作不可用。');
        if (hasPendingWrite()) throw new Error('请等待当前作品写入完成。');
        writing = true;
        try {
          if (action === 'create' && gameName) return await store.create(gameName, value);
          if (action !== 'restore' || !selected || value !== selected) throw new Error('请先预检所选还原点。');
          const result = await store.restore(value, name);
          restored.add(result.name);
          return result;
        } finally { writing = false; }
      } finally { handling = false; }
    } catch (error) { return { error: error.message }; }
  });
  win.on('close', event => {
    if (handling && writing) {
      event.preventDefault();
      void dialog.showMessageBox(win, { type: 'info', message: '正在写入作品，请等待完成后关闭。' });
    }
  });
  win.once('closed', () => { windows.delete(parent); ipcMain.removeHandler(channel); });
  void win.loadFile(file).catch(error => {
    if (!win.isDestroyed()) { dialog.showErrorBox('恢复仓打开失败', error.message); win.close(); }
  });
  return win;
}
module.exports = { openRecoveryWindow, hasRecoveryWrite: () => writing };

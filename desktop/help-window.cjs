'use strict';
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const HELP_FILES = ['index.html', 'help.css', 'content.js', 'search.js', 'help.js'];
const themeName = value => ['light', 'dark'].includes(value) ? value : 'system';
const topicName = value => typeof value === 'string' && /^[a-z][a-z-]{0,39}$/.test(value) ? value : 'home';

/** Separate, read-only file window. No author bridge, game preload, or package session. */
function createHandbook({ BrowserWindow, host, root = path.join(__dirname, 'help'), theme = () => 'system' }) {
  if (!['studio', 'player', 'standalone'].includes(host)) throw new Error('Unknown help host');
  const entry = pathToFileURL(path.join(root, 'index.html'));
  const byOwner = new Map();
  let creating = false;
  function notify(win, event, value) {
    if (win.isDestroyed()) return;
    const url = new URL(win.webContents.getURL());
    if (url.protocol !== 'file:' || url.pathname !== entry.pathname) return;
    return win.webContents.executeJavaScript(
      'window.dispatchEvent(new CustomEvent(' + JSON.stringify('makenovel:' + event) +
      ',{detail:' + JSON.stringify(value) + '}))');
  }
  function focus(win) {
    if (win.isDestroyed()) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  }
  async function open(owner, topic = 'home') {
    if (!owner || owner.isDestroyed()) return;
    const current = byOwner.get(owner);
    if (current && !current.win.isDestroyed()) {
      await current.ready;
      await notify(current.win, 'topic', topicName(topic));
      focus(current.win);
      return;
    }
    const url = new URL(entry);
    url.searchParams.set('host', host);
    url.searchParams.set('topic', topicName(topic));
    url.searchParams.set('theme', themeName(theme()));
    creating = true;
    let win;
    try {
      win = new BrowserWindow({
        title: 'MakeNovel · 帮助中心', parent: owner, show: false, width: 1070, height: 780,
        minWidth: 480, minHeight: 420, backgroundColor: '#f5f6f8', autoHideMenuBar: true,
        webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false,
          webSecurity: true, partition: 'makenovel-handbook' },
      });
    } finally { creating = false; }
    win.setMenu(null);
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (event, destination) => {
      if (String(destination).split('#')[0] !== url.href) event.preventDefault();
    });
    win.webContents.on('will-attach-webview', event => event.preventDefault());
    win.webContents.on('before-input-event', (event, input) => {
      if (input.type === 'keyDown' && (input.control || input.meta) && input.code === 'KeyW') {
        event.preventDefault();
        win.close();
      }
    });
    const closeChild = () => { if (!win.isDestroyed()) win.destroy(); };
    owner.once('closed', closeChild);
    win.once('closed', () => {
      owner.removeListener('closed', closeChild);
      if (byOwner.get(owner)?.win === win) byOwner.delete(owner);
    });
    const ready = win.loadURL(url.href);
    byOwner.set(owner, { win, ready });
    try {
      await ready;
      focus(win);
    } catch (error) {
      if (win.isDestroyed() || owner.isDestroyed()) return;
      closeChild();
      throw new Error('无法打开本机帮助，请检查程序目录是否完整。', { cause: error });
    }
  }
  function syncTheme() {
    for (const { win, ready } of byOwner.values()) {
      void ready.then(() => notify(win, 'theme', themeName(theme()))).catch(() => {});
    }
  }
  function owns(win) {
    return creating || [...byOwner.values()].some(record => record.win === win);
  }
  function bind(win, openHelp) {
    win.webContents.on('before-input-event', (event, input) => {
      if (input.type !== 'keyDown' || input.key !== 'F1' || input.alt || input.control || input.meta || input.shift) return;
      event.preventDefault();
      if (!input.isAutoRepeat && !input.isComposing) openHelp();
    });
  }
  async function openGame(owner, topic = 'play') {
    if (!owner || owner.isDestroyed()) return;
    // No game data or privileged API crosses the boundary.
    void owner.webContents.executeJavaScript("window.dispatchEvent(new Event('makenovel:help-open'))").catch(() => {});
    await open(owner, topic);
  }
  return { open, openGame, owns, syncTheme, bind };
}

module.exports = { createHandbook, HELP_FILES, themeName, topicName };

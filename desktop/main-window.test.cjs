'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { EventEmitter } = require('node:events');
const { createRequire } = require('node:module');

const settle = () => new Promise(resolve => setImmediate(resolve));
async function fixture(dataRoot = path.resolve(__dirname, '../.scratch/multiwindow-fixture-desktop')) {
  const instances = [], handlers = new Map(), dialogs = [], ipc = new EventEmitter();
  const answers = [];
  let focused, menu, starts = 0, stops = 0, releases = 0;
  let pendingWrite = false;
  const authorData = path.resolve(__dirname, '../.scratch/multiwindow-fixture-author');
  const config = { origin: 'http://127.0.0.1:3011', port: 3011, repoRoot: null, authorData,
    dataRoot, browserData: '/not-written',
    icon: '/missing-icon', nodePath: process.execPath, backendRoot: '/backend', logRoot: '/logs' };
  class BrowserWindow extends EventEmitter {
    constructor(options) {
      super(); this.options = options; this.destroyed = false; this.shows = 0; this.focuses = 0;
      this.title = options.title; this.id = instances.length + 1;
      this.webContents = new EventEmitter(); this.webContents.id = this.id;
      this.webContents.mainFrame = { url: '' }; this.webContents.getURL = () => this.url;
      this.webContents.setWindowOpenHandler = handler => { this.popup = handler; };
      this.webContents.reload = () => { this.reloads = (this.reloads || 0) + 1; };
      this.webContents.send = (channel, token) => {
        if (channel !== 'makenovel-asset-write-check') return;
        if (this.unresponsive) throw new Error('page is gone');
        ipc.emit('makenovel-asset-write-state', { sender: this.webContents, senderFrame: this.webContents.mainFrame }, token, !this.dirty);
      };
      instances.push(this);
    }
    static getFocusedWindow() { return focused?.destroyed ? null : focused; }
    static fromWebContents(contents) { return instances.find(win => win.webContents === contents && !win.destroyed); }
    isDestroyed() { return this.destroyed; }
    isMinimized() { return Boolean(this.minimized); }
    restore() { this.minimized = false; }
    show() { this.shows++; }
    focus() { focused = this; this.focuses++; this.emit('focus'); }
    setTitle(title) { this.title = title; }
    getTitle() { return this.title; }
    setMenu(value) { this.menu = value; }
    async loadURL(url) { this.url = url; this.webContents.mainFrame.url = url; }
    close() {
      let prevented = false;
      this.emit('close', { preventDefault() { prevented = true; } });
      if (this.dirty) {
        let discard = false;
        this.webContents.emit('will-prevent-unload', { preventDefault() { discard = true; } });
        if (!discard) prevented = true;
      }
      if (prevented) return;
      this.destroyed = true; this.emit('closed');
      if (!instances.some(win => !win.destroyed) && !app.isQuitting) app.emit('window-all-closed');
    }
  }
  const app = new EventEmitter();
  Object.assign(app, { commandLine: { appendSwitch() {} }, setName() {}, getPath: () => '/appdata', setPath() {},
    whenReady: () => Promise.resolve(), setAppUserModelId() {}, requestSingleInstanceLock: () => true,
    getVersion: () => 'test', quitCalls: 0, isQuitting: false, exited: false,
    quit() {
      this.quitCalls++; if (this.isQuitting) return;
      let blocked = false; this.emit('before-quit', { preventDefault() { blocked = true; } });
      if (blocked) return;
      this.isQuitting = true;
      for (const win of instances.filter(w => !w.destroyed)) win.close();
      if (instances.some(w => !w.destroyed)) { this.isQuitting = false; return; }
      this.emit('will-quit', { preventDefault() { blocked = true; } });
      this.isQuitting = false; if (!blocked) this.exited = true;
    },
  });
  const targetSession = { setPermissionCheckHandler() {}, setPermissionRequestHandler() {}, on() {} };
  const workbenches = new Map();
  const workbench = {
    hasWorkbenchWrite: () => pendingWrite,
    openWorkbench(options) {
      let win = workbenches.get(options.parent);
      if (!win || win.destroyed) { win = new BrowserWindow({ title: 'workbench' }); workbenches.set(options.parent, win); }
      return win;
    },
  };
  const electron = { app, BrowserWindow, nativeTheme: { themeSource: 'system' },
    Menu: { buildFromTemplate: value => value, setApplicationMenu: value => { menu = value; } },
    ipcMain: Object.assign(ipc, { handle: (name, value) => handlers.set(name, value) }),
    dialog: { showMessageBox: async (win, options) => { dialogs.push(options); return { response: answers.shift() ?? 0 }; }, showMessageBoxSync: () => 0,
      showErrorBox: (title, message) => { throw new Error(title + ': ' + message); } },
    shell: { openPath: async () => '' }, session: { defaultSession: targetSession, fromPartition: () => targetSession } };
  const filename = path.join(__dirname, 'main.cjs'), localRequire = createRequire(filename);
  const mocked = {
    electron,
    'node:fs': { mkdirSync() {}, existsSync: () => false, writeFileSync() {}, promises: { lstat: async directory => {
      if (!['alpha', 'beta', 'Alpha'].includes(path.basename(directory))) throw new Error('Missing fixture');
      return { isDirectory: () => true, isSymbolicLink: () => false };
    } } },
    './config.cjs': { ...localRequire('./config.cjs'), resolveConfig: () => config },
    './backend-service.cjs': { readProfileStatus: async () => ({ configRoot: authorData, activeUserDataRoot: authorData }),
      startBackend: async () => { starts++; return { status: { activeUserDataRoot: authorData }, child: { pid: 42 }, stop: async () => { stops++; } }; } },
    './profile-lock.cjs': { acquireProfileLock: () => () => { releases++; } },
    './workbench.cjs': workbench,
  };
  const requireMock = name => mocked[name] || localRequire(name);
  requireMock.resolve = localRequire.resolve;
  requireMock.cache = { [localRequire.resolve('./workbench.cjs')]: { exports: workbench } };
  const sandbox = { require: requireMock, process: { resourcesPath: '/resources', env: {}, pid: 123 }, __dirname,
    console, URL, setImmediate, module: { exports: {} } };
  vm.runInNewContext(fs.readFileSync(filename, 'utf8') + '\nmodule.exports = { openProject, openLibrary, getCurrentGame, returnToEditor, windows };', sandbox, { filename });
  await settle();
  const invoke = (name, win, ...args) => handlers.get(name)({ sender: win.webContents, senderFrame: win.webContents.mainFrame }, ...args);
  const click = async label => { const item = menu.flatMap(group => group.submenu).find(i => i.label === label); assert.ok(item, label); await item.click(); await settle(); };
  return { ...sandbox.module.exports, instances, invoke, handlers, click, app, config, dialogs, answers, workbenches,
    appearance: () => menu.flatMap(group => group.submenu).find(item => item.label === '外观').submenu,
    nativeTheme: electron.nativeTheme,
    focused: () => focused, counts: () => ({ starts, stops, releases }), pending: value => { pendingWrite = value; } };
}

test('Studio restores the chosen native theme at startup and follows changes in the appearance menu', async t => {
  const dataRoot = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'mn-appearance-'));
  t.after(() => fs.rmSync(dataRoot, { recursive: true, force: true }));
  const f = await fixture(dataRoot);
  assert.equal(f.nativeTheme.themeSource, 'system');
  f.appearance().find(item => item.label === '深色').click();
  assert.equal(f.nativeTheme.themeSource, 'dark');
  const reopened = await fixture(dataRoot);
  assert.equal(reopened.nativeTheme.themeSource, 'dark');
  assert.equal(reopened.appearance().find(item => item.checked).label, '深色');
  reopened.appearance().find(item => item.label === '跟随系统').click();
  assert.equal(reopened.nativeTheme.themeSource, 'system');
});

test('one Studio backend serves a library and two unique bound editors with isolated preview sessions', async () => {
  const f = await fixture(), library = f.windows.library;
  const [a, b] = await Promise.all([f.openProject('alpha'), f.openProject('beta')]);
  assert.equal(f.counts().starts, 1); assert.equal(f.instances.length, 3);
  const ca = await f.invoke('makenovel-window-context', a), cb = await f.invoke('makenovel-window-context', b);
  assert.equal(ca.gameName, 'alpha'); assert.equal(cb.gameName, 'beta'); assert.notEqual(ca.previewSessionId, cb.previewSessionId);
  assert.equal(new URL(a.url).searchParams.get('makenovelPreviewSession'), ca.previewSessionId);
  assert.ok(a.options.webPreferences.additionalArguments.includes('--makenovel-preview-session=' + ca.previewSessionId));
  assert.equal((await f.invoke('makenovel-window-context', library)).kind, 'library');
  assert.equal(library.url, f.config.origin);
});

test('duplicate and concurrent project opens focus the existing editor without replacing its document', async () => {
  const f = await fixture();
  const [a, same] = await Promise.all([f.openProject('alpha'), f.openProject('Alpha')]);
  a.dirty = true;
  const oldUrl = a.url; const again = await f.openProject('alpha');
  assert.equal(a, same); assert.equal(again, a); assert.equal(f.instances.length, 2); assert.equal(a.url, oldUrl);
  assert.equal(a.dirty, true); assert.equal(f.focused(), a);
});

test('native player F7 returns its owner even after another editor receives focus', async () => {
  const f = await fixture(), a = await f.openProject('alpha'), b = await f.openProject('beta');
  a.focus(); await f.click('在独立窗口游玩当前作品');
  const player = f.instances.at(-1); assert.equal(f.windows.ownerOf(player).window, a);
  assert.equal(new URL(player.url).searchParams.get('makenovelPreviewSession'), f.windows.get('alpha').previewSessionId);
  b.focus(); player.focus(); await f.click('返回编辑器');
  assert.equal(f.focused(), a); assert.equal(f.getCurrentGame().name, 'alpha');
});

test('library play without an editor never returns to a different last-focused work', async () => {
  const f = await fixture(), a = await f.openProject('alpha'), library = f.windows.library;
  a.focus(); library.popup({ url: f.config.origin + '/games/beta/' });
  const player = f.instances.at(-1); player.focus(); await f.click('返回编辑器');
  assert.equal(f.getCurrentGame().name, 'beta'); assert.notEqual(f.focused(), a);
});

test('an unowned template preview returns to the library rather than an unrelated last editor', async () => {
  const f = await fixture(), a = await f.openProject('alpha'), library = f.windows.library;
  a.focus(); library.popup({ url: f.config.origin + '/template-preview/default/?makenovelPreviewSession=foreign' });
  const preview = f.instances.at(-1); preview.focus(); await f.click('返回编辑器');
  assert.equal(f.focused(), library); assert.equal(new URL(preview.url).searchParams.has('makenovelPreviewSession'), false);
});

test('closing one editor closes only its auxiliary windows and leaves the other work and backend live', async () => {
  const f = await fixture(), a = await f.openProject('alpha'), b = await f.openProject('beta');
  a.focus(); await f.click('在独立窗口游玩当前作品'); const playerA = f.instances.at(-1);
  a.focus(); await f.click('作品检查与创作提案…'); const workbenchA = f.instances.at(-1);
  b.focus(); await f.click('在独立窗口游玩当前作品'); const playerB = f.instances.at(-1);
  a.close();
  assert.equal(playerA.destroyed, true); assert.equal(workbenchA.destroyed, true);
  assert.equal(b.destroyed, false); assert.equal(playerB.destroyed, false); assert.equal(f.counts().stops, 0);
});

test('closing library keeps editors available; the last window shuts down backend and releases profile once', async () => {
  const f = await fixture(), a = await f.openProject('alpha');
  f.windows.library.close(); assert.equal(a.destroyed, false); assert.equal(f.counts().stops, 0);
  a.close(); await settle(); await settle();
  assert.deepEqual(f.counts(), { starts: 1, stops: 1, releases: 1 }); assert.equal(f.app.exited, true);
});

test('dirty scene cancellation and pending writes keep owner windows and their player alive', async () => {
  const f = await fixture(), a = await f.openProject('alpha');
  a.focus(); await f.click('在独立窗口游玩当前作品'); const player = f.instances.at(-1);
  a.dirty = true; a.close(); assert.equal(a.destroyed, false); assert.equal(player.destroyed, false);
  a.dirty = false; f.pending(true); a.close(); f.app.quit();
  assert.equal(a.destroyed, false); assert.equal(f.counts().stops, 0);
  f.pending(false); a.close(); assert.equal(a.destroyed, true); assert.equal(player.destroyed, true);
});

test('desktop bridge refuses foreign frames and invalid project names without opening windows', async () => {
  const f = await fixture(), library = f.windows.library, open = f.handlers.get('makenovel-open-project');
  await assert.rejects(open({ sender: library.webContents, senderFrame: { ...library.webContents.mainFrame } }, 'alpha'), /Untrusted/);
  for (const name of ['../alpha', 'con', 'alpha/beta', '', 'bad.']) await assert.rejects(f.invoke('makenovel-open-project', library, name), /有效/);
  assert.equal(f.instances.length, 1);
});

test('library bridge and native window menu preserve the current editor document', async () => {
  const f = await fixture(), a = await f.openProject('alpha'); a.dirty = true;
  await f.invoke('makenovel-open-library', a); assert.equal(f.focused(), f.windows.library);
  await f.click('alpha'); assert.equal(f.focused(), a); assert.equal(a.dirty, true);
  await assert.rejects(f.invoke('makenovel-select-directory', f.windows.library), /关闭所有作品/);
  a.dirty = false; a.close();
  f.windows.library.popup({ url: f.config.origin + '/games/beta/' });
  await assert.rejects(f.invoke('makenovel-select-directory', f.windows.library), /关闭所有作品/);
});

test('iframe open button and F6 reuse one player and override a supplied foreign session', async () => {
  const f = await fixture(), a = await f.openProject('alpha');
  a.focus(); await f.click('在独立窗口游玩当前作品'); const player = f.instances.at(-1);
  a.popup({ url: f.config.origin + '/games/alpha?makenovelPreviewSession=foreign-session' }); await settle();
  assert.equal(f.instances.at(-1), player); assert.equal(f.instances.length, 3);
  assert.equal(new URL(player.url).searchParams.get('makenovelPreviewSession'), f.windows.get('alpha').previewSessionId);
});

test('playing with unsaved text asks first instead of silently showing the older script', async () => {
  const f = await fixture(), a = await f.openProject('alpha'); a.dirty = true;
  a.focus(); await f.click('在独立窗口游玩当前作品');
  assert.equal(f.instances.length, 2); assert.equal(f.focused(), a);
  assert.match(f.dialogs.at(-1).message, /还没有保存/); assert.equal(f.dialogs.at(-1).defaultId, 0);
  a.popup({ url: f.config.origin + '/games/alpha/' }); await settle();
  assert.equal(f.dialogs.length, 2); assert.equal(f.instances.length, 2);
  await f.invoke('makenovel-studio', a, 'play'); assert.equal(f.dialogs.length, 3); assert.equal(f.instances.length, 2);
  f.answers.push(1); await f.click('在独立窗口游玩当前作品');
  const player = f.instances.at(-1); assert.equal(f.instances.length, 3); assert.match(player.url, /games\/alpha/);
  // Pressing F6 inside the game is not a request to load anything again.
  player.focus(); await f.click('在独立窗口游玩当前作品'); assert.equal(f.dialogs.length, 4);
  a.dirty = false; a.focus(); await f.click('在独立窗口游玩当前作品');
  assert.equal(f.dialogs.length, 4); assert.equal(f.focused(), player); assert.equal(f.instances.length, 3);
});

test('an editor that cannot answer is reported as unknown, not as saved', async () => {
  const f = await fixture(), a = await f.openProject('alpha'); a.unresponsive = true;
  a.focus(); await f.click('在独立窗口游玩当前作品');
  assert.match(f.dialogs.at(-1).message, /无法确认/); assert.equal(f.instances.length, 2);
});

test('cancelling dirty-window exit never reaches backend shutdown', async () => {
  const f = await fixture(), a = await f.openProject('alpha'), b = await f.openProject('beta');
  b.dirty = true; f.app.quit(); await settle();
  assert.equal(a.destroyed, true); assert.equal(b.destroyed, false);
  assert.equal(f.counts().stops, 0); assert.equal(f.counts().releases, 0); assert.equal(f.app.exited, false);
  b.dirty = false; b.close(); await settle(); await settle();
  assert.equal(f.counts().stops, 1); assert.equal(f.counts().releases, 1); assert.equal(f.app.exited, true);
});

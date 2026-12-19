import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { EventEmitter } from 'node:events';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import adapter from './prepare-shell.cjs';
import handbook from '../../desktop/help-window.cjs';
import { adaptPackagedPlayerShell } from '../../scripts/desktop/package-desktop.mjs';

const directory = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(directory, '../..');
const guardSource = await fs.readFile(path.join(directory, adapter.ENTRY), 'utf8');
const closeSource = await fs.readFile(path.join(directory, 'close-progress.cjs'), 'utf8');
const digest = value => createHash('sha256').update(value).digest('hex');

function harness({ locked = true, load = () => {}, lockError, appPath = path.resolve('first-package/resources/app.asar'),
  platform = process.platform, env = {}, commandLine, isPackaged = false,
  workArea = { x: 0, y: 0, width: 1920, height: 1040 },
  setDeadline = setTimeout, clearDeadline = clearTimeout } = {}) {
  const app = new EventEmitter();
  const calls = [];
  const windows = [];
  let ready;
  const readyPromise = new Promise(resolve => { ready = resolve; });
  Object.assign(app, {
    commandLine, isPackaged,
    getAppPath: () => appPath,
    requestSingleInstanceLock(data) { calls.push(['lock', data]); if (lockError) throw lockError; return locked; },
    quit() { calls.push(['quit']); },
    whenReady() { calls.push(['whenReady']); return readyPromise; },
  });
  const notices = [];
  const closeModule = { exports: {} };
  vm.runInNewContext(closeSource, { module: closeModule, setTimeout: setDeadline, clearTimeout: clearDeadline });
  let dismiss;
  const dialog = { showMessageBox(window, options) {
    notices.push({ window, options });
    return new Promise(resolve => { dismiss = resolve; });
  } };
  const context = vm.createContext({ process: { platform, env }, setTimeout: setDeadline, clearTimeout: clearDeadline, require(name) {
    if (name === 'electron') return { app, dialog, session: {}, BrowserWindow: { getAllWindows: () => windows },
      screen: { getDisplayMatching: () => ({ workArea }) } };
    if (name === 'node:path') return path;
    if (name === 'node:fs') return fsSync;
    if (name === 'node:url') return { pathToFileURL };
    if (name === './close-progress.cjs') return closeModule.exports;
    if (name === './asset-check.cjs') return { registerAssetCheck() {} };
    if (name === './help-window.cjs') return handbook;
    if (name === './main.js') { calls.push(['upstream']); load(app); return {}; }
    throw new Error(`Unexpected import: ${name}`);
  } });
  const run = () => vm.runInContext(guardSource, context, { filename: adapter.ENTRY });
  const launchAgain = (data = { makenovelPlayerGuard: 1, packagePath: app.getAppPath() }) => app.emit('second-instance', {}, [], '', data);
  function window({ minimized = false, destroyed = false, flush = async () => {}, loadFile, loadURL,
    bounds = { x: 100, y: 40, width: 1620, height: 960 }, maximized = false, fullScreen = false } = {}) {
    const win = Object.assign(new EventEmitter(), {
      loadFile, loadURL,
      webContents: Object.assign(new EventEmitter(), { executeJavaScript: flush }), isDestroyed: () => destroyed,
      isMinimized: () => minimized,
      isMaximized: () => maximized, isFullScreen: () => fullScreen,
      getBounds: () => bounds, setBounds: value => calls.push(['bounds', { ...value }]),
      restore() { calls.push(['restore']); minimized = false; },
      show() { calls.push(['show']); }, focus() { calls.push(['focus']); },
    });
    windows.push(win); app.emit('browser-window-created', {}, win); return win;
  }
  return { run, app, calls, notices, launchAgain, window, ready, dismiss: (response = 0) => dismiss?.({ response }) };
}

test('a secondary instance exits before loading upstream or registering its lifecycle', () => {
  const h = harness({ locked: false }); h.run();
  assert.deepEqual(h.calls.map(call => call[0]), ['lock', 'quit']);
  assert.equal(h.app.listenerCount('second-instance'), 0);
  assert.equal(h.app.listenerCount('browser-window-created'), 0);
});

test('a lock exception never falls through to the upstream entry', () => {
  const h = harness({ lockError: new Error('profile unavailable') });
  assert.throws(h.run, /profile unavailable/);
  assert.deepEqual(h.calls.map(call => call[0]), ['lock']);
});

test('the primary installs activation listeners before upstream loads and keeps profile setters unavailable', () => {
  const h = harness({ load(app) { assert.equal(app.listenerCount('second-instance'), 1); } }); h.run();
  assert.deepEqual(h.calls.map(call => call[0]), ['lock', 'whenReady', 'upstream']);
  assert.equal(h.calls[0][1].packagePath, h.app.getAppPath());
  assert.equal(h.calls[0][1].makenovelPlayerGuard, 1);
});

async function gpuLaunch(t, { config = 'Game_key:fixture;\n', explicit = false, ...options } = {}) {
  const appPath = await fs.mkdtemp(path.join(os.tmpdir(), 'makenovel-shell-gpu-'));
  t.after(() => fs.rm(appPath, { recursive: true, force: true }));
  if (config !== null) {
    await fs.mkdir(path.join(appPath, 'public/game'), { recursive: true });
    await fs.writeFile(path.join(appPath, 'public/game/config.txt'), config);
  }
  const flags = new Set(explicit ? ['in-process-gpu'] : []);
  const h = harness({
    platform: 'win32', isPackaged: true, appPath, ...options,
    commandLine: { hasSwitch: name => flags.has(name), removeSwitch: name => flags.delete(name) },
    load(app) {
      flags.add('in-process-gpu');
      app.whenReady().then(() => {
        flags.add('in-process-gpu');
        flags.add('disable-direct-composition');
      });
    },
  });
  h.run();
  const beforeReady = flags.has('in-process-gpu');
  h.ready();
  await new Promise(resolve => setImmediate(resolve));
  assert(flags.has('disable-direct-composition'));
  return [beforeReady, flags.has('in-process-gpu')];
}

test('ordinary Windows exports undo both forced GPU overrides without disabling acceleration', async t => {
  assert.deepEqual(await gpuLaunch(t), [false, false]);
  assert.deepEqual(await gpuLaunch(t, {
    config: ';Steam_AppID:1;\r\nDescription:Steam_AppID:2;\r\nSteam_AppID:  ;\r\n',
  }), [false, false]);
});

test('Steam games, launch overrides, other platforms and unknown configs retain the original GPU mode', async t => {
  for (const options of [
    { config: '\uFEFFSteam_AppID: 1234;\r\n' }, { config: 'Game_key:key;\nSteam_AppID:1234;' },
    { env: { SteamAppId: '1234' } }, { env: { SteamGameId: '1234' } }, { env: { SteamOverlayGameId: '1234' } },
    { explicit: true }, { platform: 'darwin' }, { isPackaged: false }, { config: null }, { config: 'x'.repeat(1024 * 1024 + 1) },
  ]) assert.deepEqual(await gpuLaunch(t, options), [true, true]);
});

test('a literal escape in the installation path is encoded once for the upstream game entry', async () => {
  const appPath = path.resolve('游戏 #100% %20 %2f', 'resources', 'app.asar');
  const h = harness({ appPath }); h.run();
  const original = function (file, options) { return { owner: this, file, options }; };
  const opened = [];
  const win = h.window({ loadFile: original, loadURL: async url => { opened.push(url); return 'loaded'; } });
  assert.equal(await win.loadFile('./public/index.html'), 'loaded');
  assert.equal(opened.length, 1);
  assert.equal(fileURLToPath(opened[0]), path.join(appPath, 'public', 'index.html'));
  assert.equal(win.loadFile, original);
  const second = h.window({ loadFile: original, loadURL: assert.fail });
  assert.deepEqual(second.loadFile('other.html', { hash: 'topic' }), { owner: second, file: 'other.html', options: { hash: 'topic' } });
  assert.equal(second.loadFile, original);
  const withQuery = h.window({ loadFile: original, loadURL: assert.fail });
  const options = { search: '?page=1' };
  assert.equal(withQuery.loadFile('./public/index.html', options).options, options);
  assert.equal(withQuery.loadFile, original);
});

test('same-package launch restores and focuses the existing window without a notice', () => {
  const h = harness(); h.run(); h.window({ minimized: true }); h.launchAgain();
  assert.deepEqual(h.calls.slice(3).map(call => call[0]), ['restore', 'show', 'focus']);
  assert.equal(h.notices.length, 0);
  assert.equal(h.calls.filter(call => call[0] === 'upstream').length, 1);
});

test('closing the player waits for the renderer before quitting, including upstream re-entry', async () => {
  const h = harness();
  h.run();
  let complete;
  const flush = new Promise(resolve => { complete = resolve; });
  const scripts = [];
  const win = h.window({ flush: script => { scripts.push(script); return flush; } });
  let prevented = 0;
  const event = { preventDefault() { prevented++; } };
  win.emit('close', event);
  h.app.emit('before-quit', event);
  assert.equal(prevented, 2);
  assert.deepEqual(scripts, ['window.__makenovelFlushPlayerProgress?.(1)']);
  assert.equal(h.calls.filter(call => call[0] === 'quit').length, 0);
  complete({ status: 'saved' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.calls.filter(call => call[0] === 'quit').length, 1);
  h.app.emit('before-quit', event);
  win.emit('close', event);
  assert.equal(prevented, 2);
});

test('a missed deadline needs an explicit decision, and waiting uses the original pending write', async () => {
  let expire;
  const h = harness({ setDeadline: callback => { expire = callback; }, clearDeadline: () => {} });
  h.run();
  let calls = 0;
  h.window({ flush: () => { calls++; return new Promise(() => {}); } });
  let prevented = false;
  h.app.emit('before-quit', { preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  expire();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.calls.some(call => call[0] === 'quit'), false);
  assert.equal(h.notices[0].options.buttons[1], '继续等待');
  h.dismiss(1);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls, 1);
  expire();
  await new Promise(resolve => setImmediate(resolve));
  h.dismiss(2);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.calls.filter(call => call[0] === 'quit').length, 1);
});

const flushTick = () => new Promise(resolve => setImmediate(resolve));
for (const outcome of [undefined, false, { status: 'skipped', reason: 'mystery' }, { status: 'failed', reason: 'quota' }, 'throw']) {
  test('closed loop handles unknown or failed receipts and re-arms the original window: ' + JSON.stringify(outcome), async () => {
    const h = harness();
    h.run();
    let calls = 0;
    const win = h.window({ flush: async () => {
      if (++calls > 1) return { status: 'saved' };
      if (outcome === 'throw') throw new Error('renderer failure');
      return outcome;
    } });
    const event = { preventDefault() {} };
    win.emit('close', event);
    await flushTick();
    h.app.emit('before-quit', event);
    assert.equal(h.notices.length, 1);
    assert.equal(h.notices[0].options.cancelId, 0);
    assert.equal(h.notices[0].options.defaultId, 0);
    assert.equal(h.notices[0].options.buttons[0], '返回游戏');
    if (outcome?.reason === 'quota') assert.match(h.notices[0].options.detail, /空间不足/);
    h.dismiss();
    await flushTick();
    assert.equal(h.calls.some(call => call[0] === 'quit'), false);
    win.emit('close', event);
    await flushTick();
    assert.equal(calls, 2);
    assert.equal(h.calls.filter(call => call[0] === 'quit').length, 1);
  });
}

test('retry saves once and a known no-op may exit without a second prompt', async () => {
  const h = harness(); h.run();
  let calls = 0;
  const win = h.window({ flush: async () => ++calls === 1 ? { status: 'blocked', reason: 'performance' }
    : { status: 'skipped', reason: 'title' } });
  win.emit('close', { preventDefault() {} });
  await flushTick();
  assert.equal(h.notices[0].options.buttons[1], '重试保存');
  h.dismiss(1);
  await flushTick();
  assert.equal(calls, 2);
  assert.equal(h.notices.length, 1);
  assert.equal(h.calls.filter(call => call[0] === 'quit').length, 1);
});

test('rejecting an exit leaves upstream shortcuts and services registered until quit is confirmed', async () => {
  let stopped = 0;
  const h = harness({ load(app) { app.on('before-quit', () => { stopped++; }); } });
  h.run();
  h.window({ flush: async () => ({ status: 'failed', reason: 'write' }) });
  const event = { preventDefault() {} };
  h.app.emit('before-quit', event);
  await new Promise(resolve => setImmediate(resolve));
  h.dismiss(0);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(stopped, 0);
  h.app.emit('before-quit', event);
  await new Promise(resolve => setImmediate(resolve));
  h.dismiss(2);
  await new Promise(resolve => setImmediate(resolve));
  h.app.emit('before-quit', event);
  assert.equal(stopped, 1);
});

test('stale close reply after navigation cannot close a new page', async () => {
  const h = harness(); h.run();
  let complete;
  const win = h.window({ flush: () => new Promise(resolve => { complete = resolve; }) });
  win.emit('close', { preventDefault() {} });
  win.webContents.emit('did-start-navigation', {}, 'file:///reloaded', false, true);
  complete({ status: 'saved' });
  await flushTick();
  assert.equal(h.calls.some(call => call[0] === 'quit'), false);
  assert.equal(h.notices.length, 0);
  assert.equal(win.webContents.listenerCount('did-start-navigation'), 0);
});

for (const alreadyGone of [false, true]) {
  test('renderer failure interrupts exit, discloses uncertainty and requires acknowledgement (already gone: ' + alreadyGone + ')', async () => {
    const h = harness(); h.run();
    let complete;
    const win = h.window({ flush: () => new Promise(resolve => { complete = resolve; }) });
    win.webContents.isCrashed = () => alreadyGone;
    win.emit('close', { preventDefault() {} });
    if (!alreadyGone) {
      win.webContents.emit('render-process-gone');
      complete({ status: 'saved' });
    } else assert.equal(complete, undefined);
    await flushTick();
    assert.equal(h.calls.some(call => call[0] === 'quit'), false);
    assert.equal(h.notices.length, 1);
    assert.match(h.notices[0].options.detail, /停止响应/);
    assert.equal(h.notices[0].options.buttons.join(''), '关闭游戏窗口');
    h.dismiss(); await flushTick();
    assert.equal(h.calls.filter(call => call[0] === 'quit').length, 1);
    assert.equal(win.webContents.listenerCount('render-process-gone'), 0);
  });
}

test('a late save response after returning on timeout never exits or confirms the next attempt', async () => {
  let expire;
  const h = harness({ setDeadline: callback => { expire = callback; }, clearDeadline: () => {} }); h.run();
  const scripts = [];
  let complete;
  const win = h.window({ flush: async script => {
    scripts.push(script);
    if (scripts.length === 1) return new Promise(resolve => { complete = resolve; });
    return { status: 'saved' };
  } });
  win.emit('close', { preventDefault() {} });
  expire(); await flushTick();
  h.dismiss(); await flushTick();
  assert.equal(scripts.at(-1), 'window.__makenovelCancelProgressClose?.(1)');
  complete({status:'saved'}); await flushTick();
  assert.equal(h.calls.some(call => call[0] === 'quit'), false);
  win.emit('close', { preventDefault() {} });
  await flushTick();
  assert.equal(scripts.at(-1), 'window.__makenovelFlushPlayerProgress?.(2)');
  assert.equal(h.calls.filter(call => call[0] === 'quit').length, 1);
});

test('a directory junction launch presents the same physical package identity', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'makenovel-shell-alias-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const real = path.join(root, '真实目录'), alias = path.join(root, '作品链接');
  await fs.mkdir(real);
  await fs.writeFile(path.join(real, 'app.asar'), 'player package');
  await fs.symlink(real, alias, process.platform === 'win32' ? 'junction' : 'dir');

  const primary = harness({ appPath: path.join(alias, 'app.asar') });
  const secondary = harness({ locked: false, appPath: path.join(real, 'app.asar') });
  primary.run();
  secondary.run();
  primary.window({ minimized: true });
  assert.equal(primary.calls[0][1].packagePath, secondary.calls[0][1].packagePath);
  primary.launchAgain(secondary.calls[0][1]);
  assert.deepEqual(primary.calls.slice(3).map(call => call[0]), ['restore', 'show', 'focus']);
  assert.equal(primary.notices.length, 0);
});

test('a different package sharing the profile focuses the original and explains the conflict once', async () => {
  const h = harness(); h.run(); const win = h.window();
  const other = { makenovelPlayerGuard: 1, packagePath: path.resolve('different-package/resources/app.asar') };
  h.launchAgain(other); h.launchAgain(other);
  assert.equal(h.notices.length, 1);
  assert.equal(h.notices[0].window, win);
  assert.match(h.notices[0].options.detail, /先正常退出当前游戏/);
  assert.equal(h.calls.filter(call => call[0] === 'upstream').length, 1);
  h.dismiss(); await new Promise(resolve => setImmediate(resolve));
  h.launchAgain(other); assert.equal(h.notices.length, 2);
});

test('the first game frame fits the work area after the menu is hidden, without refitting on later loads', () => {
  for (const [workArea, bounds, expected] of [
    [{ x: 0, y: 0, width: 1280, height: 764 }, { x: 0, y: 0, width: 1281, height: 785 }, { x: 0, y: 0, width: 1280, height: 764 }],
    [{ x: 0, y: 0, width: 1463, height: 874 }, { x: 0, y: 0, width: 1464, height: 896 }, { x: 0, y: 0, width: 1463, height: 874 }],
    [{ x: -1500, y: 32, width: 1500, height: 950 }, { x: -1200, y: -80, width: 1280, height: 720 },
      { x: -1280, y: 32, width: 1280, height: 720 }],
  ]) {
    const h = harness({ workArea }); h.run();
    const win = h.window({ bounds });
    win.emit('ready-to-show');
    win.emit('did-finish-load');
    win.emit('ready-to-show');
    assert.deepEqual(h.calls.filter(([name]) => name === 'bounds'), [['bounds', expected]]);
  }
});

test('startup keeps intentional window states, a fitting window and an unavailable display unchanged', () => {
  for (const state of [{ fullScreen: true }, { maximized: true }, { minimized: true }, { destroyed: true }]) {
    const h = harness({ workArea: { x: 0, y: 0, width: 1280, height: 764 } }); h.run();
    h.window(state).emit('ready-to-show');
    assert(!h.calls.some(([name]) => name === 'bounds'));
  }
  for (const workArea of [undefined, { x: 0, y: 0, width: 0, height: 0 }]) {
    const h = harness({ workArea }); h.run();
    h.window().emit('ready-to-show');
    assert(!h.calls.some(([name]) => name === 'bounds'));
  }
});

test('second launch before ready/window creation is retained until the real window is shown', async () => {
  const h = harness(); h.run(); h.launchAgain(); h.ready(); await Promise.resolve();
  assert.equal(h.calls.some(call => call[0] === 'focus'), false);
  const win = h.window(); win.emit('ready-to-show'); win.webContents.emit('did-finish-load');
  assert.deepEqual(h.calls.slice(3).map(call => call[0]), ['show', 'focus']);
});

test('a pending conflict survives startup and destroyed windows are not activated', () => {
  const h = harness(); h.run(); h.window({ destroyed: true }); h.launchAgain(null);
  assert.equal(h.notices.length, 0);
  const win = h.window(); win.webContents.emit('did-finish-load');
  assert.equal(h.notices.length, 1); assert.equal(h.notices[0].window, win);
});

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'makenovel-player-shell-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const shellSourceRoot = path.join(root, 'source');
  const shellAppRoot = path.join(root, 'cache');
  await fs.mkdir(shellSourceRoot); await fs.mkdir(shellAppRoot);
  const manifest = { name: 'webgal-electron-project', version: '1.0.0', main: 'main.js', dependencies: { example: '1' } };
  for (const folder of [shellSourceRoot, shellAppRoot]) {
    await fs.writeFile(path.join(folder, 'main.js'), 'original main\r\n');
    await fs.writeFile(path.join(folder, 'preload.js'), 'original preload\r\n');
    await fs.writeFile(path.join(folder, 'package.json'), JSON.stringify(folder === shellSourceRoot
      ? { ...manifest, build: { productName: 'WebGAL' }, scripts: { build: 'builder' }, devDependencies: { builder: '1' } }
      : manifest));
  }
  const plan = () => adapter.preparePlayerShellAdapter({ shellSourceRoot, shellAppRoot });
  const copy = async name => { const destination = path.join(root, name); await fs.cp(shellAppRoot, destination, { recursive: true }); return destination; };
  return { root, shellSourceRoot, shellAppRoot, manifest, plan, copy };
}

test('adapter keeps source/cache/upstream bytes and changes only the copied package entry', async t => {
  const f = await fixture(t); const plan = await f.plan(); const copy = await f.copy('cli');
  await adapter.applyPlayerShellAdapter(copy, plan);
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(copy, 'package.json'), 'utf8')), { ...f.manifest, main: adapter.ENTRY });
  for (const name of ['main.js', 'preload.js']) assert.deepEqual(await fs.readFile(path.join(copy, name)), await fs.readFile(path.join(f.shellSourceRoot, name)));
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(f.shellAppRoot, 'package.json'), 'utf8')), f.manifest);
  const receipt = JSON.parse(await fs.readFile(path.join(copy, adapter.RECEIPT), 'utf8'));
  assert.equal(receipt.guard.sha256, digest(guardSource));
  assert.equal(receipt.close.sha256, digest(closeSource));
  assert.equal(receipt.adaptedPackageSha256, digest(await fs.readFile(path.join(copy, 'package.json'))));
  await adapter.assertPlayerShellAdapterSourcesUnchanged(plan);
});

test('adapter refuses the original cache and rejects an already adapted copy', async t => {
  const f = await fixture(t); const plan = await f.plan();
  await assert.rejects(adapter.applyPlayerShellAdapter(f.shellAppRoot, plan), /Never adapt the original/);
  const copy = await f.copy('once'); await adapter.applyPlayerShellAdapter(copy, plan);
  const before = await fs.readFile(path.join(copy, 'package.json'));
  await assert.rejects(adapter.applyPlayerShellAdapter(copy, plan), /copy changed|already exists/);
  assert.deepEqual(await fs.readFile(path.join(copy, 'package.json')), before);
});

test('name, unexpected productName and dependency drift in the cached package fail closed', async t => {
  const f = await fixture(t);
  for (const change of [{ name: 'new-profile' }, { productName: 'new-profile' }, { dependencies: {} }, { main: 'unreviewed.js' }]) {
    await fs.writeFile(path.join(f.shellAppRoot, 'package.json'), JSON.stringify({ ...f.manifest, ...change }));
    await assert.rejects(f.plan(), /package.json differs/);
  }
});

test('source drift after planning prevents any adapter writes', async t => {
  const f = await fixture(t); const plan = await f.plan(); const copy = await f.copy('copy');
  await fs.appendFile(path.join(f.shellSourceRoot, 'main.js'), 'changed');
  await assert.rejects(adapter.applyPlayerShellAdapter(copy, plan), /adapter source changed/);
  await assert.rejects(fs.access(path.join(copy, adapter.ENTRY)), { code: 'ENOENT' });
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(copy, 'package.json'), 'utf8')), f.manifest);
});

test('CLI and Studio adapters produce identical files and Studio records source/generated provenance', async t => {
  const f = await fixture(t); const plan = await f.plan(); const cli = await f.copy('cli');
  await adapter.applyPlayerShellAdapter(cli, plan);
  const outputRoot = path.join(f.root, 'studio');
  const packagedBackend = path.join(outputRoot, 'resources/services/terre');
  const studio = path.join(packagedBackend, 'assets/templates/WebGAL_Electron_Template/resources/app');
  await fs.cp(f.shellAppRoot, studio, { recursive: true });
  const sources = new Map(); const generated = {};
  await adaptPackagedPlayerShell({ outputRoot, packagedBackend, plan, sources, generated });
  for (const name of Object.keys(plan.expectedHashes)) assert.deepEqual(await fs.readFile(path.join(cli, name)), await fs.readFile(path.join(studio, name)));
  assert.equal(sources.get(path.join(directory, adapter.ENTRY)), digest(guardSource));
  assert.deepEqual(Object.keys(plan.receipt.help).sort(),
    ['help-window.cjs', ...handbook.HELP_FILES.map(name => 'help/' + name)].sort());
  assert.deepEqual(Object.keys(plan.receipt.checks).sort(), ['asset-check-preload.cjs', 'asset-check.cjs']);
  for (const [name, record] of Object.entries(plan.receipt.checks)) {
    assert.equal(record.sha256, digest(await fs.readFile(path.join(directory, name))));
    assert.equal(record.source, 'integrations/player-shell/' + name);
    assert.equal(sources.get(path.join(directory, name)), record.sha256);
  }
  assert.equal(Object.keys(generated).length, 6 + Object.keys(plan.receipt.help).length);
  for (const [name, item] of Object.entries(generated)) assert.equal(item.sha256, digest(await fs.readFile(path.join(outputRoot, name))));
});

test('the current pinned electron-builder cache satisfies the exact adapter provenance checks', async () => {
  const plan = await adapter.preparePlayerShellAdapter({
    shellSourceRoot: path.join(repo, 'vendor/WebGAL_Terre/packages/WebGAL-electron'),
    shellAppRoot: path.join(repo, '.scratch/windows-export/upstream-shell/build/win-unpacked/resources/app'),
  });
  assert.equal(plan.receipt.originalEntry, 'main.js');
  assert.equal(JSON.parse(plan.files['package.json']).name, 'webgal-electron-project');
});

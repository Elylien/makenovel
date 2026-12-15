import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { EventEmitter } from 'node:events';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import adapter from './prepare-shell.cjs';
import { adaptPackagedPlayerShell } from '../../scripts/desktop/package-desktop.mjs';

const directory = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(directory, '../..');
const guardSource = await fs.readFile(path.join(directory, adapter.ENTRY), 'utf8');
const digest = value => createHash('sha256').update(value).digest('hex');

function harness({ locked = true, load = () => {}, lockError, appPath = path.resolve('first-package/resources/app.asar'),
  setDeadline = setTimeout, clearDeadline = clearTimeout } = {}) {
  const app = new EventEmitter();
  const calls = [];
  const windows = [];
  let ready;
  const readyPromise = new Promise(resolve => { ready = resolve; });
  Object.assign(app, {
    getAppPath: () => appPath,
    requestSingleInstanceLock(data) { calls.push(['lock', data]); if (lockError) throw lockError; return locked; },
    quit() { calls.push(['quit']); },
    whenReady() { calls.push(['whenReady']); return readyPromise; },
  });
  const notices = [];
  let dismiss;
  const dialog = { showMessageBox(window, options) {
    notices.push({ window, options });
    return new Promise(resolve => { dismiss = resolve; });
  } };
  const context = vm.createContext({ process: { platform: process.platform }, setTimeout: setDeadline, clearTimeout: clearDeadline, require(name) {
    if (name === 'electron') return { app, dialog, BrowserWindow: { getAllWindows: () => windows } };
    if (name === 'node:path') return path;
    if (name === 'node:fs') return fsSync;
    if (name === './main.js') { calls.push(['upstream']); load(app); return {}; }
    throw new Error(`Unexpected import: ${name}`);
  } });
  const run = () => vm.runInContext(guardSource, context, { filename: adapter.ENTRY });
  const launchAgain = (data = { makenovelPlayerGuard: 1, packagePath: app.getAppPath() }) => app.emit('second-instance', {}, [], '', data);
  function window({ minimized = false, destroyed = false, flush = async () => {} } = {}) {
    const win = Object.assign(new EventEmitter(), {
      webContents: Object.assign(new EventEmitter(), { executeJavaScript: flush }), isDestroyed: () => destroyed,
      isMinimized: () => minimized,
      restore() { calls.push(['restore']); minimized = false; },
      show() { calls.push(['show']); }, focus() { calls.push(['focus']); },
    });
    windows.push(win); app.emit('browser-window-created', {}, win); return win;
  }
  return { run, app, calls, notices, launchAgain, window, ready, dismiss: () => dismiss?.() };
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
  assert.deepEqual(scripts, ['window.__makenovelFlushPlayerProgress?.()']);
  assert.equal(h.calls.filter(call => call[0] === 'quit').length, 0);
  complete();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.calls.filter(call => call[0] === 'quit').length, 1);
  h.app.emit('before-quit', event);
  win.emit('close', event);
  assert.equal(prevented, 2);
});

test('a player whose renderer does not answer can still exit when the save deadline ends', async () => {
  let expire;
  const h = harness({ setDeadline: callback => { expire = callback; }, clearDeadline: () => {} });
  h.run();
  h.window({ flush: () => new Promise(() => {}) });
  let prevented = false;
  h.app.emit('before-quit', { preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  expire();
  await new Promise(resolve => setImmediate(resolve));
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
  assert.equal(Object.keys(generated).length, 3);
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

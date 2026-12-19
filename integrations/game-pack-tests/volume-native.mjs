/** Optional Windows measurement. Synthetic local fixture and disposable profiles only. */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { MANIFEST_PATH, REPO_ROOT, sealGame } from '../game-manifest/manifest.mjs';
import { writePack } from '../game-manifest/pack-writer.mjs';

const [size, player, ...extra] = process.argv.slice(2);
const rapid = extra.length === 1 && extra[0] === '--rapid';
if (!['small', 'large'].includes(size) || !player || (extra.length && !rapid) || process.platform !== 'win32') {
  throw new Error('Expected small|large <Player folder> [--rapid] on Windows');
}
const { _electron } = createRequire(import.meta.url)(process.env.MAKENOVEL_PLAYWRIGHT_CORE || 'playwright-core');
const root = path.join(REPO_ROOT, '.scratch/game-volume');
await fs.mkdir(root, { recursive: true });
const run = await fs.mkdtemp(path.join(root, size + '-'));
console.log(run);
const file = name => path.join(run, name);
const entry = path.resolve(player, 'MakeNovel Player.exe');
await fs.access(entry);
const pack = file('volume.mnpkg');
const env = { ...process.env, APPDATA: file('roaming'), LOCALAPPDATA: file('local') };
for (const key of ['ELECTRON_RUN_AS_NODE', 'NODE_OPTIONS', 'MAKENOVEL_REPO_ROOT', 'MAKENOVEL_NODE_PATH']) delete env[key];
for (const dir of [env.APPDATA, env.LOCALAPPDATA]) await fs.mkdir(dir);
const samples = 3;
const stride = rapid ? 8 : 1;
const line = n => 'VOLUME_' + (rapid ? String(n).padStart(3, '0') : n);
const result = {
  run, size, samples, stride, started: new Date().toISOString(), player: entry,
  machine: { os: os.version(), release: os.release(), arch: os.arch(), cpu: os.cpus()[0].model,
    ram: os.totalmem(), node: process.version },
  sessions: [], errors: [], external: [],
};
const ms = elapsed => Math.round(elapsed * 10) / 10;

// Valid, silent, never-played stereo PCM. Changing the inventory must not
// change the rendered scene or the player's input sequence.
function silence() {
  const data = Buffer.alloc(16 * 1024 * 1024);
  data.write('RIFF');
  data.writeUInt32LE(data.length - 8, 4);
  data.write('WAVEfmt ', 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(2, 22);
  data.writeUInt32LE(48000, 24);
  data.writeUInt32LE(192000, 28);
  data.writeUInt16LE(4, 32);
  data.writeUInt16LE(16, 34);
  data.write('data', 36);
  data.writeUInt32LE(data.length - 44, 40);
  return data;
}

async function prepare() {
  const gameRoot = file('story');
  const item = name => path.join(gameRoot, 'game', name);
  for (const dir of ['scene', 'background', 'bgm']) await fs.mkdir(item(dir), { recursive: true });
  const image = path.join(REPO_ROOT, 'desktop/tests/fixtures/display-p3.png');
  await fs.copyFile(image, item('background/title.png'));
  await fs.writeFile(item('config.txt'), [
    'Game_name:素材容量测试;', 'Game_key:volume-test;', 'Title_img:title.png;',
    'Default_Language:zh_CN;', 'Enable_Continue:true;', 'Enable_flowchart:false;', '',
  ].join('\n'));
  const scene = Array.from({ length: samples * stride + 1 }, (_, i) => 'A:' + line(i) + ';');
  await fs.writeFile(item('scene/start.txt'), [...scene, 'end;', ''].join('\n'));
  if (size === 'large') {
    const wav = silence();
    for (let i = 0; i < 8; ++i) await fs.writeFile(item('bgm/' + i + '.wav'), wav);
    for (let i = 0; i < 256; ++i) await fs.copyFile(image, item('background/' + i + '.png'));
  }
  const { manifest } = await sealGame(gameRoot, { init: true, backupRoot: file('backup') });
  const summary = await writePack({ gameRoot, output: pack, expectedHash: manifest.manifestHash });
  assert.equal(summary.manifestHash, manifest.manifestHash);
  const stats = manifest.files.map(row => row.size);
  const lengths = Object.fromEntries(manifest.files.map(row => [row.path, row.size]));
  lengths[MANIFEST_PATH] = (await fs.stat(path.join(gameRoot, MANIFEST_PATH))).size;
  result.fixture = { manifestHash: manifest.manifestHash, entries: stats.length, bytes: stats.reduce((a,b) => a+b, 0),
    largest: Math.max(...stats), manifestBytes: lengths[MANIFEST_PATH], packBytes: (await fs.stat(pack)).size };
  console.log(result.fixture);
  const { stdout, stderr } = await promisify(execFile)('pwsh', ['-NoLogo', '-NoProfile', '-File',
    'scripts/Export-Game.ps1', '-GamePath', gameRoot, '-OutputName', 'Volume ' + path.basename(run)],
  { cwd: REPO_ROOT, windowsHide: true, maxBuffer: 1024 * 1024 * 8 });
  await fs.writeFile(file('export.log'), stdout + stderr);
  const paths = stdout.split(/\r?\n/).filter(s => s.startsWith('Exported to: '));
  assert.equal(paths.length, 1);
  const game = path.resolve(paths[0].slice('Exported to: '.length));
  assert.equal(path.dirname(game), path.join(REPO_ROOT, '.local/exports'));
  assert(path.basename(game).startsWith('Volume ' + path.basename(run) + ' '));
  result.standalone = path.join(game, 'WebGAL.exe');
  return lengths;
}

// Stage changes can start automatic checkpoints. Track their traffic before
// pressing Quick Save or closing. A fixed delay mixes those reads into the
// manual operation on larger standalone exports. Do not pause any writers.
async function observeRequests(page, lengths) {
  await page.evaluate(() => {
    const base = new URL('game/', location.href).href;
    const fetch = window.fetch;
    const state = window.volumeTraffic = { paths: [], pending: 0, last: 0 };
    window.fetch = function (url, ...options) {
      const href = new URL(url instanceof Request ? url.url : url, location.href).href;
      const response = fetch.call(this, url, ...options);
      if (href.startsWith(base)) {
        state.paths.push('game/' + decodeURIComponent(href.slice(base.length)));
        state.pending++;
        const done = () => { state.pending--; state.last = performance.now(); };
        response.then(done, done);
      }
      return response;
    };
  });
  return async () => {
    const start = performance.now();
    // Cover a complete one-second auto-save throttle interval.
    await page.evaluate(() => { window.volumeTraffic.last = performance.now(); });
    await page.waitForFunction(() => !window.volumeTraffic.pending &&
      performance.now() - window.volumeTraffic.last >= 1500, null, { timeout: 60000 });
    const paths = await page.evaluate(() => window.volumeTraffic.paths.splice(0));
    const known = paths.filter(name => Object.hasOwn(lengths, name));
    return { waitMs: ms(performance.now() - start), reads: known.length, other: paths.length - known.length,
      bytes: known.reduce((sum, name) => sum + lengths[name], 0) };
  };
}

// Record actual reads of the disposable ASAR by the main process. The hook
// forwards each call unchanged. It runs only in this test's standalone app.
async function observeHostReads(app) {
  await app.evaluate(({ app }) => {
    const load = typeof require === 'function' ? require : process.mainModule.require.bind(process.mainModule);
    const fs = load('node:fs/promises');
    const path = load('node:path');
    const root = path.join(app.getAppPath(), 'public', 'game') + path.sep;
    const paths = globalThis.volumeHostReads = [];
    const readFile = fs.readFile;
    fs.readFile = function (file, ...args) {
      if (typeof file === 'string' && file.startsWith(root)) paths.push('game/' + file.slice(root.length).split(path.sep).join('/'));
      return readFile.call(this, file, ...args);
    };
  });
  return () => app.evaluate(() => globalThis.volumeHostReads.splice(0));
}

// Capture time in the renderer from the real quick-save click until the
// original IndexedDB transaction commits. Observe file requests without
// altering responses or bypassing the host's integrity checks.
async function quickSave(page, lengths, hostReads, settle) {
  const button = page.getByText(/^(快速保存|快速存档|Quick Save)$/i).first();
  await button.hover();
  const hover = await settle();
  assert.equal(hover.reads, 0, 'Moving over Quick Save started a game file verification');
  await button.evaluate(node => {
    const put = IDBObjectStore.prototype.put;
    const measure = window.volumeSample = {};
    node.addEventListener('click', () => {
      measure.start = performance.now();
      measure.offset = window.volumeTraffic.paths.length;
    }, { capture: true, once: true });
    IDBObjectStore.prototype.put = function (...args) {
      const request = put.apply(this, args);
      if (String(args[1]).endsWith('-saves0')) {
        this.transaction.addEventListener('complete', () => {
          measure.elapsed = performance.now() - measure.start;
          measure.requests = window.volumeTraffic.paths.splice(measure.offset);
          IDBObjectStore.prototype.put = put;
        }, { once: true });
      }
      return request;
    };
  });
  await hostReads?.();
  await button.click();
  await page.waitForFunction(() => Number.isFinite(window.volumeSample.elapsed), null, { timeout: 60000 });
  const { requests, elapsed } = await page.evaluate(() => window.volumeSample);
  const native = await hostReads?.() ?? [];
  const expected = Object.keys(lengths).filter(name => !/^game\/(?:bgm|background)\//.test(name));
  // Both hosts read the manifest again after checking the version.
  assert.deepEqual(requests.slice().sort(), [...expected, MANIFEST_PATH].sort());
  if (hostReads) assert.deepEqual(native.slice().sort(), Object.keys(lengths).sort(), 'Incomplete standalone file verification');
  const after = await settle();
  assert.equal(after.reads, 0, 'Click feedback triggered another game file verification');
  return { ms: ms(elapsed), reads: requests.length, bytes: requests.reduce((sum,name) => sum + lengths[name], 0),
    nativeReads: native.length, nativeBytes: native.reduce((sum, name) => sum + lengths[name], 0),
    hoverReads: hover.reads, afterReads: after.reads };
}

async function verifySlot(page, suffix, marker) {
  const found = await page.evaluate(async ({ suffix, marker }) => {
    const read = req => new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const db = await read(indexedDB.open('localforage'));
    try {
      const store = () => db.transaction('keyvaluepairs').objectStore('keyvaluepairs');
      const key = (await read(store().getAllKeys())).find(name => String(name).endsWith(suffix));
      const value = key && await read(store().get(key));
      if (!value?.nowStageState?.showText?.includes(marker)) return null;
      const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value)));
      return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join('');
    } finally { db.close(); }
  }, { suffix, marker });
  assert(found, suffix + ' did not restore ' + marker);
  return found;
}

// Outside the timing samples, alter one returned audio byte in this disposable
// process. Do not touch the ASAR, the on-disk story or a real player's data.
async function checkChangedAsset(app, page, lengths, hostReads, settle, previous, current) {
  const asset = 'game/bgm/0.wav';
  const before = await verifySlot(page, '-saves0', previous);
  await hostReads();
  await app.evaluate(({ app }, asset) => {
    const load = typeof require === 'function' ? require : process.mainModule.require.bind(process.mainModule);
    const fs = load('node:fs/promises');
    const filename = load('node:path').join(app.getAppPath(), 'public', asset);
    const original = fs.readFile;
    globalThis.restoreVolumeRead = () => { fs.readFile = original; };
    fs.readFile = async function (file, ...args) {
      const originalBytes = await original.call(this, file, ...args);
      if (file !== filename) return originalBytes;
      const changed = Buffer.from(originalBytes);
      changed[changed.length - 1] ^= 1;
      return changed;
    };
  }, asset);
  const alert = page.locator('.makenovel-save-notice[role=alert]');
  try {
    await page.getByText(/^(快速保存|快速存档|Quick Save)$/i).first().click();
    await alert.waitFor({ timeout: 15000 });
    const warning = await alert.innerText();
    assert(warning.includes('作品内容已变化') && warning.includes(asset), warning);
    assert.equal(await verifySlot(page, '-saves0', previous), before, 'Damaged asset replaced the quick slot');
  } finally {
    await app.evaluate(() => { globalThis.restoreVolumeRead(); delete globalThis.restoreVolumeRead; });
  }
  await alert.getByRole('button').click();
  // The rejected operation read the initial manifest. Keep its traffic out
  // of the independent hover and retry samples.
  const rejected = await settle();
  assert.equal(rejected.reads, 1);
  assert.equal(rejected.bytes, lengths[MANIFEST_PATH]);
  const failedReads = await hostReads();
  assert(failedReads.includes(asset));
  assert.equal(failedReads.filter(name => name === MANIFEST_PATH).length, 1);
  const retry = await quickSave(page, lengths, hostReads, settle);
  assert.notEqual(await verifySlot(page, '-saves0', current), before);
  result.integrity = { asset, originalBytes: lengths[asset], changedBytes: 1,
    preserved: previous, restored: current, retryReads: retry.nativeReads };
}

async function exercise(packed, index, lengths) {
  const host = packed ? 'player' : 'standalone';
  const row = { host, index };
  result.sessions.push(row);
  const profile = file(host);
  const executablePath = packed ? entry : result.standalone;
  const start = performance.now();
  const app = await _electron.launch({ executablePath, cwd: path.dirname(executablePath), env, timeout: 60000,
    args: ['--user-data-dir=' + profile, '--proxy-server=http://127.0.0.1:9', ...(packed ? [pack] : [])] });
  try {
    const watch = page => {
      page.on('pageerror', e => result.errors.push(e.message));
      page.on('request', req => { if (/^https?:/.test(req.url())) result.external.push(new URL(req.url()).origin); });
    };
    app.on('window', watch);
    for (const page of app.windows()) watch(page);
    assert.equal(await app.evaluate(({ app }) => app.getPath('userData')), profile);
    const first = await app.firstWindow();
    const page = packed ? app.windows().find(p => p !== first) || await app.waitForEvent('window', { timeout: 60000 }) : first;
    const win = await app.browserWindow(page);
    page.setDefaultTimeout(45000);
    await page.waitForFunction(() => typeof window.__makenovelFlushPlayerProgress === 'function');
    assert.equal(new URL(page.url()).protocol, packed ? 'mnplay:' : 'file:');
    await page.locator('.html-body__title-enter').click();
    const choice = page.getByText(index ? /^(继续游戏|Continue)$/i : /^(开始游戏|Start Game)$/i).first().locator('..');
    await choice.click({ trial: true });
    row.titleMs = ms(performance.now() - start);
    const hash = await page.evaluate(async filename => (await (await fetch(filename)).json()).manifestHash, MANIFEST_PATH);
    assert.equal(hash, result.fixture.manifestHash);
    const settle = await observeRequests(page, lengths);
    const hostReads = packed ? null : await observeHostReads(app);
    assert.equal(await page.evaluate(() => typeof window.__makenovelCheckAssetsV1), packed ? 'undefined' : 'function');
    const marker = id => page.locator('#FullScreenClick').locator('..').getByText(line(id)).first();
    const enter = performance.now();
    await choice.click();
    const current = index * stride;
    await marker(current).waitFor();
    row.dialogueMs = ms(performance.now() - enter);
    row.restored = line(current);
    if (index > 0) {
      await verifySlot(page, '-saves0', line(current - stride));
      await verifySlot(page, '-saves-fast', line(current));
    }
    row.enterTraffic = await settle();
    row.window = await page.evaluate(() => ({ width: innerWidth, height: innerHeight, ratio: devicePixelRatio }));
    row.process = await app.evaluate(({ app }) => ({
      electron: process.versions.electron,
      workingSetKiB: app.getAppMetrics().reduce((sum, p) => sum + p.memory.workingSetSize, 0),
    }));
    if (index < samples) {
      row.quick = await quickSave(page, lengths, hostReads, settle);
      await verifySlot(page, '-saves0', line(current));
      row.advances = [];
      for (let next = current + 1; next <= current + stride; next++) {
        const advancing = performance.now();
        const target = marker(next);
        // A click can finish the current typewriter animation. Require the
        // next line on screen before counting the advance or issuing another.
        let clicks = 0;
        while (clicks < 4 && !await target.isVisible()) {
          await page.locator('#FullScreenClick').click({ position: { x: 300, y: 270 } });
          clicks++;
          await target.waitFor({ timeout: rapid ? 240 : 750 }).catch(error => {
            if (error.name !== 'TimeoutError') throw error;
          });
        }
        await target.waitFor({ timeout: 4000 });
        assert(clicks > 0, 'A line advanced without a player click');
        row.advances.push({ line: line(next), clicks, ms: ms(performance.now() - advancing) });
      }
      // Last rapid session races an actual native close against the latest
      // autosave. The next launch must restore this line and the earlier quick slot.
      row.closeImmediately = rapid && index === samples - 1;
      if (!row.closeImmediately) {
        row.advanceTraffic = await settle();
        if (hostReads) {
          const native = await hostReads();
          row.advanceTraffic.nativeReads = native.length;
          row.advanceTraffic.nativeBytes = native.reduce((sum, name) => sum + lengths[name], 0);
          row.advanceTraffic.nativeChecks = native.filter(name => name === MANIFEST_PATH).length;
        }
        if (rapid) await verifySlot(page, '-saves-fast', line(current + stride));
      }
    }
    if (!packed && index === samples && size === 'large' && !rapid) {
      await checkChangedAsset(app, page, lengths, hostReads, settle, line(current - stride), line(current));
    }
    const gone = page.waitForEvent('close', { timeout: 60000 });
    const finished = packed ? null : app.waitForEvent('close', { timeout: 70000 });
    const leaving = performance.now();
    await win.evaluate(w => { setTimeout(() => w.close(), 0); });
    await gone;
    row.closeMs = ms(performance.now() - leaving);
    if (packed) {
      await first.locator('#pick').waitFor();
      await app.close();
    } else await finished;
    console.log(host, index, row.titleMs, row.restored, row.quick ?? 'resume only', row.closeMs);
  } catch (error) {
    await app.evaluate(({ app }) => { setTimeout(() => app.exit(1), 0); }).catch(() => {});
    throw error;
  }
}

try {
  const lengths = await prepare();
  // Alternate which host goes first. Never share a save profile or foreground window.
  for (let i = 0; i <= samples; ++i) {
    for (const packed of i % 2 ? [false,true] : [true,false]) await exercise(packed, i, lengths);
  }
  assert.deepEqual(result.external, []);
  assert.deepEqual(result.errors, []);
  result.passed = true;
} catch (error) {
  result.failure = error.stack;
  throw error;
} finally {
  await fs.writeFile(file('result.json'), JSON.stringify(result, null, 2) + '\n');
}

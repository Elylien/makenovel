import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import assets from './asset-check.cjs';

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const preload = await fs.readFile(new URL('./asset-check-preload.cjs', import.meta.url), 'utf8');

async function fixture() {
  const base = fileURLToPath(new URL('../../.scratch/player-asset-check/', import.meta.url));
  await fs.mkdir(base, {recursive:true});
  const dir = await fs.mkdtemp(path.join(base, '游戏 #%20-'));
  const appRoot = path.join(dir, 'resources/app.asar');
  const root = path.join(appRoot, 'public');
  const list = path.join(root, 'game/makenovel-manifest.json');
  const save = files => fs.writeFile(list, JSON.stringify({ schemaVersion:1, files }));
  const files = [];
  for (const [name, value] of [['game/config.txt', 'abc'], ['game/bgm/测试 #%.wav', 'xyz'], ['game/empty.bin', '']]) {
    const dest = path.join(root, name);
    await fs.mkdir(path.dirname(dest), {recursive:true});
    await fs.writeFile(dest, value);
    files.push({ path:name, size:Buffer.byteLength(value), sha256:sha256(value) });
  }
  await save(files);
  const fingerprint = sha256(JSON.stringify(files.map(item => [item.path, item.size, item.sha256])));
  return {dir, appRoot, root, list, save, files, fingerprint};
}

test('fresh bytes on every call, no path or content in the response, missing and changed entries are identified', async () => {
  const f = await fixture();
  assert.deepEqual(await assets.checkAssets(f.root), {digest:f.fingerprint,failed:-1});
  const song = path.join(f.root, f.files[1].path);
  await fs.writeFile(song,'xyZ');
  assert.deepEqual(await assets.checkAssets(f.root), {digest:f.fingerprint,failed:1});
  await fs.writeFile(song,'xyz');
  assert.deepEqual(await assets.checkAssets(f.root), {digest:f.fingerprint,failed:-1});
  await fs.writeFile(song,'x');
  assert.deepEqual(await assets.checkAssets(f.root), {digest:f.fingerprint,failed:1});
  await fs.writeFile(song,'xyz');
  await f.save([...f.files, {...f.files[0], path:'game/absent'}]);
  const missing = await assets.checkAssets(f.root);
  assert.equal(missing.failed, 3);
  assert.notEqual(missing.digest, f.fingerprint);
});

test('inventory never selects outside the game or reads oversized entries on the native path', async () => {
  const f = await fixture();
  for (const name of [null,'../secret','game/../secret','game//double','game/./file','game/C:/x',
    'game/..\\other','game/con.txt','game/dir /file','game/stream:x','game/makenovel-manifest.json']) {
    await f.save([{...f.files[0],path:name}]);
    assert.equal(await assets.checkAssets(f.root),null);
  }
  for (const patch of [{ size:-1 }, { size:0.1 }, {sha256:'invalid'}]) {
    await f.save([{...f.files[0],...patch}]);
    assert.equal(await assets.checkAssets(f.root),null);
  }
  await f.save([...f.files,{...f.files[0],path:'game/large',size:16*1024*1024 + 1}]);
  assert.deepEqual(await assets.checkAssets(f.root), {digest:f.fingerprint,failed:-1});
});

test('IPC is scoped to this game window and main frame, no arguments, no stale or shared result', async () => {
  const f = await fixture();
  let preloads, invoke;
  const session = { getPreloads: () => ['existing'], setPreloads: value => {preloads = value;} };
  const ipcMain = {handle(name,handler) { assert.equal(name,'makenovel:check-assets-v1'); invoke = handler; }};
  const entry = { url:pathToFileURL(path.join(f.root, 'index.html')).href };
  const sender = { mainFrame:entry, session };
  const event = { sender, senderFrame:entry };
  const register = appRoot => assets.registerAssetCheck({ appRoot, ipcMain, session, owns:current => current === sender });
  register(f.dir);
  assert.equal(invoke,undefined);
  register(f.appRoot);
  assert.deepEqual(preloads,['existing',path.join(f.appRoot,'asset-check-preload.cjs')]);
  assert.equal(await invoke(event,'anything'),null);
  assert.equal(await invoke({...event,sender:{...sender}}),null);
  assert.equal(await invoke({...event,senderFrame:{...entry}}),null);
  sender.session = {};
  assert.equal(await invoke(event),null);
  sender.session = session;
  const url = entry.url;
  for (const other of ['about:blank','https://example.invalid/',new URL('../help/index.html',url).href]) {
    entry.url = other;
    assert.equal(await invoke(event),null);
  }
  entry.url = url;
  const current = invoke(event);
  assert.equal(await invoke(event),null);
  assert.deepEqual(await current, {digest:f.fingerprint,failed:-1});
  await fs.writeFile(f.list,'{');
  assert.equal(await invoke(event),null);
  await f.save(f.files);
  await fs.writeFile(path.join(f.root,'game/config.txt'),'def');
  assert.deepEqual(await invoke(event), {digest:f.fingerprint,failed:0});
});

function setupPreload(invoke) {
  let check;
  const timers = new Map();
  vm.runInNewContext(preload, {
    location: new URL('file:///test/app.asar/public/index.html'),
    process: { isMainFrame: true },
    require(name) {
      assert.equal(name, 'electron');
      return {
        contextBridge: { exposeInMainWorld(key, handler) { check = handler; } },
        ipcRenderer: { invoke },
      };
    },
    setTimeout(fn, ms) { timers.set(fn, ms); return fn; },
    clearTimeout(fn) { timers.delete(fn); },
  });
  return { check, timers };
}

test('a close during autosave gets its own fresh verification after the active read', async () => {
  const f = await fixture();
  const started = Promise.withResolvers();
  const release = Promise.withResolvers();
  let attempts = 0;
  const { check, timers } = setupPreload(async () => {
    const first = ++attempts === 1;
    const proof = await assets.checkAssets(f.root);
    if (first) {
      started.resolve();
      await release.promise;
    }
    return proof;
  });
  const autosave = check();
  await started.promise;
  const closing = check();
  assert.equal(attempts, 1);
  assert.equal(await check(), null, 'excess requests use the complete page check');
  await fs.writeFile(path.join(f.root, f.files[1].path), 'xYz');
  release.resolve();
  assert.deepEqual(await autosave, { digest: f.fingerprint, failed: -1 });
  assert.deepEqual(await closing, { digest: f.fingerprint, failed: 1 });
  assert.equal(attempts, 2);
  assert.equal(timers.size, 0);
});

test('an IPC rejection releases the next check without reusing the failed read', async () => {
  const gate = Promise.withResolvers();
  let calls = 0;
  const { check, timers } = setupPreload(async () => ++calls === 1 ? gate.promise : 'fresh');
  const earlier = check();
  const later = check();
  assert.equal(calls, 1);
  gate.reject(new Error('stopped'));
  await assert.rejects(earlier, /stopped/);
  assert.equal(await later, 'fresh');
  assert.equal(calls, 2);
  assert.equal(timers.size, 0);
});

test('a slow host cannot strand waiting requests or start a late check after fallback', async () => {
  const gate = Promise.withResolvers();
  let calls = 0;
  const { check, timers } = setupPreload(async () => ++calls === 1 ? gate.promise : 'new');
  const inFlight = check();
  const waiting = check();
  assert.equal(calls, 1);
  assert.equal(timers.size, 1);
  const [[expire, ms]] = timers;
  assert.equal(ms, 500);
  timers.delete(expire);
  expire();
  assert.equal(await waiting, null);
  gate.resolve('done');
  assert.equal(await inFlight, 'done');
  assert.equal(calls, 1);
  assert.equal(await check(), 'new');
  assert.equal(timers.size, 0);
});

test('supplemental preload only offers a no-argument check on the game page', async () => {
  for (const [route, frame, allowed] of [
    ['file:///x/app.asar/public/index.html',true,true],
    ['file:///x/app.asar/public/index.html',false,false],
    ['file:///x/app.asar/help/index.html',true,false],
    ['https://example.invalid/app.asar/public/index.html',true,false],
  ]) {
    let api;
    const calls = [];
    vm.runInNewContext(preload,{
      location: new URL(route), process:{isMainFrame:frame},
      require(name) {
        assert.equal(name,'electron');
        return {
          contextBridge:{exposeInMainWorld(key,value){assert.equal(key,'__makenovelCheckAssetsV1');api = value;}},
          ipcRenderer:{invoke(...args){calls.push(args);return Promise.resolve(null);}},
        };
      },
    });
    assert.equal(!!api,allowed);
    if (allowed) {
      await api('ignored');
      assert.deepEqual(calls,[['makenovel:check-assets-v1']]);
    }
  }
});

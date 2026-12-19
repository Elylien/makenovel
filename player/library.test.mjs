import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createLibrary, packageArgument } from './library.mjs';
import { createGameProtocol, protectSession, rangeOf } from './protocol.mjs';

const summary = { title: '风铃', description: '傍晚', bytes: 5, manifestHash: 'a'.repeat(64) };

test('fullscreen requires the current game window, its exact main document and a user request', () => {
  let check, request;
  const session = {
    setPermissionCheckHandler(fn) { check = fn; },
    setPermissionRequestHandler(fn) { request = fn; },
  };
  const protocol = createGameProtocol({ summary }, {});
  const details = { isMainFrame: true, requestingUrl: protocol.url };
  const contents = { isDestroyed: () => false, getURL: () => protocol.url };
  const win = { webContents: contents, isDestroyed: () => false };
  const ask = (permission = 'fullscreen', frame = details, sender = contents) => {
    const replies = [];
    request(sender, permission, result => replies.push(result), frame);
    assert.equal(replies.length, 1);
    return replies[0];
  };
  protectSession(session);
  assert.equal(ask(), false, 'shelf and help');
  let active = { protocol, win };
  protectSession(session, () => active);
  assert.equal(ask(), true);
  for (const name of ['automatic-fullscreen', 'media', 'geolocation', 'clipboard-read', 'notifications']) {
    assert.equal(check(contents, name, protocol.url, details), false);
    assert.equal(ask(name), false);
  }
  assert.equal(ask('fullscreen', null), false);
  assert.equal(ask('fullscreen', { ...details, isMainFrame: false }), false);
  assert.equal(ask('fullscreen', { ...details, requestingUrl: protocol.url + '#other' }), false);
  assert.equal(ask('fullscreen', details, { ...contents }), false);
  contents.getURL = () => 'about:blank';
  assert.equal(ask(), false);
  contents.getURL = () => protocol.url;
  active.saving = true;
  assert.equal(ask(), false);
  active.saving = false;
  win.isDestroyed = () => true;
  assert.equal(ask(), false);
  active = null;
  assert.equal(ask(), false);
});

async function folder(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mn-shelf-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  return root;
}

test('open with, drop on EXE, uppercase extension and relative arguments select only a package', () => {
  assert.equal(packageArgument(['player.exe', '--test=bad.mnpkg', '雨 后.MNPKG'], process.cwd()), path.resolve('雨 后.MNPKG'));
  assert.equal(packageArgument(['player.exe', 'game.zip', 'game.mnpkg.exe'], process.cwd()), null);
  assert.equal(packageArgument(['player.exe', '--inspect=5555'], process.cwd()), null);
});

test('recent versions survive restart, moving a work rebinds it, and forgetting never removes a file', async t => {
  const root = await folder(t);
  const library = createLibrary(root);
  const file = path.join(root, '风铃.mnpkg');
  const moved = path.join(root, 'summer.mnpkg');
  await library.load();
  await fs.writeFile(file, 'hello');
  await library.remember(file, summary);
  await fs.rename(file, moved);
  const second = createLibrary(root);
  await second.load();
  assert.equal((await second.list())[0].available, false);
  await second.remember(moved, summary);
  assert.equal((await second.list()).length, 1);
  assert.equal(second.find(summary.manifestHash).path, moved);
  await second.remember(file, { ...summary, manifestHash: 'b'.repeat(64) });
  assert.deepEqual((await second.list()).map(entry => entry.available), [false, true]);
  await second.forget(summary.manifestHash);
  assert.equal(await fs.readFile(moved, 'utf8'), 'hello');
  await library.load();
  assert.equal((await library.list()).length, 1);
  assert.equal(library.find(summary.manifestHash), undefined);
});

for (const raw of ['{broken', 'null', 'false', '{}', '{"version":1,"entries":[null]}',
  '{"version":1,"entries":[{"id":"' + 'a'.repeat(64) + '","path":"wrong"}]}']) {
  test('damaged history is preserved while the reader remains usable: ' + raw.slice(0, 34), async t => {
    const root = await folder(t);
    const library = createLibrary(root);
    await fs.writeFile(path.join(root, 'recent.json'), raw);
    assert.match(await library.load(), /保留原文件/);
    const [retained] = await fs.readdir(root);
    assert.match(retained, /^recent-unreadable-[\da-f-]+\.json$/);
    assert.equal(await fs.readFile(path.join(root, retained), 'utf8'), raw);
    assert.deepEqual(await library.list(), []);
    await library.remember(path.join(root, 'work.mnpkg'), summary);
    const restart = createLibrary(root);
    await restart.load();
    assert.equal((await restart.list())[0].id, summary.manifestHash);
  });
}

test('fast consecutive removals and a new launch never restore deleted recent entries', async t => {
  const root = await folder(t);
  const library = createLibrary(root);
  const add = key => library.remember(path.join(root, key + '.mnpkg'), { ...summary, manifestHash: key.repeat(64) });
  await add('a');
  await add('b');
  await Promise.all([library.forget('a'.repeat(64)), library.forget('b'.repeat(64)), add('c')]);
  const restart = createLibrary(root);
  await restart.load();
  assert.deepEqual((await restart.list()).map(item => item.id), ['c'.repeat(64)]);
});

test('when a different version takes the same path the old entry can be relocated', async t => {
  const root = await folder(t);
  const library = createLibrary(root);
  const file = path.join(root, '作品.mnpkg');
  await fs.writeFile(file, 'first');
  await library.remember(file, summary);
  await fs.writeFile(file, 'new revision');
  assert.equal((await library.list())[0].available, false);
  await fs.writeFile(file, 'other');
  await library.remember(file, { ...summary, manifestHash: 'b'.repeat(64) });
  assert.deepEqual((await library.list()).map(item => item.available), [true, false]);
});

test('media ranges handle a seek, suffix, past end, empty and invalid requests', () => {
  assert.deepEqual(rangeOf(null, 0), [0, 0]);
  assert.deepEqual(rangeOf('bytes=1-2', 8), [1, 3]);
  assert.deepEqual(rangeOf('bytes=3-', 8), [3, 8]);
  assert.deepEqual(rangeOf('bytes=-9', 8), [0, 8]);
  assert.deepEqual(rangeOf('bytes=7-70', 8), [7, 8]);
  for (const value of ['bytes=', 'bytes=-', 'bytes=-0', 'bytes=8-', 'bytes=3-2', 'bytes=1-2,4-5', 'items=1-2']) {
    assert.equal(rangeOf(value, 8), null);
  }
  assert.equal(rangeOf('bytes=0-', 0), null);
});

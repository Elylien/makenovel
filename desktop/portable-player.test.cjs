'use strict';
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { snapshot } = require('./deliver-export.cjs');
const { playerFingerprint, openPortablePlayer } = require('./portable-player.cjs');

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'MakeNovel Suite #100% '));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const studio = path.join(root, 'Studio/MakeNovel.exe');
  const folder = path.join(root, 'Player');
  const executable = path.join(folder, 'MakeNovel Player.exe');
  const receipt = path.join(folder, 'makenovel-player.json');
  const main = path.join(folder, 'resources/app/main.mjs');
  const file = path.join(root, '作品 & 预览 %20.mnpkg');
  await fs.mkdir(path.dirname(main), { recursive: true });
  await fs.writeFile(executable, 'reader');
  await fs.writeFile(main, 'main');
  const files = await snapshot(folder);
  await fs.writeFile(receipt, JSON.stringify({ files }));
  const expected = playerFingerprint(files);
  const open = (spawn = assert.fail) => openPortablePlayer(studio, expected, file, spawn);
  return { root, studio, folder, executable, receipt, main, file, files, expected, open };
}

test('portable handoff uses a pinned payload, a fixed program and one literal argument', async t => {
  const f = await fixture(t);
  assert.equal(playerFingerprint(Object.fromEntries(Object.entries(f.files).reverse())), f.expected);
  let unref = false, launched;
  const opened = await f.open((exe, args, options) => {
    launched = { exe, args, options };
    const child = new EventEmitter();
    child.unref = () => { unref = true; };
    queueMicrotask(() => child.emit('spawn'));
    return child;
  });
  assert(opened && unref);
  assert.equal(launched.exe, f.executable);
  assert.deepEqual(launched.args, [f.file]);
  assert.equal(launched.options.shell, false);
  assert.equal(launched.options.cwd, f.folder);
  assert(!Object.keys(launched.options.env).some(name => /^(?:NODE_PATH|NODE_OPTIONS|ELECTRON_RUN_AS_NODE|MAKENOVEL_.*)$/i.test(name)));
  assert.equal(await openPortablePlayer(path.join(f.root, 'MakeNovel.exe'), f.expected, f.file, assert.fail), false);
  for (const arg of ['--switch.mnpkg', f.file + '.exe']) {
    await assert.rejects(openPortablePlayer(f.studio, f.expected, arg, assert.fail), /作品包/);
  }
});

test('reject mismatched or incomplete sibling, even after updating its own receipt', async t => {
  const f = await fixture(t);
  const denied = /重新解压/;
  await assert.rejects(openPortablePlayer(f.studio, undefined, f.file, assert.fail), denied);
  await fs.writeFile(f.main, 'edit');
  const forged = await snapshot(f.folder);
  delete forged['makenovel-player.json'];
  await fs.writeFile(f.receipt, JSON.stringify({ files: forged }));
  await assert.rejects(f.open(), denied);
  await fs.writeFile(f.main, 'main');
  await fs.writeFile(f.executable, 'edited');
  await assert.rejects(f.open(), denied);
  await fs.writeFile(f.executable, 'reader');
  const extra = path.join(f.folder, 'resources/app.asar');
  await fs.writeFile(extra, 'extra');
  await assert.rejects(f.open(), denied);
  await fs.unlink(extra);
  await fs.unlink(f.receipt);
  await assert.rejects(f.open(), denied);
});

test('recognize a missing Player in the suite without breaking a renamed standalone Studio', async t => {
  const f = await fixture(t);
  await fs.rename(f.folder, f.folder + '-elsewhere');
  assert.equal(await f.open(), false);
  await fs.mkdir(f.folder);
  assert.equal(await f.open(), false);
  await fs.rmdir(f.folder);
  await fs.writeFile(path.join(f.root, 'MakeNovel 套件说明.txt'), 'guide');
  await assert.rejects(f.open(), /重新解压/);
});

test('a junction cannot redirect the matching Player to a different directory', async t => {
  const f = await fixture(t);
  const actual = f.folder + '-elsewhere';
  await fs.rename(f.folder, actual);
  await fs.symlink(actual, f.folder, process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(f.open(), /重新解压/);
});

test('report a launch error instead of handing the pack to another program', async t => {
  const f = await fixture(t);
  await assert.rejects(f.open(() => {
    const child = new EventEmitter();
    queueMicrotask(() => child.emit('error', new Error('EACCES')));
    return child;
  }), /运行权限/);
});

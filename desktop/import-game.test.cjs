'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { importGame } = require('./import-game.cjs');

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'makenovel-import-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const source = path.join(root, '心动100%');
  const games = path.join(root, 'profile', 'games');
  await fs.mkdir(path.join(source, 'game', 'scene'), { recursive: true });
  await fs.writeFile(path.join(source, 'game', 'config.txt'), 'Game_name:测试;\r\nGame_key:original;');
  await fs.writeFile(path.join(source, 'game', 'scene', 'start.txt'), Buffer.from('\ufeff; @mn-id original\r\n角色:原始台词;\r\n'));
  return { root, source, games };
}

test('import copies bytes and identity while preserving the original', async t => {
  const { source, games } = await fixture(t);
  const original = await fs.readFile(path.join(source, 'game', 'scene', 'start.txt'));
  const result = await importGame(source, games);
  assert.equal(result.name, '心动100%');
  assert.equal(result.destination, path.join(games, result.name));
  assert.equal(result.fileCount, 2);
  assert.deepEqual(await fs.readFile(path.join(result.destination, 'game', 'scene', 'start.txt')), original);
  assert.deepEqual(await fs.readFile(path.join(source, 'game', 'scene', 'start.txt')), original);
  assert.deepEqual((await fs.readdir(result.destination)).sort(), ['game']);
});

test('duplicate name never merges or overwrites an existing work', async t => {
  const { source, games } = await fixture(t);
  const first = await importGame(source, games);
  await fs.writeFile(path.join(first.destination, 'game', 'config.txt'), 'KEEP');
  await assert.rejects(importGame(source, games), /已存在/);
  assert.equal(await fs.readFile(path.join(first.destination, 'game', 'config.txt'), 'utf8'), 'KEEP');
});

test('missing config and nested libraries are rejected before copying', async t => {
  const { root, source, games } = await fixture(t);
  const invalid = path.join(root, 'invalid'); await fs.mkdir(invalid);
  await assert.rejects(importGame(invalid, games), /config/);
  await assert.rejects(importGame(source, path.join(source, 'nested', 'games')), /作品库/);
  await fs.mkdir(games, { recursive: true });
  const inside = path.join(games, 'already'); await fs.mkdir(inside);
  await assert.rejects(importGame(inside, games), /作品库/);
});

test('directory junctions and symlinks cannot pull in unrelated files', async t => {
  const { root, source, games } = await fixture(t);
  const outside = path.join(root, 'private'); await fs.mkdir(outside);
  await fs.writeFile(path.join(outside, 'secret.txt'), 'private');
  await fs.symlink(outside, path.join(source, 'linked'), process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(importGame(source, games), /链接/);
  assert.deepEqual(await fs.readdir(games), []);
});

test('a source edited during copying never publishes a partial work or removes other works', async t => {
  const { source, games } = await fixture(t);
  const other = path.join(games, 'existing');
  await fs.mkdir(other, { recursive: true });
  await fs.writeFile(path.join(other, 'keep.txt'), 'KEEP');
  const originalCopy = fs.copyFile;
  let copied = false;
  fs.copyFile = async (...args) => {
    assert.deepEqual(await fs.readdir(games), ['existing']);
    await originalCopy(...args);
    if (!copied) { copied = true; await fs.appendFile(args[0], '\n作者在复制期间继续修改'); }
  };
  try { await assert.rejects(importGame(source, games), /已改变/); }
  finally { fs.copyFile = originalCopy; }
  assert.equal(await fs.readFile(path.join(other, 'keep.txt'), 'utf8'), 'KEEP');
  assert.deepEqual(await fs.readdir(games), ['existing']);
  assert.deepEqual(await fs.readdir(path.join(path.dirname(games), '.makenovel-imports')), []);
});

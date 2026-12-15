'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createRecoveryStore } = require('./project-recovery.cjs');

const title = '雨后';
const config = Buffer.from('Game_name:雨后;\r\nGame_key:original;\r\n');
const scenePath = 'game/scene/start.txt';
const scene = Buffer.from('\ufeff; @mn-id preserved\r\n角色:原句;\r\n');
const editedScene = Buffer.from('\ufeff; @mn-id preserved\r\n角色:新句;\r\n');
const assetPath = '附加资料/封面.未知格式';
const asset = Buffer.from([0, 255, 128, 13, 10]);
const emptyPath = '附加资料/空目录/内层';

async function writeGame(project) {
  await fs.mkdir(path.join(project, 'game', 'scene'), { recursive: true });
  await fs.mkdir(path.join(project, emptyPath), { recursive: true });
  await fs.writeFile(path.join(project, 'game', 'config.txt'), config);
  await fs.writeFile(path.join(project, scenePath), scene);
  await fs.writeFile(path.join(project, assetPath), asset);
}

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'makenovel-recovery-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const authorRoot = path.join(root, 'author');
  const vaultRoot = path.join(root, 'vault');
  const games = path.join(authorRoot, 'games');
  const project = path.join(games, title);
  await writeGame(project);
  return { root, authorRoot, vaultRoot, games, project, store: createRecoveryStore({ authorRoot, vaultRoot }) };
}

test('reopening the vault retains each version and filters checkpoints by project', async t => {
  const { authorRoot, vaultRoot, games, project, store } = await fixture(t);
  const first = await store.create(title, '初稿');
  await fs.writeFile(path.join(project, scenePath), editedScene);
  const second = await store.create(title, '改稿');
  await writeGame(path.join(games, '另一部作品'));
  const other = await store.create('另一部作品');
  assert.equal(first.label, '初稿');
  assert.equal(second.label, '改稿');
  assert.equal(first.gameName, title);
  assert.ok(first.createdAt);
  assert.equal(new Set([first.id, second.id, other.id]).size, 3);
  assert.equal(first.fileCount, 3);
  assert.equal(first.byteCount, config.length + scene.length + asset.length);

  const reopened = createRecoveryStore({ authorRoot, vaultRoot });
  assert.deepEqual((await reopened.list()).map(item => item.id).sort(), [first.id, second.id, other.id].sort());
  assert.deepEqual((await reopened.list(title)).map(item => item.id).sort(), [first.id, second.id].sort());
  assert.deepEqual((await reopened.list('另一部作品')).map(item => item.id), [other.id]);
  assert.deepEqual((await reopened.preview(first.id)).changed, [scenePath]);
  assert.deepEqual((await reopened.preview(second.id)).changed, []);
});

test('preview describes disk changes since the checkpoint and restore copies the exact saved tree', async t => {
  const { games, project, store } = await fixture(t);
  const point = await store.create(title);
  await fs.writeFile(path.join(project, scenePath), editedScene);
  await fs.unlink(path.join(project, assetPath));
  await fs.writeFile(path.join(project, '新增.txt'), '仅存在于现稿');

  const preview = await store.preview(point.id);
  assert.equal(preview.checkpoint.id, point.id);
  assert.equal(preview.sourceMissing, false);
  assert.deepEqual(preview.added, ['新增.txt']);
  assert.deepEqual(preview.removed, [assetPath]);
  assert.deepEqual(preview.changed, [scenePath]);
  assert.ok(preview.suggestedName);
  assert.notEqual(preview.suggestedName, title);
  assert.deepEqual(await fs.readdir(games), [title]);

  const restored = await store.restore(point.id, preview.suggestedName);
  assert.equal(restored.name, preview.suggestedName);
  const copy = path.join(games, restored.name);
  assert.deepEqual((await fs.readdir(copy)).sort(), ['game', '附加资料'].sort());
  assert.deepEqual(await fs.readFile(path.join(copy, 'game', 'config.txt')), config);
  assert.deepEqual(await fs.readFile(path.join(copy, scenePath)), scene);
  assert.deepEqual(await fs.readFile(path.join(copy, assetPath)), asset);
  assert.deepEqual(await fs.readdir(path.join(copy, emptyPath)), []);
  assert.deepEqual(await fs.readFile(path.join(project, scenePath)), editedScene);
  assert.equal(await fs.readFile(path.join(project, '新增.txt'), 'utf8'), '仅存在于现稿');
  assert.deepEqual(await fs.readdir(path.join(project, '附加资料')), ['空目录']);
});

test('a suggested recovery name never splits a Unicode character at the length limit', async t => {
  const { games, store } = await fixture(t);
  const prefix = 'a'.repeat(219);
  const original = prefix + '🌊完';
  await writeGame(path.join(games, original));
  const point = await store.create(original);
  const { suggestedName } = await store.preview(point.id);
  assert.equal(suggestedName, prefix + '-恢复');
  await store.restore(point.id, suggestedName);
  assert.deepEqual(await fs.readFile(path.join(games, suggestedName, scenePath)), scene);
});

test('a checkpoint remains available after the source project disappears', async t => {
  const { root, games, project, store } = await fixture(t);
  const point = await store.create(title);
  await fs.rename(project, path.join(root, 'moved-original'));
  assert.deepEqual((await store.list(title)).map(entry => entry.id), [point.id]);
  assert.equal((await store.preview(point.id)).sourceMissing, true);
  const { name } = await store.restore(point.id, '找回的版本');
  assert.deepEqual(await fs.readdir(games), [name]);
  assert.deepEqual(await fs.readFile(path.join(games, name, assetPath)), asset);
});

test('a legacy checkpoint with expanded ASAR content identifies the affected directory before restore', async t => {
  const { games, project, store, vaultRoot } = await fixture(t);
  const dir = '附件/tools.asar';
  await fs.mkdir(path.join(project, dir), { recursive: true });
  await fs.writeFile(path.join(project, dir, '说明.txt'), '保留的内容');
  const checkpoint = await store.create(title);
  assert.equal((await store.preview(checkpoint.id)).archiveWarning, undefined);
  const index = path.join(vaultRoot, checkpoint.id, 'checkpoint.json');
  const receipt = JSON.parse(await fs.readFile(index, 'utf8'));
  await fs.writeFile(index, JSON.stringify({ ...receipt, version: 1 }));
  assert.match((await store.preview(checkpoint.id)).archiveWarning, /附件\/tools\.asar/);
  const restored = await store.restore(checkpoint.id, '旧版副本');
  assert.equal(await fs.readFile(path.join(games, restored.name, dir, '说明.txt'), 'utf8'), '保留的内容');
});

test('repeated restores and original project names cannot overwrite visible works', async t => {
  const { games, project, store } = await fixture(t);
  const point = await store.create(title);
  await fs.writeFile(path.join(project, scenePath), editedScene);
  await assert.rejects(async () => store.restore(point.id, title));
  const { name } = await store.restore(point.id, '副本');
  const copiedScene = path.join(games, name, scenePath);
  await fs.writeFile(copiedScene, '在副本上继续创作');
  await assert.rejects(async () => store.restore(point.id, name));
  assert.deepEqual((await fs.readdir(games)).sort(), [name, title].sort());
  assert.deepEqual(await fs.readFile(path.join(project, scenePath)), editedScene);
  assert.equal(await fs.readFile(copiedScene, 'utf8'), '在副本上继续创作');
});

test('same-size checkpoint damage after preview prevents publication and leaves the original intact', async t => {
  const { project, games, vaultRoot, store } = await fixture(t);
  const point = await store.create(title);
  await store.preview(point.id);
  await fs.writeFile(path.join(vaultRoot, point.id, 'project', assetPath), Buffer.alloc(asset.length, 7));
  await assert.rejects(async () => store.restore(point.id, '不可见的副本'));
  await assert.rejects(async () => store.preview(point.id));
  assert.deepEqual(await fs.readdir(games), [title]);
  assert.deepEqual(await fs.readFile(path.join(project, assetPath)), asset);
});

test('checkpoint and restore names must stay directly inside the selected games library', async t => {
  const { games, authorRoot, store } = await fixture(t);
  await writeGame(path.join(authorRoot, 'outside'));
  await assert.rejects(async () => store.create('../outside'));
  assert.deepEqual(await store.list(), []);
  const point = await store.create(title);
  await assert.rejects(async () => store.restore(point.id, '../outside-copy'));
  await assert.rejects(fs.lstat(path.join(authorRoot, 'outside-copy')), { code: 'ENOENT' });
  assert.deepEqual(await fs.readdir(games), [title]);
});

test('a directory link inside a project prevents checkpoint creation', async t => {
  const { root, project, store } = await fixture(t);
  const outside = path.join(root, '独立目录');
  await fs.mkdir(outside);
  await fs.writeFile(path.join(outside, '保留.txt'), '保持原状');
  await fs.symlink(outside, path.join(project, '链接'), process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(async () => store.create(title));
  assert.deepEqual(await store.list(), []);
  assert.equal(await fs.readFile(path.join(outside, '保留.txt'), 'utf8'), '保持原状');
});

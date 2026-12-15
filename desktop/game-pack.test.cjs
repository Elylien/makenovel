'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { prepareGamePack } = require('./game-pack.cjs');

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mn-studio-pack-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const gameName = '归途100%';
  const parent = path.join(root, '交付');
  const gamesRoot = path.join(root, 'games');
  const project = path.join(gamesRoot, gameName);
  const seal = path.join(project, 'game/makenovel-manifest.json');
  const scene = path.join(project, 'game/scene/start.txt');
  await fs.mkdir(parent);
  await fs.mkdir(path.dirname(scene), { recursive: true });
  await fs.writeFile(path.join(project, 'game/config.txt'), 'Game_key:test-studio;\nGame_name:归途;\n');
  await fs.writeFile(scene, '林:我回来了。;');
  const choose = (confirmSeal, destination = parent) => prepareGamePack({ gamesRoot, gameName, parent: destination, node: process.execPath, confirmSeal,
    progress() {}, manifestCli: path.resolve(__dirname, '../integrations/game-manifest/cli.mjs'), backupRoot: path.join(root, 'backup') });
  return { choose, parent, project, seal, scene };
}

test('author explicitly seals once, can cancel a changed revision, and makes independent packages without any EXE', async t => {
  const f = await fixture(t);
  assert.equal(await f.choose(() => false), null);
  await assert.rejects(fs.stat(f.seal), { code: 'ENOENT' });
  assert.deepEqual(await fs.readdir(f.parent), []);
  const a = await f.choose(() => true);
  assert.equal(a.title, '归途');
  const b = await f.choose(() => assert.fail('existing seal unexpectedly prompted'));
  assert.equal(b.sha256, a.sha256);
  assert.notEqual(b.filename, a.filename);
  await fs.appendFile(f.scene, '\n林:下一句。;');
  assert.equal(await f.choose(() => false), null);
  assert.equal(JSON.parse(await fs.readFile(f.seal)).manifestHash, a.manifestHash);
  const c = await f.choose(() => true);
  assert.notEqual(a.manifestHash, c.manifestHash);
  assert.equal(c.projectId, a.projectId);
  assert.deepEqual((await fs.readdir(f.parent)).sort(), [a, b, c].map(item => path.basename(item.filename)).sort());
});

test('an unsupported engine does not prompt for a seal or write output', async t => {
  const f = await fixture(t);
  await fs.writeFile(path.join(f.project, 'index.html'), '<h1>custom engine</h1>');
  await assert.rejects(f.choose(() => assert.fail('should not seal')), /自带引擎/);
  await assert.rejects(fs.stat(f.seal), { code: 'ENOENT' });
  assert.deepEqual(await fs.readdir(f.parent), []);
});

test('another library is protected before the author is asked to seal', async t => {
  const f = await fixture(t);
  const other = path.join(f.parent, '其他资料库', '作品', 'game');
  const sceneFolder = path.join(other, 'scene');
  await fs.mkdir(sceneFolder, { recursive: true });
  await fs.writeFile(path.join(other, 'config.txt'), 'Game_key:other;\n');
  await assert.rejects(f.choose(() => assert.fail('should not seal'), sceneFolder), /作品库/);
  await assert.rejects(fs.stat(f.seal), { code: 'ENOENT' });
  assert.deepEqual(await fs.readdir(sceneFolder), []);
});

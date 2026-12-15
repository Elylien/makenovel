'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { createRequire } = require('node:module');
const backendRequire = createRequire(path.resolve(__dirname, '../vendor/WebGAL_Terre/packages/terre2/package.json'));
const archiver = backendRequire('archiver');
const yauzl = backendRequire('yauzl');
const { deliverZip, verifyZip, createZip } = require('./deliver-zip.cjs');
const { snapshot } = require('./deliver-export.cjs');

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'makenovel-zip-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const source = path.join(root, 'source'), parent = path.join(root, 'delivery'), logRoot = path.join(root, 'logs');
  for (const folder of [source, parent, logRoot, path.join(source, 'resources')]) await fs.mkdir(folder);
  await fs.writeFile(path.join(source, 'WebGAL.exe'), 'fixture executable');
  await fs.writeFile(path.join(source, 'resources', 'app.asar'), Buffer.alloc(2 * 1024 * 1024, 37));
  await fs.writeFile(path.join(source, 'd3dcompiler_47.dll'), 'fixture DLL');
  await fs.writeFile(path.join(source, '许可证.txt'), '保留版权与来源');
  const verified = { source, hashes: await snapshot(source), gameName: '灯塔来信', receipt: { projectId: 'p', manifestHash: 'a'.repeat(64) } };
  return { root, verified, parent, logRoot, archiver, yauzl };
}

test('portable ZIP retains a complete folder, exact ASAR bytes and launch instructions', async t => {
  const f = await fixture(t);
  const result = await deliverZip(f);
  assert.equal(result.fileCount, 4);
  assert.equal(result.entryCount, 5);
  assert.equal(await verifyZip(result.zip, result.entryHashes, yauzl), 5);
  assert.equal(createHash('sha256').update(await fs.readFile(result.zip)).digest('hex'), result.zipSha256);
  assert.deepEqual(await snapshot(f.verified.source), f.verified.hashes);
  assert.deepEqual(await snapshot(result.directory), f.verified.hashes);
  assert.ok(Object.keys(result.entryHashes).every(name => name.startsWith(path.basename(result.directory) + '/')));
  assert.ok(Object.keys(result.entryHashes).some(name => name.endsWith('/开始游戏.txt')));
  assert.equal(JSON.parse(await fs.readFile(result.reportPath, 'utf8')).status, 'success');
  assert.equal((await fs.readdir(f.parent)).filter(name => name.endsWith('.partial')).length, 0);
});

test('the player ZIP and directory exclude the receipt with the author profile path', async t => {
  const f = await fixture(t);
  const file = path.join(f.verified.source, 'makenovel-export.json');
  const receipt = JSON.stringify({ outputDirectory: f.verified.source });
  await fs.writeFile(file, receipt);
  f.verified.hashes = await snapshot(f.verified.source);
  const result = await deliverZip(f);
  assert.equal(await verifyZip(result.zip, result.entryHashes, yauzl), 5);
  assert.ok(!Object.keys(result.entryHashes).some(name => name.endsWith('/makenovel-export.json')));
  await assert.rejects(fs.stat(path.join(result.directory, 'makenovel-export.json')), { code: 'ENOENT' });
  assert.equal(await fs.readFile(file, 'utf8'), receipt);
});

test('the ZIP path protects the author library before making its directory copy', async t => {
  const f = await fixture(t);
  const gamesRoot = path.join(f.root, 'games');
  const parent = path.join(gamesRoot, '灯塔来信', 'game');
  await fs.mkdir(parent, { recursive: true });
  await assert.rejects(deliverZip({ ...f, gamesRoot, parent }), /作品库/);
  assert.deepEqual(await fs.readdir(parent), []);
});

test('repeat ZIP delivery creates separate outputs and never replaces an existing game', async t => {
  const f = await fixture(t);
  const a = await deliverZip(f), b = await deliverZip(f);
  assert.notEqual(a.zip, b.zip);
  assert.equal(await verifyZip(a.zip, a.entryHashes, yauzl), 5);
  assert.equal(await verifyZip(b.zip, b.entryHashes, yauzl), 5);
});

test('changed source blocks ZIP before an output is created', async t => {
  const f = await fixture(t);
  await fs.appendFile(path.join(f.verified.source, 'WebGAL.exe'), 'changed');
  await assert.rejects(deliverZip(f), /已改变/);
  assert.deepEqual(await fs.readdir(f.parent), []);
});

test('verification rejects missing, extra and changed-content entries', async t => {
  const f = await fixture(t); const result = await deliverZip(f);
  const extra = { ...result.entryHashes, 'unexpected.txt': 'a'.repeat(64) };
  await assert.rejects(verifyZip(result.zip, extra, yauzl), /不完整/);
  const fewer = { ...result.entryHashes }; delete fewer[Object.keys(fewer)[0]];
  await assert.rejects(verifyZip(result.zip, fewer, yauzl), /非预期/);
  const wrong = { ...result.entryHashes, [Object.keys(result.entryHashes)[0]]: 'f'.repeat(64) };
  await assert.rejects(verifyZip(result.zip, wrong, yauzl), /内容核验失败/);
});

test('archive errors preserve a usable copied directory and do not publish a ZIP', async t => {
  const f = await fixture(t);
  await assert.rejects(deliverZip({ ...f, archiver() { throw new Error('controlled archive failure'); } }), /ZIP 未完成/);
  const names = await fs.readdir(f.parent);
  assert.equal(names.length, 1);
  assert.deepEqual(await snapshot(path.join(f.parent, names[0])), f.verified.hashes);
  assert.deepEqual(await snapshot(f.verified.source), f.verified.hashes);
});

test('ZIP writer refuses to overwrite an existing target', async t => {
  const f = await fixture(t); const output = path.join(f.parent, 'existing.zip');
  await fs.writeFile(output, 'KEEP');
  await assert.rejects(createZip({ directory: f.verified.source, hashes: f.verified.hashes, output, prefix: 'game', archiver }), /EEXIST/);
  assert.equal(await fs.readFile(output, 'utf8'), 'KEEP');
});

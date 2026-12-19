import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { collectDependencies, hash, inside, listFiles, smokePackagedBackend, sourceLabel, verifyPackage } from './package-desktop.mjs';

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'makenovel-package-test-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  return root;
}
async function write(root, relative, value) {
  const target = path.join(root, relative);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, typeof value === 'string' ? value : JSON.stringify(value));
}
async function dependencyFixture(t, dependencies) {
  const root = await fixture(t);
  await write(root, 'packages/terre2/package.json', { name: 'test-backend', dependencies });
  await write(root, 'node_modules/fs-extra/package.json', { name: 'fs-extra', version: '11.3.0' });
  return root;
}

test('boundary rejects sibling prefixes and parent escapes', () => {
  const root = path.resolve('output');
  assert.equal(inside(root, path.join(root, 'new-package')), true);
  for (const target of [root, `${root}-other`, path.resolve(root, '..', 'escape')]) assert.equal(inside(root, target), false);
});

test('the published receipt identifies build inputs without recording personal installation paths', () => {
  const root = path.resolve('work', 'repo');
  const installed = path.resolve('home', 'builder', 'versions', 'node.exe');
  const source = filename => sourceLabel(root, installed, filename);
  assert.equal(source(installed), '@node/node.exe');
  assert.equal(source(path.join(path.dirname(installed), 'LICENSE')), '@node/LICENSE');
  assert.equal(source(path.join(root, 'desktop', 'main.cjs')), 'desktop/main.cjs');
  assert.throws(() => source(path.join(root, '..', 'other', 'node.exe')), /external input/);
  assert.throws(() => source(path.join(root, '@node', 'node.exe')), /reserved/);
});

test('installed dependency closure retains nested versions and fs-extra runtime support', async t => {
  const root = await dependencyFixture(t, { alpha: '*', bravo: '*' });
  await write(root, 'node_modules/alpha/package.json', { name: 'alpha', version: '1', dependencies: { shared: '*' } });
  await write(root, 'node_modules/bravo/package.json', { name: 'bravo', version: '1', dependencies: { shared: '*' } });
  await write(root, 'node_modules/shared/package.json', { name: 'shared', version: '2' });
  await write(root, 'node_modules/bravo/node_modules/shared/package.json', { name: 'shared', version: '1' });
  const result = await collectDependencies(path.join(root, 'packages/terre2'), root);
  assert.deepEqual(result.packages.filter(item => item.name === 'shared').map(item => [item.version, item.destination]), [['2', 'node_modules/shared'], ['1', 'node_modules/bravo/node_modules/shared']]);
  assert.equal(result.packages.some(item => item.name === 'fs-extra'), true);
});

test('missing required dependency fails instead of silently producing an incomplete package', async t => {
  const root = await dependencyFixture(t, { missing: '*' });
  await assert.rejects(collectDependencies(path.join(root, 'packages/terre2'), root), /Missing runtime dependency missing/);
});

test('explicit desktop-only dependencies are packaged with their transitive closure', async t => {
  const root = await dependencyFixture(t, {});
  await write(root, 'node_modules/zip-reader/package.json', { name: 'zip-reader', version: '1', dependencies: { checksum: '*' } });
  await write(root, 'node_modules/checksum/package.json', { name: 'checksum', version: '1' });
  const result = await collectDependencies(path.join(root, 'packages/terre2'), root, ['zip-reader']);
  assert.deepEqual(result.packages.map(item => item.name).sort(), ['checksum', 'fs-extra', 'zip-reader']);
  await assert.rejects(collectDependencies(path.join(root, 'packages/terre2'), root, ['missing-desktop-module']), /Missing runtime dependency missing-desktop-module/);
});

test('missing optional and peer dependencies are recorded', async t => {
  const root = await dependencyFixture(t, { alpha: '*' });
  await write(root, 'node_modules/alpha/package.json', { name: 'alpha', version: '1', optionalDependencies: { absent: '*' }, peerDependencies: { absentPeer: '*' } });
  const result = await collectDependencies(path.join(root, 'packages/terre2'), root);
  assert.deepEqual(result.omitted.map(item => item.name).sort(), ['absent', 'absentPeer']);
});

test('builtin-named npm dependencies survive relocation and real require process/ and buffer/', async t => {
  const root = await dependencyFixture(t, { alpha: '*' });
  await write(root, 'node_modules/alpha/package.json', { name: 'alpha', version: '1', dependencies: { process: '*', buffer: '*', events: '*' } });
  await write(root, 'node_modules/alpha/index.js', "if (require('process/').polyfill !== 'process' || require('buffer/').polyfill !== 'buffer' || require('events/').polyfill !== 'events') throw new Error('Missing npm polyfills'); if (!require('node:process').versions.node) throw new Error('Builtin unavailable');");
  for (const name of ['process', 'buffer', 'events']) {
    await write(root, `node_modules/${name}/package.json`, { name, version: '1', main: 'index.js' });
    await write(root, `node_modules/${name}/index.js`, `module.exports = { polyfill: '${name}' };`);
  }
  const result = await collectDependencies(path.join(root, 'packages/terre2'), root);
  for (const name of ['process', 'buffer', 'events']) assert.equal(result.packages.some(item => item.name === name), true);
  const packaged = await fixture(t);
  await write(packaged, 'resources/services/terre/package.json', { name: 'relocated-backend' });
  for (const item of result.packages) await fs.cp(item.root, path.join(packaged, 'resources/services', item.destination), { recursive: true });
  await fs.rename(path.join(root, 'node_modules'), path.join(root, 'source-dependencies-not-available'));
  assert.equal(smokePackagedBackend(packaged, process.execPath, ['alpha']).passed, true);
});

test('required builtin-named npm package is not silently replaced by the builtin', async t => {
  const root = await dependencyFixture(t, { process: '*' });
  await assert.rejects(collectDependencies(path.join(root, 'packages/terre2'), root), /Missing runtime dependency process/);
});

test('backend smoke rejects a dependency resolved outside the package', async t => {
  const root = await fixture(t);
  const packaged = path.join(root, 'package');
  await write(root, 'node_modules/escaped/package.json', { name: 'escaped', version: '1', main: 'index.js' });
  await write(root, 'node_modules/escaped/index.js', 'module.exports = true;');
  await write(packaged, 'resources/services/terre/package.json', { name: 'incomplete-backend' });
  assert.throws(() => smokePackagedBackend(packaged, process.execPath, ['escaped']), /outside its own directory/);
});

async function packageFixture(t) {
  const root = await fixture(t);
  await write(root, 'MakeNovel.exe', 'test executable');
  await write(root, 'resources/app/main.cjs', 'test app');
  const files = {};
  for (const filename of await listFiles(root)) files[filename] = hash(await fs.readFile(path.join(root, filename)));
  await write(root, 'makenovel-desktop.json', { schemaVersion: 1, kind: 'makenovel-desktop-directory', version: 'test', electron: { version: 'test' }, node: { version: 'test' }, files });
  return root;
}

test('complete package receipt verifies independently of the original workspace', async t => {
  const root = await packageFixture(t);
  assert.deepEqual(await verifyPackage(root), { outputRoot: root, version: 'test', files: 2, electron: 'test', node: 'test', verified: true });
});

test('post-copy corruption is detected in the actual final package', async t => {
  const root = await packageFixture(t);
  await write(root, 'resources/app/main.cjs', 'changed');
  await assert.rejects(verifyPackage(root), /Packaged file differs/);
});

test('unexpected files and missing files both invalidate the package', async t => {
  const root = await packageFixture(t);
  await write(root, 'unexpected.txt', 'unknown');
  await assert.rejects(verifyPackage(root), /file set differs/);
  await fs.unlink(path.join(root, 'unexpected.txt'));
  await fs.unlink(path.join(root, 'MakeNovel.exe'));
  await assert.rejects(verifyPackage(root), /file set differs/);
});

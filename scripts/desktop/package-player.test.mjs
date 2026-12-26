import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { verifyPlayer } from './package-player.mjs';
import { hash } from './package-desktop.mjs';
import { installerFiles } from './player-installer.mjs';

const exe = 'MakeNovel Player.exe';
const version = '0.0.32';

async function fixture(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'player-package-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const data = {
    [exe]: 'fixture',
    'resources/app/main.mjs': 'export {}',
    'resources/app/shelf.html': '<h1>Shelf</h1>',
    'resources/app/package.json': JSON.stringify({ main: 'main.mjs', version }),
    'resources/game-manifest/pack-reader.mjs': 'export {}',
    'resources/engine/index.html': '<h1>Engine</h1>',
    'resources/engine-files.json': JSON.stringify({ engineFiles: { 'index.html': hash('<h1>Engine</h1>') } }),
  };
  const receipt = { schemaVersion: 1, kind: 'makenovel-player-directory', version, files: {} };
  for (const [name, value] of Object.entries(data)) {
    await fs.mkdir(path.dirname(path.join(dir, name)), { recursive: true });
    await fs.writeFile(path.join(dir, name), value);
    receipt.files[name] = hash(value);
  }
  const save = () => fs.writeFile(path.join(dir, 'makenovel-player.json'), JSON.stringify(receipt));
  await save();
  return { dir, receipt, save };
}

test('player verification checks receipts, unexpected files and the independent engine digest', async t => {
  const { dir, receipt, save } = await fixture(t);
  assert.deepEqual(await verifyPlayer(dir), { output: dir, version, verified: true, files: 7, engine: 1 });
  await fs.writeFile(path.join(dir, 'extra'), 'extra');
  await assert.rejects(verifyPlayer(dir), /file set differs/);
  await fs.unlink(path.join(dir, 'extra'));
  const entry = 'resources/engine/index.html';
  await fs.writeFile(path.join(dir, entry), 'changed');
  await assert.rejects(verifyPlayer(dir), /Player file changed/);
  receipt.files[entry] = hash('changed');
  await save();
  await assert.rejects(verifyPlayer(dir), /播放器文件损坏/);
});

test('player verification refuses a wrong application version or receipt without the reader', async t => {
  const { dir, receipt, save } = await fixture(t);
  receipt.version = '9.9.9';
  await save();
  await assert.rejects(verifyPlayer(dir), /metadata differs/);
  const reader = 'resources/game-manifest/pack-reader.mjs';
  delete receipt.files[reader];
  await fs.unlink(path.join(dir, reader));
  await save();
  await assert.rejects(verifyPlayer(dir), /Missing required player file/);
});

test('Windows delivery publishes only verified, extractable packages and hashes', { skip: process.platform !== 'win32' }, async t => {
  const { dir, receipt, save } = await fixture(t);
  const root = await fs.mkdtemp(path.join(os.tmpdir(), '交付 [check] '));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  // Isolate all staging and published files while using the real Player verifier.
  const script = path.join(root, 'scripts', 'Build-Delivery.ps1');
  await fs.mkdir(path.join(root, 'scripts', 'desktop'), { recursive: true });
  await fs.copyFile(new URL('../Build-Delivery.ps1', import.meta.url), script);
  await fs.mkdir(path.join(root, 'desktop'));
  const template = path.join(root, 'desktop', 'delivery-check.html');
  for (const name of ['release-check.cjs', 'physical-fs.cjs', 'delivery-digest.cjs', 'delivery-check.html']) {
    await fs.copyFile(new URL('../../desktop/' + name, import.meta.url), path.join(root, 'desktop', name));
  }
  await fs.copyFile(new URL('./write-delivery-check.mjs', import.meta.url), path.join(root, 'scripts', 'desktop', 'write-delivery-check.mjs'));
  await fs.writeFile(path.join(root, 'scripts', 'desktop', 'package-guides.mjs'), `
    import { verifyCurrentGuides } from ${JSON.stringify(new URL('./package-guides.mjs', import.meta.url).href)};
    console.log(JSON.stringify({ checked: await verifyCurrentGuides(...process.argv.slice(2)) }));
  `);
  await fs.writeFile(path.join(root, 'scripts', 'desktop', 'package-player.mjs'), `
    import { verifyPlayer } from ${JSON.stringify(new URL('./package-player.mjs', import.meta.url).href)};
    if (process.argv[2] !== 'verify') throw new Error('Expected verify');
    console.log(JSON.stringify(await verifyPlayer(process.argv[3])));
  `);
  const build = (source, ...options) => spawnSync('pwsh', ['-NoLogo', '-NoProfile', '-File', script, '-PackagePath', source, ...options],
    { encoding: 'utf8', timeout: 30000, windowsHide: true });
  const rejects = (pattern, ...args) => {
    const result = build(...args);
    assert.ifError(result.error);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, pattern);
  };
  rejects(/Choose exactly one/, root);
  await fs.writeFile(path.join(root, 'makenovel-desktop.json'), '{}');
  rejects(/Only Player supports/, root, '-IncludeInstaller');
  await fs.writeFile(path.join(dir, 'makenovel-player.json'), '{');
  rejects(/Package verification failed/, dir);
  receipt.version = '9.8.7';
  await save();
  rejects(/metadata differs/, dir);
  await assert.rejects(fs.stat(path.join(root, '.local')), { code: 'ENOENT' });
  receipt.version = version;
  await save();
  rejects(/outdated help files/, dir, '-CheckGuides');
  await assert.rejects(fs.stat(path.join(root, '.local')), { code: 'ENOENT' });
  // An incompressible asset exercises the last partial block in the ZIP.
  const filename = 'resources/app/data.bin';
  const bytes = randomBytes(8 * 1024 * 1024 + 137);
  await fs.writeFile(path.join(dir, filename), bytes);
  receipt.files[filename] = hash(bytes);
  await save();
  const success = build(dir);
  assert.ifError(success.error);
  assert.equal(success.status, 0, success.stderr);
  const result = JSON.parse(success.stdout.slice(success.stdout.lastIndexOf('\n{')));
  assert.equal(result.version, version);
  assert.equal(result.installer, null);
  assert.equal((await verifyPlayer(result.extracted)).files, result.files);
  assert.equal(path.dirname(result.directory), path.join(root, '.local', 'player-delivery'));
  const sums = await fs.readFile(path.join(result.directory, 'SHA256SUMS.txt'), 'utf8');
  assert.deepEqual(sums.trim().split(/\r?\n/), result.checksums);
  for (const name of [path.basename(result.zip), '使用说明.txt', '核对文件.html']) {
    assert(result.checksums.includes(hash(await fs.readFile(path.join(result.directory, name))) + '  ' + name));
  }
  const page = await fs.readFile(path.join(result.directory, '核对文件.html'), 'utf8');
  assert(!page.includes(dir) && !page.includes(root));
  const catalog = JSON.parse(page.match(/<script id="catalog" type="application\/json">(.+?)<\/script>/)[1]);
  assert.equal(catalog.version, version);
  assert.equal(catalog.product, 'MakeNovel Player');
  assert.deepEqual(catalog.files.map(f => f.name), [path.basename(result.zip)]);
  const [entry] = catalog.files;
  const zip = await fs.readFile(result.zip);
  assert.equal(entry.size, zip.length);
  assert.equal(entry.sha256, hash(zip));
  assert.equal(entry.blocks.length, 2);
  assert.deepEqual(entry.blocks, [hash(zip.subarray(0, catalog.blockSize)), hash(zip.subarray(catalog.blockSize))]);
  await fs.writeFile(template, '<title>missing catalog</title>');
  rejects(/Invalid delivery check template/, dir);
  assert.deepEqual(await fs.readdir(path.dirname(result.directory)), [path.basename(result.directory)]);
});

test('installer lists every player file and its folders for exact removal', () => {
  const receipt = 'makenovel-player.json';
  const files = [exe, receipt, 'resources/app/书架 & $灯 [1].svg', 'resources/engine/assets/标题.png', '使用说明.txt'];
  const source = installerFiles('C:\\目录 $x', version, files, 2049);
  assert.match(source, /!define SIZE_KB 3\n/);
  const macro = name => source.match(new RegExp(`!macro ${name}.*\\n([\\s\\S]*?)!macroend`))[1].trim().split(/\n\s*/);
  // Compile-time source paths keep $, runtime names escape it.
  const extract = macro('ExtractFiles');
  assert.equal(extract.filter(line => line.startsWith('File ')).length, files.length);
  assert(extract.includes('File "C:\\目录 $x\\resources\\app\\书架 & $灯 [1].svg"'));
  assert.equal(extract[0], 'SetOutPath "$Stage"');
  const names = macro('EachFile').map(line => line.match(/"(.+)"$/)[1]);
  assert.equal(names.length, files.length);
  assert(names.includes('resources\\app\\书架 & $$灯 [1].svg'));
  assert.equal(names.at(-1), receipt);
  const folders = macro('EachFolder').map(line => line.match(/"(.+)"$/)[1]);
  assert.deepEqual(folders, ['resources\\engine\\assets', 'resources\\app', 'resources\\engine', 'resources']);
  assert.throws(() => installerFiles('C:\\Other', version, files.slice(1), 1), /Windows player/);
  assert.throws(() => installerFiles('C:\\Other', version, [...files, 'resources/../../x'], 1), /Unsupported file name/);
});

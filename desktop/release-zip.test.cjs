'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const backend = createRequire(path.resolve(__dirname, '../vendor/WebGAL_Terre/packages/terre2/package.json'));
const asar = backend('@electron/asar');
const yauzl = backend('yauzl');
const zip = require('./deliver-zip.cjs');
const { readEntries } = require('./tests/release-fixture.cjs');
const { playDelivery, verifyExtraction } = require('./release-window.cjs');
const { snapshot, sameHashes } = require('./deliver-export.cjs');

async function fixture(t) {
  const { publishZipOnly } = await import('./release-zip.mjs');
  const { desktopRevision, sha } = await import('./release-review.mjs');
  const manifest = await import('../integrations/game-manifest/manifest.mjs');
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-archive-'));
  t.after(async () => {
    if (path.dirname(temp) !== path.resolve(os.tmpdir()) || !path.basename(temp).startsWith('studio-archive-')) throw new Error('Wrong fixture');
    await fs.rm(temp, { recursive: true });
  });
  const dir = name => path.join(temp, name);
  const locations = { sourceRoot: dir('game-source'), shellRoot: dir('player') };
  const engineRoot = dir('web');
  const parent = dir('交付 #90%');
  const logRoot = dir('log');
  for (const name of [parent, logRoot]) await fs.mkdir(name);
  async function put(base, name, bytes) {
    const file = path.join(base, name);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, bytes);
  }
  const expected = {
    'main.js': 'main', 'node_modules/steamworks.js/dist/native.node': 'native',
    'public/index.html': 'web', 'public/manifest.json': 'generated',
    'public/fallback.css': 'fallback', 'public/game/config.txt': 'config',
    'public/game/scene/开场 #%.txt': 'test;', 'public/game/background/empty.png': '',
    'public/game/scene/__proto__': 'ordinary', 'public/game/background/big.png': Buffer.alloc(4 * 1024 * 1024 + 8, 127),
  };
  const appPrefix = 'resources/app/';
  for (const [name, value] of Object.entries(expected)) {
    if (name.startsWith('public/game/')) await put(locations.sourceRoot, name.slice(7), value);
    else if (name === 'public/index.html') await put(engineRoot, 'index.html', value);
    else if (name !== 'public/manifest.json') await put(locations.shellRoot, appPrefix + name, value);
  }
  await put(engineRoot, 'manifest.json', 'unmodified');
  await put(locations.sourceRoot, 'icons/electron/icon.ico', 'custom');
  await put(locations.sourceRoot, 'private.txt', 'internal');
  await put(locations.shellRoot, 'icon.ico', 'default');
  await put(locations.shellRoot, 'WebGAL.exe', 'fixture');
  await put(locations.shellRoot, 'licenses/许可.txt', 'credits');
  const hashes = Object.fromEntries(Object.entries(expected).map(([name, value]) => [name, sha(value)]));
  const inspectDesktopFiles = async () => ({
    source: await snapshot(locations.sourceRoot), shell: await snapshot(locations.shellRoot),
    publicHashes: hashes, engineRoot, engineSnapshot: await snapshot(engineRoot),
    exportManifest: 'generated', appPrefix, expected: hashes,
  });
  const windows = { locations, revision: desktopRevision(await inspectDesktopFiles()) };
  const context = { gameName: '作品 #90%', require: backend, manifest, logRoot, zip: { ...zip },
    exporter: { inspectDesktopFiles, assertDesktopHashes: sameHashes } };
  const seal = { manifestHash: 'a'.repeat(64), projectId: 'test-project' };
  const build = credits => publishZipOnly(context, windows, parent, async () => seal, credits);
  return { build, locations, parent, logRoot, context, expected, dir, put, sha };
}

test('single ZIP uses the actual ASAR reader, includes native modules, custom icon and credits, and writes no play copy', async t => {
  const f = await fixture(t);
  const result = await f.build();
  assert.equal(result.directory, null);
  assert.deepEqual(await fs.readdir(f.parent), [path.basename(result.location)]);
  assert.equal(f.sha(await fs.readFile(result.location)), result.sha256);
  const [receipt] = await fs.readdir(f.logRoot);
  const report = JSON.parse(await fs.readFile(path.join(f.logRoot, receipt)));
  assert.equal(report.zipSha256, result.sha256);
  assert.equal(await zip.verifyZip(result.location, report.entryHashes, yauzl), result.fileCount);
  const entries = await readEntries(result.location, yauzl);
  const single = { ...result, kind: 'zip' };
  await assert.rejects(verifyExtraction(single, f.parent), /完整游戏目录/);
  const extracted = f.dir('解压位置');
  for (const [name, bytes] of entries) await f.put(extracted, name, bytes);
  const verified = await verifyExtraction(single, extracted);
  assert.equal(single.directory, null);
  let selected;
  await playDelivery(verified, { openPath: async name => { selected = name; } });
  assert.equal(selected, path.join(extracted, 'WebGAL.exe'));
  await f.put(extracted, 'WebGAL.exe', 'different contents');
  await assert.rejects(playDelivery(verified, { openPath: assert.fail }), /交付目录/);
  await assert.rejects(verifyExtraction(single, extracted), /解压目录/);
  await f.put(extracted, 'WebGAL.exe', entries.get('WebGAL.exe'));
  await f.put(extracted, 'extra.txt', 'unexpected');
  await assert.rejects(verifyExtraction(single, extracted), /文件集合/);
  await fs.appendFile(single.location, 'trailing data');
  await assert.rejects(verifyExtraction(single, extracted), /交付文件/);
  const native = 'node_modules/steamworks.js/dist/native.node';
  assert.deepEqual([...entries.keys()].sort(), ['WebGAL.exe', 'icon.ico', 'licenses/许可.txt', 'resources/app.asar',
    'resources/app.asar.unpacked/' + native, '开始游戏.txt'].sort());
  assert.equal(entries.get('icon.ico').toString(), 'custom');
  assert.equal(entries.get('licenses/许可.txt').toString(), 'credits');
  const archive = f.dir('game.asar');
  await fs.writeFile(archive, entries.get('resources/app.asar'));
  await f.put(archive + '.unpacked', native, entries.get('resources/app.asar.unpacked/' + native));
  try {
    assert.equal(f.sha(await fs.readFile(archive)), report.archiveSha256);
    assert.equal(asar.statFile(archive, path.normalize(native)).unpacked, true);
    for (const [name, value] of Object.entries(f.expected)) {
      assert.deepEqual(asar.extractFile(archive, path.normalize(name)), Buffer.from(value), name);
    }
    assert.equal(asar.statFile(archive, path.normalize('public/game/background/big.png')).integrity.blocks.length, 2);
    assert(!asar.listPackage(archive).join().includes('private.txt'));
  } finally { asar.uncache(archive); }
});

test('public credits travel inside a single ZIP and missing text invalidates the extracted game', async t => {
  const f = await fixture(t);
  const text = '素材署名\r\n插画 · 海风\r\n';
  const result = await f.build({ text, verify: async () => {} });
  const entries = await readEntries(result.location, yauzl);
  assert.equal(entries.get('素材署名.txt')?.toString(), text);
  assert.deepEqual(await fs.readdir(f.parent), [path.basename(result.location)]);
  assert.equal(result.fileHashes['素材署名.txt'], f.sha(text));
  const { writeReleaseCheck } = require('./release-check.cjs');
  const page = await writeReleaseCheck({ ...result, kind: 'zip', manifestHash: 'a'.repeat(64) }, p => p);
  const html = await fs.readFile(page, 'utf8');
  const { folder } = JSON.parse(html.match(/<script id="catalog" type="application\/json">(.+?)<\/script>/)[1]);
  assert.equal(folder.kind, 'zip');
  assert.equal(folder.entries.length, entries.size);
  for (const item of folder.entries) assert.equal(item.sha256, f.sha(entries.get(item.name)), item.name);
  const extracted = f.dir('解压目录');
  for (const [name, bytes] of entries) await f.put(extracted, name, bytes);
  const single = { ...result, kind: 'zip' };
  await verifyExtraction(single, extracted);
  await fs.unlink(path.join(extracted, '素材署名.txt'));
  await assert.rejects(verifyExtraction(single, extracted), /文件集合/);
});

test('an obsolete credits review blocks the final ZIP even after compression', async t => {
  const f = await fixture(t);
  let complete = false;
  f.context.zip.createZip = async options => { await zip.createZip(options); complete = true; };
  await assert.rejects(f.build({ text: 'old', verify: async () => {
    if (complete) throw new Error('署名已变更');
  } }), /署名已变更/);
  assert.equal(complete, true);
  assert(!(await fs.readdir(f.parent)).some(file => file.endsWith('.zip')));
  assert.deepEqual(await fs.readdir(f.logRoot), []);
});

for (const when of ['before', 'during', 'after', 'corrupt']) {
  test('single ZIP rejects changed input or corrupt output without replacing earlier deliveries: ' + when, async t => {
    const f = await fixture(t);
    await f.put(f.parent, 'previous.zip', 'previous');
    if (when === 'before') await f.put(f.locations.shellRoot, 'WebGAL.exe', 'edited');
    f.context.zip.createZip = async options => {
      if (when === 'during') await f.put(f.locations.sourceRoot, 'game/config.txt', 'edited');
      await zip.createZip(options);
      if (when === 'after') await f.put(f.locations.sourceRoot, 'game/scene/new.txt', 'late');
      if (when === 'corrupt') await fs.truncate(options.output, 16);
    };
    await assert.rejects(f.build(), when === 'corrupt' ? /zip|end of central directory/i : /已.*变|文件集合/);
    assert.deepEqual((await fs.readdir(f.parent)).filter(name => !name.endsWith('.partial')), ['previous.zip']);
    assert.equal(await fs.readFile(path.join(f.parent, 'previous.zip'), 'utf8'), 'previous');
    assert.deepEqual(await fs.readdir(f.logRoot), []);
  });
}

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { checkEditorBuild } from '../../scripts/desktop/editor-build-receipt.mjs';
import { fixture, sha, scene, readEntries } from '../../desktop/tests/release-fixture.cjs';
import { playDelivery } from '../../desktop/release-window.cjs';
import zip from '../../desktop/deliver-zip.cjs';

const require = createRequire(new URL('../../vendor/WebGAL_Terre/packages/terre2/package.json', import.meta.url));

// Only the shell and author API are fixtures. Exercise the real compiled
// Terre exporter, Studio release service, ASAR and ZIP readers. No executable
// code is copied or launched. Native Windows tests cover the installed shell.
async function windowsProject(t) {
  await checkEditorBuild();
  const f = await fixture(t);
  const backend = path.join(f.temp, 'backend');
  const logRoot = path.join(f.temp, 'logs');
  const exportRoot = path.join(f.temp, 'Exported_Games');
  const shared = path.join(backend, 'assets/templates/WebGAL_Template');
  const shell = path.join(backend, 'assets/templates/WebGAL_Electron_Template');
  const exporter = require('./dist/src/Modules/manage-game/desktop-export.js');
  Object.assign(f.context, { backend, logRoot, exportRoot, exporter, require, zip, kind: 'zip' });
  await fs.mkdir(logRoot);
  const put = async (folder, name, data) => {
    const file = path.join(folder, name);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, data);
  };
  for (const file of ['WebGAL.exe', 'data.pak', 'resources/app/main.js', 'resources/app/preload.js',
    'resources/app/package.json', 'resources/app/close-progress.cjs', 'resources/app/makenovel-player-guard.json',
    'resources/app/node_modules/steamworks.js/dist/win64/native.node']) await put(shell, file, 'fixture ' + file);
  await put(shared, 'index.html', '<html>shared</html>');
  await put(shared, 'manifest.json', '{"name":"WebGAL"}');
  await put(shared, 'game/scene/upstream.txt', 'excluded');
  await put(shared, 'webgal-serviceworker.js', 'excluded');
  return { ...f, shell, exportRoot };
}

test('one reviewed work produces a ZIP only, a directory or a ZIP with a playable copy', async t => {
  const f = await windowsProject(t);
  const asar = require('@electron/asar');
  let hash;
  for (const [kind, keepDirectory] of [['zip', false], ['directory', false], ['zip', true]]) {
    f.context.kind = kind;
    const plan = await f.check();
    assert.equal(plan.counts.error, 0, JSON.stringify(plan.issues));
    const before = new Set(await fs.readdir(f.target));
    const result = await f.submit(plan, { keepDirectory });
    hash ??= result.manifestHash;
    assert.equal(result.manifestHash, hash);
    const added = (await fs.readdir(f.target)).filter(name => !before.has(name)).sort();
    const expected = new Set([result.location, result.directory].filter(Boolean));
    assert.deepEqual(added, [...expected].map(name => path.basename(name)).sort());
    if (kind === 'zip') {
      const prefix = path.basename(result.location, '.zip');
      assert.equal(sha(await fs.readFile(result.location)), result.sha256);
      const entries = { ...result.fileHashes, '开始游戏.txt': sha(zip.INSTRUCTIONS) };
      const hashes = Object.fromEntries(Object.entries(entries).map(([name, digest]) => [prefix + '/' + name, digest]));
      assert.equal(await zip.verifyZip(result.location, hashes, require('yauzl')), result.fileCount);
      if (!keepDirectory) {
        assert.equal(result.directory, null);
        await assert.rejects(fs.stat(f.exportRoot), { code: 'ENOENT' });
        await assert.rejects(playDelivery(result, { openPath: assert.fail }), /解压 ZIP/);
        continue;
      }
    }
    const archive = path.join(result.directory, 'resources/app.asar');
    try {
      const files = asar.listPackage(archive, { isPack: false }).map(name => name.replaceAll('\\', '/'));
      assert(!files.some(name => /makenovel-asset-credits|upstream|webgal-serviceworker/.test(name)));
      assert.deepEqual(asar.extractFile(archive, path.normalize('public/' + scene)), await fs.readFile(f.file(scene)));
      assert.equal(JSON.parse(asar.extractFile(archive, path.normalize('public/manifest.json'))).name, f.context.gameName);
    } finally {
      asar.uncache(archive);
    }
    assert(!Object.hasOwn(result.fileHashes, 'makenovel-export.json'));
    const launches = [];
    await playDelivery(result, { openPath: async file => { launches.push(file); return ''; } });
    assert.deepEqual(launches, [path.join(result.directory, 'WebGAL.exe')]);
  }
});

test('a changed runtime invalidates the earlier ZIP review before any output is created', async t => {
  const f = await windowsProject(t);
  const plan = await f.check();
  await fs.appendFile(path.join(f.shell, 'resources/app/main.js'), 'changed');
  await assert.rejects(f.submit(plan), /变化|更改|改变|变动/);
  assert.deepEqual(await fs.readdir(f.target), []);
  await assert.rejects(fs.stat(f.exportRoot), { code: 'ENOENT' });
  await assert.rejects(fs.stat(f.file(f.context.manifest.MANIFEST_PATH)), { code: 'ENOENT' });
});

test('custom engine ZIP and directory ship identical files, including the native sidecar but no Studio records', async t => {
  const f = await windowsProject(t);
  await f.put('index.html', '<html>custom</html>');
  await f.put('manifest.json', '{"name":"Custom name"}');
  await f.put('design.css', 'body{margin:0}');
  await f.put('makenovel-figure-layouts/plan.json', '{"private":true}');
  await f.put('icons/electron/icon.ico', 'icon');
  const plan = await f.check();
  assert.equal(plan.customEngine, true);
  assert.equal(plan.counts.error, 0, JSON.stringify(plan.issues));
  const single = await f.submit(plan);
  const entries = await readEntries(single.location, require('yauzl'));
  f.context.kind = 'directory';
  const directory = await f.submit(await f.check());
  assert.equal(single.manifestHash, directory.manifestHash);
  assert.deepEqual([...entries.keys()].sort(), [...Object.keys(directory.fileHashes), '开始游戏.txt'].sort());
  for (const [name, hash] of Object.entries(directory.fileHashes)) {
    if (name !== 'resources/app.asar') assert.equal(sha(entries.get(name)), hash, name);
  }
  const asar = require('@electron/asar');
  const native = 'node_modules/steamworks.js/dist/win64/native.node';
  const archive = path.join(f.temp, 'check.asar');
  const sidecar = path.join(archive + '.unpacked', native);
  await fs.mkdir(path.dirname(sidecar), { recursive: true });
  await fs.writeFile(sidecar, entries.get('resources/app.asar.unpacked/' + native));
  await fs.writeFile(archive, entries.get('resources/app.asar'));
  function inventory(file) {
    const contents = new Map();
    try {
      for (const name of asar.listPackage(file, { isPack: false })) {
        const relative = name.replaceAll('\\', '/').replace(/^\/+/, '');
        const stat = asar.statFile(file, path.normalize(relative), false);
        if ('files' in stat) continue;
        assert.equal(Boolean(stat.unpacked), relative === native, relative);
        const bytes = asar.extractFile(file, path.normalize(relative));
        assert.equal(sha(bytes), stat.integrity.hash, relative);
        contents.set(relative, bytes);
      }
    } finally { asar.uncache(file); }
    return contents;
  }
  const original = inventory(path.join(directory.directory, 'resources/app.asar'));
  assert.deepEqual(inventory(archive), original);
  assert.equal(original.get('public/design.css').toString(), 'body{margin:0}');
  assert.equal(JSON.parse(original.get('public/manifest.json')).name, 'Custom name');
  assert(![...original.keys()].some(key => /makenovel-asset-credits|makenovel-figure-layouts|makenovel-export/.test(key)));
});

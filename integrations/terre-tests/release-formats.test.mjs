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
  return { ...f, shell, exportRoot, shared };
}

test('never reseal when the final Windows delivery would contain the intermediate export', async t => {
  const f = await windowsProject(t);
  const manifest = f.file('game/makenovel-manifest.json');
  f.context.kind = 'directory';
  await assert.rejects(f.submit(await f.check(), { destination: f.temp }), /Exported_Games/);
  await assert.rejects(fs.stat(manifest), { code: 'ENOENT' });
  await fs.mkdir(f.exportRoot);
  f.context.kind = 'zip';
  await f.submit(await f.check());
  const original = await fs.readFile(manifest);
  await fs.appendFile(f.file(scene), '\n;change');
  await assert.rejects(f.submit(await f.check(), { destination: f.exportRoot, keepDirectory: true }), /Exported_Games/);
  assert.deepEqual(await fs.readFile(manifest), original);
  assert.deepEqual(await fs.readdir(f.exportRoot), []);
});

test('only a declared shared entry switches off editor sync in a published website', async t => {
  const f = await windowsProject(t);
  f.context.kind = 'web';
  f.context.exporter = require('./dist/src/Modules/manage-game/web-export.js');
  const original = '<html lang="zh-Hans" data-makenovel-host="runtime"><body>text</body></html>';
  const entry = path.join(f.shared, 'index.html');
  await fs.writeFile(entry, original);
  const publish = async () => {
    const report = await f.check();
    assert.equal(report.counts.error, 0);
    const output = await f.submit(report);
    const html = await fs.readFile(path.join(output.directory, 'index.html'), 'utf8');
    assert.equal(output.fileHashes['index.html'], sha(html));
    assert.equal(report.files.find(row => row.path === 'index.html').size, Buffer.byteLength(html));
    assert.equal(await fs.readFile(entry, 'utf8'), original);
    return html;
  };
  const site = original.replace('host="runtime"', 'host="static"');
  assert.equal(await publish(), site);
  const lib = path.join(f.shared, 'lib');
  await fs.mkdir(lib);
  await fs.writeFile(path.join(lib, 'live2d.min.js'), 'fixture one');
  assert.equal(await publish(), site);
  await fs.writeFile(path.join(lib, 'live2dcubismcore.min.js'), 'fixture two');
  assert.equal(await publish(), site.replace('host="static"', 'host="static" data-makenovel-live2d="on"'));
  await f.put('index.html', original);
  await f.put('manifest.json', '{"name":"custom"}');
  assert.equal(await publish(), original);
});

test('web delivery has independent review, custom icons, no Windows dependencies and no unlisted files', async t => {
  const f = await windowsProject(t);
  f.context.kind = 'web';
  f.context.exporter = require('./dist/src/Modules/manage-game/web-export.js');
  await fs.unlink(path.join(f.shell, 'WebGAL.exe'));
  await f.put('icons/web/logo.png', 'custom icon');
  const first = await f.check();
  assert.equal(first.counts.error, 0);
  assert(first.files.some(file => file.path === 'icons/logo.png'));
  assert(!first.files.some(file => file.scope === 'runtime'));
  await fs.appendFile(path.join(f.shared, 'index.html'), '<!--build-->');
  await assert.rejects(f.submit(first), /变化/);
  await assert.rejects(fs.stat(f.file('game/makenovel-manifest.json')), { code: 'ENOENT' });
  await f.put('game/docs/private/review.txt', 'not public');
  assert((await f.check()).issues.some(item => item.level === 'error' && item.where.endsWith('review.txt')));
  await fs.unlink(f.file('game/docs/private/review.txt'));
  await f.put('game/renamed.json', '{"format":"makenovel-asset-review","version":1}');
  assert((await f.check()).counts.error > 0);
  await fs.unlink(f.file('game/renamed.json'));
  const plan = await f.check();
  const result = await f.submit(plan, { includeCredits: true });
  assert.equal(result.kind, 'web');
  assert.equal(result.directory, result.location);
  assert.equal(result.fileCount, Object.keys(result.fileHashes).length);
  assert.deepEqual(plan.files.map(row => row.path).sort(), Object.keys(result.fileHashes).sort());
  for (const row of plan.files) assert.equal(row.size, (await fs.stat(path.join(result.directory, row.path))).size, row.path);
  assert.equal(result.fileHashes['icons/logo.png'], sha('custom icon'));
  assert(!Object.keys(result.fileHashes).some(name => /ledger|makenovel-asset-credits|upstream|WebGAL.exe/.test(name)));
  assert.equal(path.dirname(result.creditsFile), f.target);
  const preview = [];
  await playDelivery(result, { openPath: assert.fail }, checked => preview.push(checked.directory));
  assert.deepEqual(preview, [result.location]);
  await fs.writeFile(path.join(result.directory, 'added.txt'), 'change');
  await assert.rejects(playDelivery(result, { openPath: assert.fail }, assert.fail), /网页目录/);
});

test('a refused shell copy marks only the new export and preserves the original failure if marking is denied', async t => {
  const f = await windowsProject(t);
  f.context.kind = 'directory';
  const marker = 'MAKENOVEL_EXPORT_INCOMPLETE.txt';
  const cp = fs.cp;
  for (const collision of [false, true]) {
    const plan = await f.check();
    let output;
    fs.cp = async (src, dest, opts) => {
      if (src !== f.shell || path.dirname(dest) !== f.exportRoot) return cp(src, dest, opts);
      output = dest;
      if (collision) await fs.writeFile(path.join(dest, marker), 'keep', { flag: 'wx' });
      throw Object.assign(new Error('private path ' + dest), {
        syscall: 'copyfile', code: 'EACCES', path: path.join(f.shell, 'WebGAL.exe'),
      });
    };
    let denial;
    try {
      await assert.rejects(f.submit(plan), error => {
        denial = error.copyDenial;
        assert.deepEqual(denial, { stage: 'export', code: 'EACCES', file: 'WebGAL.exe', at: new Date(denial.at).toISOString() });
        assert(error.message.includes(output));
        return true;
      });
    } finally { fs.cp = cp; }
    assert.deepEqual(await fs.readdir(output), [marker]);
    assert.equal(await fs.readFile(path.join(output, marker), 'utf8'), collision ? 'keep'
      : `导出未完成，请勿运行或分发此目录。\n${denial.at} EACCES\n`);
    assert.deepEqual(await fs.readdir(f.target), []);
  }
  assert.equal((await fs.readdir(f.exportRoot)).length, 2);
});

test('one reviewed work produces a ZIP only, a directory or a ZIP with a playable copy', async t => {
  const f = await windowsProject(t);
  const asar = require('@electron/asar');
  let hash;
  for (const [kind, keepDirectory] of [['zip', false], ['directory', false], ['zip', true]]) {
    f.context.kind = kind;
    const plan = await f.check();
    assert.equal(plan.counts.error, 0, JSON.stringify(plan.issues));
    assert.equal(plan.files.filter(row => row.path === 'game/makenovel-manifest.json').length, 1);
    const before = new Set(await fs.readdir(f.target));
    const result = await f.submit(plan, { keepDirectory });
    hash ??= result.manifestHash;
    assert.equal(result.manifestHash, hash);
    assert.equal(result.bundledCredits, undefined);
    assert(!Object.hasOwn(result.fileHashes, '素材署名.txt'));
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

test('the same reviewed public text is included in all three Windows outputs only after consent', async t => {
  const f = await windowsProject(t);
  await f.setCredits({ credit: '绘图 · 森 / 森林工作室' });
  const name = '素材署名.txt';
  let reference;
  for (const [kind, keepDirectory] of [['directory', false], ['zip', true], ['zip', false]]) {
    f.context.kind = kind;
    const plan = await f.check();
    reference ??= plan.creditText;
    assert.equal(plan.creditText, reference);
    assert.match(reference, /森林工作室/);
    assert.doesNotMatch(reference, /private record|internal agreement|[a-f0-9]{64}/);
    assert.deepEqual(plan.creditEntry, { path: name, scope: 'credits', size: Buffer.byteLength(reference) });
    assert(!plan.files.some(entry => entry.path === name));
    const result = await f.submit(plan, { includeCredits: true, keepDirectory });
    assert.equal(result.creditsFile, undefined);
    assert.equal(result.bundledCredits, name);
    assert.equal(result.fileHashes[name], sha(reference));
    assert(!Object.keys(result.fileHashes).some(key => key.includes('makenovel-asset-credits')));
    await assert.rejects(fs.stat(result.location + '-署名.txt'), { code: 'ENOENT' });
    if (kind === 'zip') {
      const entries = await readEntries(result.location, require('yauzl'));
      assert.equal(entries.size, result.fileCount);
      assert.deepEqual(entries.get(name), Buffer.from(reference));
    }
    if (result.directory) {
      const text = path.join(result.directory, name);
      assert.equal(await fs.readFile(text, 'utf8'), reference);
      await fs.appendFile(text, 'changed');
      await assert.rejects(playDelivery(result, { openPath: assert.fail }), /交付目录/);
    }
  }
});

test('a case-insensitive credits conflict is rejected before sealing or staging a Windows game', async t => {
  const f = await windowsProject(t);
  await fs.writeFile(path.join(f.shell, '素材署名.TXT'), 'from template');
  for (const kind of ['directory', 'zip']) {
    f.context.kind = kind;
    const plan = await f.check();
    await assert.rejects(f.submit(plan, { includeCredits: true }), /署名.*冲突/);
    await assert.rejects(fs.stat(f.file(f.context.manifest.MANIFEST_PATH)), { code: 'ENOENT' });
    await assert.rejects(fs.stat(f.exportRoot), { code: 'ENOENT' });
    assert.deepEqual(await fs.readdir(f.target), []);
  }
});

test('changing just a private registration during compression prevents publication of stale public credits', async t => {
  const f = await windowsProject(t);
  const plan = await f.check();
  f.context.zip = { ...zip, async createZip(options) {
    await zip.createZip(options);
    await f.setCredits({ source: 'edited privately during export' });
  } };
  await assert.rejects(f.submit(plan, { includeCredits: true }), {
    message: '作者作品的文件内容发生变化：makenovel-asset-credits.json',
  });
  const pending = await fs.readdir(f.target);
  assert.equal(pending.length, 1);
  assert(pending[0].endsWith('.partial'));
  assert.deepEqual(await fs.readdir(f.context.logRoot), []);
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

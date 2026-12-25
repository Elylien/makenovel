'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { createHash } = require('node:crypto');
const asar = require(require.resolve('@electron/asar', { paths: [path.resolve(__dirname, '../vendor/WebGAL_Terre/packages/terre2')] }));
const { findLatestExport, deliverExport, snapshot, INCOMPLETE } = require('./deliver-export.cjs');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

async function write(name, value) { await fs.mkdir(path.dirname(name), { recursive: true }); await fs.writeFile(name, value); }
async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'makenovel-delivery-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const exportRoot = path.join(root, 'author', 'Exported_Games');
  const shellRoot = path.join(root, 'shell');
  const source = path.join(exportRoot, '雨后-2026-10-30T01-02-03-456Z-1234abcd');
  const parent = path.join(root, 'delivery'); const logRoot = path.join(root, 'logs');
  const seal = { projectId: 'project-original', manifestHash: 'a'.repeat(64) };
  await fs.mkdir(parent); await fs.mkdir(logRoot);
  await write(path.join(shellRoot, 'WebGAL.exe'), 'shell-exe');
  await write(path.join(shellRoot, 'd3dcompiler_47.dll'), 'shell-dll');
  await write(path.join(shellRoot, 'resources/app/main.js'), 'main');
  await write(path.join(shellRoot, 'resources/app/preload.js'), 'preload');
  await write(path.join(shellRoot, 'resources/app/package.json'), '{}');
  await write(path.join(shellRoot, 'resources/app/node_modules/steamworks.js/dist/win64/native.node'), 'native');
  await fs.cp(shellRoot, source, { recursive: true });
  const app = path.join(source, 'resources/app');
  await write(path.join(app, 'public/game/makenovel-manifest.json'), JSON.stringify(seal));
  await write(path.join(app, 'public/game/scene/start.txt'), '林:原始对白;');
  await write(path.join(app, 'public/index.html'), '<html>game</html>');
  const archive = path.join(source, 'resources/app.asar');
  await asar.createPackageWithOptions(app, archive, { unpackDir: path.join('node_modules', 'steamworks.js', 'dist') });
  await fs.rm(app, { recursive: true });
  const verifiedArchiveFiles = asar.listPackage(archive, { isPack: false }).filter(name => !('files' in asar.statFile(archive, name.replace(/^[/\\]+/, ''), false))).length;
  const receipt = { schemaVersion: 1, status: 'success', outputDirectory: source, executable: path.join(source, 'WebGAL.exe'),
    ...seal, archiveSha256: hash(await fs.readFile(archive)), verifiedArchiveFiles };
  await write(path.join(source, 'makenovel-export.json'), JSON.stringify(receipt));
  const options = { exportRoot, shellRoot, gameName: '雨后', seal, asar };
  return { root, exportRoot, shellRoot, source, parent, logRoot, options, receipt };
}

test('delivery preserves every game file and keeps the receipt containing local author paths at the source', async t => {
  const f = await fixture(t);
  const original = await snapshot(f.source);
  const publicFiles = await snapshot(f.source);
  delete publicFiles['makenovel-export.json'];
  const verified = await findLatestExport(f.options);
  const result = await deliverExport({ verified, parent: f.parent, logRoot: f.logRoot });
  assert.deepEqual(await snapshot(result.destination), publicFiles);
  assert.deepEqual(await snapshot(f.source), original);
  assert.equal(result.fileCount, Object.keys(publicFiles).length);
  assert.equal(path.dirname(result.reportPath), f.logRoot);
  assert.equal(JSON.parse(await fs.readFile(result.reportPath, 'utf8')).status, 'success');
  const second = await deliverExport({ verified, parent: f.parent, logRoot: f.logRoot });
  assert.notEqual(result.destination, second.destination);
  assert.deepEqual(await snapshot(result.destination), publicFiles);
});

test('offline directory check is a sibling and excludes local paths, receipts and later edits', async t => {
  const { writeReleaseCheck } = require('./release-check.cjs');
  const f = await fixture(t);
  const verified = await findLatestExport(f.options);
  const copy = await deliverExport({ verified, parent: f.parent, logRoot: f.logRoot });
  const result = { ...copy, kind: 'directory', location: copy.destination, directory: copy.destination };
  const page = await writeReleaseCheck(result, parent => parent);
  assert.equal(page, copy.destination + '-核对.html');
  assert.deepEqual(await snapshot(copy.destination), Object.assign(Object.create(null), copy.fileHashes));
  const html = await fs.readFile(page, 'utf8');
  assert(!html.includes(path.basename(f.root)) && !html.includes('makenovel-export.json'));
  const { files, folder } = JSON.parse(html.match(/<script id="catalog" type="application\/json">(.+?)<\/script>/)[1]);
  assert.deepEqual(files, []);
  assert.equal(folder.kind, 'directory');
  assert.deepEqual(Object.fromEntries(folder.entries.map(e => [e.name, e.sha256])), copy.fileHashes);
  assert.equal(await writeReleaseCheck(result, parent => parent), page);
  await fs.writeFile(path.join(copy.destination, 'd3dcompiler_47.dll'), 'changed');
  await assert.rejects(writeReleaseCheck(result, parent => parent), /改变|更改/);
  assert.equal(await fs.readFile(page, 'utf8'), html);
});

test('directory checks revalidate the destination after rereading the game', async t => {
  const { writeReleaseCheck } = require('./release-check.cjs');
  const f = await fixture(t);
  const verified = await findLatestExport(f.options);
  const copy = await deliverExport({ verified, parent: f.parent, logRoot: f.logRoot });
  const result = { ...copy, kind: 'directory', location: copy.destination, directory: copy.destination };
  let checks = 0;
  await assert.rejects(writeReleaseCheck(result, parent => ++checks < 4 ? parent : f.root), /位置/);
  assert.deepEqual(await fs.readdir(f.parent), [path.basename(copy.destination)]);
});

test('a Windows delivery cannot write DLLs into a different author project or change its seal', async t => {
  const f = await fixture(t);
  const verified = await findLatestExport(f.options);
  const gamesRoot = path.join(f.root, 'author', 'games');
  const parent = path.join(gamesRoot, '另一作品', 'game', 'background');
  await fs.mkdir(parent, { recursive: true });
  await assert.rejects(deliverExport({ verified, gamesRoot, parent, logRoot: f.logRoot }), /作品库/);
  assert.deepEqual(await fs.readdir(parent), []);
});

test('a long name ending in an emoji at the truncation boundary can be delivered', async t => {
  const f = await fixture(t);
  const verified = await findLatestExport(f.options);
  const prefix = 'a'.repeat(79);
  verified.gameName = prefix + '🌧完';
  const result = await deliverExport({ verified, parent: f.parent, logRoot: f.logRoot });
  assert.ok(path.basename(result.destination).startsWith(prefix + '-delivery-'));
  assert.ok((await fs.stat(result.executable)).isFile());
});

test('incomplete newer exports are ignored and a different sealed revision is refused', async t => {
  const f = await fixture(t);
  await write(path.join(f.exportRoot, '雨后-2026-10-30T02-02-03-456Z-1234abcd/WebGAL.exe'), 'partial');
  assert.equal((await findLatestExport(f.options)).source, f.source);
  await assert.rejects(findLatestExport({ ...f.options, seal: { ...f.options.seal, manifestHash: 'b'.repeat(64) } }), /没有成功/);
  await assert.rejects(findLatestExport({ ...f.options, seal: { ...f.options.seal, projectId: 'other' } }), /没有成功/);
});

test('delivery finds a shortened output folder using the full work name in its receipt', async t => {
  const f = await fixture(t);
  const stem = '朝'.repeat(73);
  const gameName = '朝'.repeat(234) + '🌊';
  const otherName = '朝'.repeat(234) + '🌙';
  const source = path.join(f.exportRoot, `${stem}-2026-10-30T01-02-03-456Z-1234abcd`);
  const newer = path.join(f.exportRoot, `${stem}-2026-10-30T02-02-03-456Z-1234abcd`);
  await fs.rename(f.source, source);
  await fs.cp(source, newer, { recursive: true });
  await write(path.join(source, 'makenovel-export.json'), JSON.stringify({
    ...f.receipt, gameName, outputDirectory: source, executable: path.join(source, 'WebGAL.exe'),
  }));
  await write(path.join(newer, 'makenovel-export.json'), JSON.stringify({
    ...f.receipt, gameName: otherName, outputDirectory: newer, executable: path.join(newer, 'WebGAL.exe'),
  }));
  const verified = await findLatestExport({ ...f.options, gameName });
  assert.equal(verified.source, source);
});

test('receipt path spoofing cannot select an external export', async t => {
  const f = await fixture(t);
  await write(path.join(f.source, 'makenovel-export.json'), JSON.stringify({ ...f.receipt, outputDirectory: f.root }));
  await assert.rejects(findLatestExport(f.options), /没有成功/);
});

test('changed archive and missing or modified shell files block delivery', async t => {
  const f = await fixture(t);
  const archive = path.join(f.source, 'resources/app.asar');
  const original = await fs.readFile(archive);
  await fs.appendFile(archive, 'corrupt');
  await assert.rejects(findLatestExport(f.options), /已改变/);
  await fs.writeFile(archive, original);
  await fs.unlink(path.join(f.source, 'd3dcompiler_47.dll'));
  await assert.rejects(findLatestExport(f.options), /文件集合/);
  await write(path.join(f.source, 'd3dcompiler_47.dll'), 'wrong-dll');
  await assert.rejects(findLatestExport(f.options), /文件内容/);
});

test('changed unpacked native dependency is rejected', async t => {
  const f = await fixture(t);
  await fs.writeFile(path.join(f.source, 'resources/app.asar.unpacked/node_modules/steamworks.js/dist/win64/native.node'), 'wrong-native');
  await assert.rejects(findLatestExport(f.options), /模板不一致/);
});

test('special object-key filenames remain visible to exact package-file validation', async t => {
  const f = await fixture(t);
  await fs.writeFile(path.join(f.source, '__proto__'), 'unexpected content');
  assert.equal(Object.hasOwn(await snapshot(f.source), '__proto__'), true);
  await assert.rejects(findLatestExport(f.options), /文件集合/);
});

test('archive count and embedded work identity must match the receipt', async t => {
  const f = await fixture(t);
  await write(path.join(f.source, 'makenovel-export.json'), JSON.stringify({ ...f.receipt, verifiedArchiveFiles: 999 }));
  await assert.rejects(findLatestExport(f.options), /数量/);
});

test('nested destinations and directory junctions are rejected before copying', async t => {
  const f = await fixture(t); const verified = await findLatestExport(f.options);
  await assert.rejects(deliverExport({ verified, parent: f.source, logRoot: f.logRoot }), /目标文件夹/);
  await assert.rejects(deliverExport({ verified, parent: f.root, logRoot: f.logRoot }), /目标文件夹/);
  await fs.mkdir(path.join(f.source, 'nested'));
  await assert.rejects(deliverExport({ verified, parent: path.join(f.source, 'nested'), logRoot: f.logRoot }), /目标文件夹/);
  const linked = path.join(f.root, 'linked-parent');
  await fs.symlink(f.parent, linked, process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(deliverExport({ verified, parent: linked, logRoot: f.logRoot }), /链接目录/);
});

test('links inside source and through source ancestors cannot pull unrelated data', async t => {
  const f = await fixture(t);
  await fs.symlink(f.parent, path.join(f.source, 'linked'), process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(findLatestExport(f.options), /链接/);
  await fs.unlink(path.join(f.source, 'linked'));
  const alias = path.join(f.root, 'alias');
  await fs.symlink(path.dirname(f.exportRoot), alias, process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(findLatestExport({ ...f.options, exportRoot: path.join(alias, 'Exported_Games') }), /链接目录/);
});

test('edits after selection refuse delivery without creating a new output', async t => {
  const f = await fixture(t); const verified = await findLatestExport(f.options);
  await fs.appendFile(path.join(f.source, 'WebGAL.exe'), 'changed');
  await assert.rejects(deliverExport({ verified, parent: f.parent, logRoot: f.logRoot }), /已改变/);
  assert.deepEqual(await fs.readdir(f.parent), []);
});

test('source changes during copying keep a visibly incomplete diagnostic and preserve existing delivery', async t => {
  const f = await fixture(t); const verified = await findLatestExport(f.options);
  await write(path.join(f.parent, 'old', 'keep.txt'), 'KEEP');
  const originalCopy = fs.copyFile; let changed = false;
  fs.copyFile = async (...args) => { await originalCopy(...args); if (!changed) { changed = true; await fs.appendFile(args[0], 'changed'); } };
  try { await assert.rejects(deliverExport({ verified, parent: f.parent, logRoot: f.logRoot }), /交付未完成/); }
  finally { fs.copyFile = originalCopy; }
  const name = (await fs.readdir(f.parent)).find(item => item !== 'old');
  assert.ok((await fs.readFile(path.join(f.parent, name, INCOMPLETE), 'utf8')).includes('已改变'));
  assert.equal(await fs.readFile(path.join(f.parent, 'old', 'keep.txt'), 'utf8'), 'KEEP');
  assert.deepEqual(await fs.readdir(f.logRoot), []);
});

test('copy permission failure leaves diagnostics and never changes source', async t => {
  const f = await fixture(t); const verified = await findLatestExport(f.options);
  const originalCopy = fs.copyFile;
  fs.copyFile = async () => { throw Object.assign(new Error('EPERM controlled fixture'), { code: 'EPERM' }); };
  let denial;
  try { await assert.rejects(deliverExport({ verified, parent: f.parent, logRoot: f.logRoot }), error => {
    assert.match(error.message, /Windows 拒绝复制“[^”]+”（EPERM）。请检查写入权限和防护记录。\nEPERM controlled fixture/);
    denial = error.copyDenial;
    assert.equal(denial.stage, 'delivery');
    assert.equal(denial.code, 'EPERM');
    assert.equal(denial.file, path.basename(denial.file));
    assert.equal(denial.at, new Date(denial.at).toISOString());
    return true;
  }); }
  finally { fs.copyFile = originalCopy; }
  const [name] = await fs.readdir(f.parent);
  const marker = await fs.readFile(path.join(f.parent, name, INCOMPLETE), 'utf8');
  assert.ok(marker.includes('EPERM') && marker.includes(denial.at));
  assert.doesNotMatch(marker, /controlled fixture/);
  assert.deepEqual(await snapshot(f.source), verified.hashes);
});

test('exclusive target collision cannot overwrite an existing directory', async t => {
  const f = await fixture(t); const verified = await findLatestExport(f.options);
  const originalMkdir = fs.mkdir; let collision;
  fs.mkdir = async (...args) => {
    if (!collision && path.dirname(args[0]) === f.parent) {
      collision = args[0]; await originalMkdir(collision); await fs.writeFile(path.join(collision, 'keep.txt'), 'KEEP');
    }
    return originalMkdir(...args);
  };
  try { await assert.rejects(deliverExport({ verified, parent: f.parent, logRoot: f.logRoot }), /EEXIST/); }
  finally { fs.mkdir = originalMkdir; }
  assert.equal(await fs.readFile(path.join(collision, 'keep.txt'), 'utf8'), 'KEEP');
  assert.deepEqual(await fs.readdir(collision), ['keep.txt']);
});

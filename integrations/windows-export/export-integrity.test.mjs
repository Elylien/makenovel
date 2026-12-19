import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import integrity from './export-integrity.cjs';
import playerShell from '../player-shell/prepare-shell.cjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const terreRoot = path.join(root, 'vendor/WebGAL_Terre/packages/terre2');
const requireBackend = createRequire(path.join(terreRoot, 'package.json'));
process.env.TS_NODE_PROJECT = path.join(terreRoot, 'tsconfig.json');
requireBackend('ts-node/register/transpile-only');
const asar = requireBackend('@electron/asar');
const { WebgalFsService } = requireBackend('./src/Modules/webgal-fs/webgal-fs.service.ts');
const { writePlayerManifest } = requireBackend('./src/Modules/manage-game/player-engine-files.ts');
const scratch = path.join(root, '.scratch/windows-export-integrity-tests');
await fs.mkdir(scratch, { recursive: true });
const run = await fs.mkdtemp(path.join(scratch, 'run-'));
const { sha256, fileHashes, hashMapSignature, prepareExportExpectations, verifyFinalArchive, assertExportSourcesUnchanged } = integrity;
const config = { Game_name: '完整离线作品', Description: '原生描述' };
const write = async (rootPath, name, bytes) => {
  const target = path.join(rootPath, name);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, bytes);
};

test('the independent verifier tracks special object-key filenames', async () => {
  const dir = await fs.mkdtemp(path.join(run, 'keys-'));
  await write(dir, '__proto__', 'unexpected');
  assert.equal((await fileHashes(dir))['__proto__'], sha256('unexpected'));
});

async function fixture({ selfContained = false, missingManifest = false } = {}) {
  const dir = await fs.mkdtemp(path.join(run, 'case-'));
  const sourceRoot = path.join(dir, 'source');
  const templateRoot = path.join(dir, 'template');
  const shellRoot = path.join(dir, 'shell');
  const shellSourceRoot = path.join(dir, 'locked-wrapper');
  const receiptPath = path.join(dir, 'runtime-build.json');
  const engineRoot = selfContained ? sourceRoot : templateRoot;
  await write(sourceRoot, 'game/config.txt', 'Game_name:完整离线作品;\r\nDescription:原生描述;\r\n');
  await write(sourceRoot, 'game/scene/start.txt', '\uFEFF;作者注释\r\n测试员:对白;\r\n');
  const engine = {
    'index.html': selfContained ? '<html>custom engine</html>' : '<html>reviewed shared engine</html>',
    'manifest.json': '{"name":"WebGAL","short_name":"WebGAL","description":"WebGAL DEMO","unrelated":true}\r\n',
    'assets/main.js': selfContained ? 'CUSTOM_ENGINE' : 'REVIEWED_ENGINE',
    'webgal-engine.json': '{"version":"test"}',
    'webgal-serviceworker.js': 'WORKER',
  };
  for (const [name, bytes] of Object.entries(engine)) {
    if (missingManifest && name === 'manifest.json') continue;
    await write(engineRoot, name, bytes);
  }
  for (const [name, bytes] of Object.entries({ 'main.js': 'native main', 'preload.js': 'native preload', 'public/icon.ico': Buffer.from([1, 9, 3]), 'public/icon.png': Buffer.from([8, 2, 4]) })) {
    await write(shellSourceRoot, name, bytes);
    await write(path.join(shellRoot, 'resources/app'), name, bytes);
  }
  await write(shellSourceRoot, 'public/.gitkeep', '');
  const shellManifest = { name: 'webgal-electron-project', version: '1.0.0', main: 'main.js' };
  await write(shellSourceRoot, 'package.json', JSON.stringify(shellManifest));
  await write(path.join(shellRoot, 'resources/app'), 'package.json', JSON.stringify(shellManifest));
  if (!selfContained) {
    const engineFiles = await fileHashes(templateRoot);
    await fs.writeFile(receiptPath, JSON.stringify({ schemaVersion: 1, engineFiles, engineSha256: hashMapSignature(engineFiles) }));
  }
  const options = { sourceRoot, templateRoot, receiptPath, shellRoot, shellSourceRoot };
  return { ...options, dir, engineRoot, prepare: () => prepareExportExpectations(options) };
}

async function archive(f, { overrides = {}, omit = [], nativeConfig = config, name = 'final' } = {}) {
  const app = path.join(f.dir, name);
  const engineFiles = await fileHashes(f.engineRoot);
  const sourceFiles = await fileHashes(f.sourceRoot);
  const shellFiles = await fileHashes(path.join(f.shellRoot, 'resources/app'));
  for (const relative of Object.keys(shellFiles)) await write(app, relative, await fs.readFile(path.join(f.shellRoot, 'resources/app', relative)));
  const adapter = await playerShell.preparePlayerShellAdapter({ shellAppRoot: path.join(f.shellRoot, 'resources/app'), shellSourceRoot: f.shellSourceRoot });
  await playerShell.applyPlayerShellAdapter(app, adapter);
  for (const relative of Object.keys(engineFiles).filter((key) => !key.startsWith('game/'))) {
    if (relative === 'webgal-serviceworker.js' || omit.includes('public/' + relative)) continue;
    await write(app, 'public/' + relative, await fs.readFile(path.join(f.engineRoot, relative)));
  }
  for (const relative of Object.keys(sourceFiles).filter((key) => key.startsWith('game/'))) {
    if (!omit.includes('public/' + relative)) await write(app, 'public/' + relative, await fs.readFile(path.join(f.sourceRoot, relative)));
  }
  await writePlayerManifest(path.join(app, 'public/manifest.json'), nativeConfig);
  for (const [relative, bytes] of Object.entries(overrides)) await write(app, relative, bytes);
  const asarPath = path.join(f.dir, name + '.asar');
  await asar.createPackage(app, asarPath);
  return asarPath;
}

test('block non-public files before copying and at independent ASAR verification', async () => {
  for (const name of ['game/scene/draft.bak', 'game/notes/another.mnpkg', 'assets/another.MNPKG', 'assets/.env.local']) {
    const f = await fixture({ selfContained: !name.startsWith('game/') });
    const expectation = await f.prepare();
    await write(f.sourceRoot, name, 'internal');
    await assert.rejects(f.prepare(), error => error.code === 'INTERNAL_MATERIAL' && error.message.includes(name));
    const map = name.startsWith('game/') ? expectation.sourceHashes : expectation.engineHashes;
    map[name] = sha256('internal');
    const asarPath = await archive(f);
    assert.throws(() => verifyFinalArchive({ asar, asarPath, expectation, config }), { code: 'INTERNAL_MATERIAL' });
  }
});

test('custom engine files and game data cannot embed renamed Studio review reports', async () => {
  const report = JSON.stringify({ format: 'makenovel-asset-review', version: 1, gameName: 'test', items: [] });
  for (const name of ['assets/makenovel-asset-credits.json', 'assets/edited.json', 'game/other.json']) {
    const f = await fixture({ selfContained: true });
    const expectation = await f.prepare();
    await write(f.sourceRoot, name, report);
    await assert.rejects(f.prepare(), { code: 'INTERNAL_MATERIAL' });
    const asarPath = await archive(f);
    assert.throws(() => verifyFinalArchive({ asar, asarPath, expectation, config }), { code: 'INTERNAL_MATERIAL' });
  }
});

test('the original workspace move journal gates the CLI even when a staging profile has no journal', async () => {
  const f = await fixture();
  const expectation = await f.prepare();
  const base = await fs.realpath(f.dir);
  const workspaceId = sha256(process.platform === 'win32' ? base.toLowerCase() : base);
  const gameName = path.basename(f.sourceRoot);
  const data = JSON.stringify({ version: 1, workspaceId, gameName, files: [], path: 'game/background/a.png',
    destination: 'game/background/b.png' });
  const journal = path.join(path.dirname(base), '.makenovel-asset-moves', sha256(JSON.stringify([workspaceId, gameName])), sha256(data));
  await write(journal, 'record.json', data);
  await assert.rejects(f.prepare(), { code: 'MOVE_PENDING' });
  await assert.rejects(assertExportSourcesUnchanged(expectation), { code: 'MOVE_PENDING' });
  await write(journal, 'complete', '');
  await assertExportSourcesUnchanged(expectation);
});

test('current shared receipt, native manifest transformation and exact source bytes survive real ASAR packing', async () => {
  const f = await fixture(); const expectation = await f.prepare(); const asarPath = await archive(f);
  const result = verifyFinalArchive({ asar, asarPath, expectation, config });
  assert.equal(result.kind, 'reviewed-shared');
  assert.equal(result.inputEngineFiles, 5);
  assert.equal(result.verifiedPublicFiles, 8);
  assert.equal(Object.keys(result.gameFiles).length, 2);
  assert.equal(result.serviceWorkerAbsent, true);
  assert.equal(result.nativeManifestTransformVerified, true);
  assert.equal(result.playerShellAdapter.kind, 'makenovel-player-single-instance');
  assert.equal(JSON.parse(asar.extractFile(asarPath, 'package.json')).main, playerShell.ENTRY);
  await assertExportSourcesUnchanged(expectation);
});

test('stale shared template is rejected even when a current receipt exists', async () => {
  const f = await fixture(); await write(f.templateRoot, 'assets/main.js', 'OLD_ENGINE');
  await assert.rejects(f.prepare(), /Shared template versus runtime receipt bytes differ/);
});

test('unrecorded template files are rejected before export', async () => {
  const f = await fixture(); await write(f.templateRoot, 'assets/extra.js', 'extra');
  await assert.rejects(f.prepare(), /file set differs.*extra: assets\/extra.js/);
});

test('receipt whose engine map no longer matches its signature is rejected', async () => {
  const f = await fixture(); const receipt = JSON.parse(await fs.readFile(f.receiptPath, 'utf8'));
  receipt.engineFiles['index.html'] = sha256('substituted'); await fs.writeFile(f.receiptPath, JSON.stringify(receipt));
  await assert.rejects(f.prepare(), /Invalid runtime build receipt/);
});

test('expected game bytes alone are insufficient: extra game files are rejected', async () => {
  const f = await fixture(); const expectation = await f.prepare();
  const asarPath = await archive(f, { overrides: { 'public/game/scene/stale.txt': 'stale' } });
  assert.throws(() => verifyFinalArchive({ asar, asarPath, expectation, config }), /file set differs.*extra: game\/scene\/stale.txt/);
});

test('missing game files and changed engine bytes are both rejected', async () => {
  const f = await fixture(); const expectation = await f.prepare();
  const missing = await archive(f, { omit: ['public/game/scene/start.txt'], name: 'missing' });
  assert.throws(() => verifyFinalArchive({ asar, asarPath: missing, expectation, config }), /missing: game\/scene\/start.txt/);
  const changed = await archive(f, { overrides: { 'public/assets/main.js': 'stale engine' }, name: 'changed' });
  assert.throws(() => verifyFinalArchive({ asar, asarPath: changed, expectation, config }), /bytes differ: assets\/main.js/);
});

test('additional engine files and retained service worker are rejected', async () => {
  const f = await fixture(); const expectation = await f.prepare();
  for (const [name, extra] of [['extra', 'assets/unreviewed.js'], ['worker', 'webgal-serviceworker.js']]) {
    const asarPath = await archive(f, { overrides: { ['public/' + extra]: 'extra' }, name });
    assert.throws(() => verifyFinalArchive({ asar, asarPath, expectation, config }), /file set differs/);
  }
});

test('manifest verification rejects changes to unrelated fields', async () => {
  const f = await fixture(); const expectation = await f.prepare();
  const wrongManifest = { name: config.Game_name, short_name: config.Game_name, description: config.Description, unrelated: false };
  const asarPath = await archive(f, { overrides: { 'public/manifest.json': JSON.stringify(wrongManifest, null, 2) + '\n' } });
  assert.throws(() => verifyFinalArchive({ asar, asarPath, expectation, config }), /bytes differ: manifest.json/);
});

test('manifest verification preserves literal dollar tokens and an empty description', async () => {
  const f = await fixture(); const expectation = await f.prepare();
  const unusual = { Game_name: '作品 "夜话" $&', Description: '' };
  const asarPath = await archive(f, { nativeConfig: unusual });
  assert.equal(verifyFinalArchive({ asar, asarPath, expectation, config: unusual }).nativeManifestTransformVerified, true);
  assert.deepEqual(JSON.parse(asar.extractFile(asarPath, 'public/manifest.json')), {
    name: unusual.Game_name, short_name: unusual.Game_name, description: '', unrelated: true,
  });
});

test('verification of a valid intermediate archive does not accept a changed final archive', async () => {
  const f = await fixture(); const expectation = await f.prepare();
  const intermediate = await archive(f, { name: 'intermediate' });
  verifyFinalArchive({ asar, asarPath: intermediate, expectation, config });
  const final = await archive(f, { name: 'final', overrides: { 'public/game/scene/start.txt': 'copy corruption' } });
  assert.throws(() => verifyFinalArchive({ asar, asarPath: final, expectation, config }), /bytes differ: game\/scene\/start.txt/);
});

test('self-contained engine uses its own exact files without a shared receipt or engine replacement', async () => {
  const f = await fixture({ selfContained: true });
  await write(f.sourceRoot, 'custom-note.txt', 'preserved self-contained root file');
  const expectation = await f.prepare(); const asarPath = await archive(f);
  const result = verifyFinalArchive({ asar, asarPath, expectation, config });
  assert.equal(result.kind, 'self-contained'); assert.equal(result.runtimeReceiptSha256, null);
  assert.equal(result.runtimeEngineSha256, null);
  assert.equal(asar.extractFile(asarPath, path.join('public', 'assets', 'main.js')).toString(), 'CUSTOM_ENGINE');
});

test('the Windows CLI exporter excludes private author records and its verifier rejects an archive that leaks them',
  { skip: process.platform !== 'win32' }, async () => {
    const f = await fixture({ selfContained: true });
    const records = ['makenovel-asset-credits.json', 'makenovel-figure-layouts/portrait.json',
      '.makenovel-asset-credits.json.9e01b878-48fa-45f6-a446-d53a38dbc541.tmp'];
    for (const name of records) await write(f.sourceRoot, name, 'private author notes');
    await write(f.sourceRoot, 'assets/makenovel-asset-credits.json', 'custom player file');
    await write(f.sourceRoot, 'public-credits.txt', 'public attribution');
    const authorConfig = { Game_name: '海边 "夜话" $&', Description: '演出片尾 "你好" $& 与 WebGAL' };
    await write(f.sourceRoot, 'game/config.txt', `Game_name:${authorConfig.Game_name};\r\nDescription:${authorConfig.Description};\r\n`);
    const expectation = await f.prepare();

    // Run the same Terre service and shell adapter as export-with-terre.cjs,
    // directing only its logical paths and Explorer launch to the fixture.
    const shell = path.join(f.dir, 'assets/templates/WebGAL_Electron_Template');
    await fs.cp(f.shellRoot, shell, { recursive: true });
    await playerShell.applyPlayerShellAdapter(path.join(shell, 'resources/app'), expectation.playerShellAdapter);
    await fs.cp(f.sourceRoot, path.join(f.dir, 'public/games/fixture'), { recursive: true });
    const { ManageGameService } = requireBackend('./src/Modules/manage-game/manage-game.service.ts');
    const { ConsoleLogger } = requireBackend('@nestjs/common');
    const logger = new ConsoleLogger('ExportTest', { logLevels: ['error'] });
    const webFs = new WebgalFsService(logger);
    webFs.getPathFromRoot = logical => path.join(f.dir, logical);
    webFs.gamesRoot = () => path.join(f.dir, 'public/games');
    const service = new ManageGameService(logger, webFs);
    service.openExportDirectory = async () => {};
    const destination = path.join(f.dir, 'Exported_Games/fixture/electron-windows');
    await write(destination, 'resources/app/public/makenovel-figure-layouts/stale.json', 'old export');
    assert.equal(await service.exportGame('fixture', 'electron-windows'), true);
    const asarPath = path.join(destination, 'resources/app.asar');
    assert.equal(verifyFinalArchive({ asar, asarPath, expectation, config: authorConfig }).kind, 'self-contained');
    assert.deepEqual(JSON.parse(asar.extractFile(asarPath, 'public/manifest.json')), {
      name: authorConfig.Game_name, short_name: authorConfig.Game_name, description: authorConfig.Description, unrelated: true,
    });
    const entries = asar.listPackage(asarPath).map(name => name.replaceAll('\\', '/'));
    for (const name of [...records, 'makenovel-figure-layouts']) assert.ok(!entries.includes('/public/' + name), name);
    assert.equal(asar.extractFile(asarPath, path.join('public', 'assets/makenovel-asset-credits.json')).toString(), 'custom player file');
    assert.equal(asar.extractFile(asarPath, path.join('public', 'public-credits.txt')).toString(), 'public attribution');
    await assertExportSourcesUnchanged(expectation);

    const leaked = await archive(f, { name: 'leaked', nativeConfig: authorConfig });
    assert.throws(() => verifyFinalArchive({ asar, asarPath: leaked, expectation, config: authorConfig }), /extra: .*makenovel-asset-credits\.json/);
  });

test('missing manifest is explicitly rejected for shared and self-contained engines without writing a placeholder', async () => {
  for (const selfContained of [false, true]) {
    const f = await fixture({ selfContained, missingManifest: true });
    const before = await fileHashes(f.sourceRoot);
    await assert.rejects(f.prepare(), /Engine missing manifest.json/);
    await assert.rejects(fs.access(path.join(f.engineRoot, 'manifest.json')), { code: 'ENOENT' });
    assert.deepEqual(await fileHashes(f.sourceRoot), before);
  }
});

test('native manifest writing rejects missing templates without creating a placeholder', async () => {
  const dir = await fs.mkdtemp(path.join(run, 'native-missing-manifest-'));
  const manifestPath = path.join(dir, 'manifest.json');
  await assert.rejects(writePlayerManifest(manifestPath, config), { code: 'ENOENT' });
  await assert.rejects(fs.access(manifestPath), { code: 'ENOENT' });
});

test('source, template or receipt changes after snapshot invalidate completion', async () => {
  for (const kind of ['source', 'template', 'receipt']) {
    const f = await fixture(); const expectation = await f.prepare();
    if (kind === 'source') await write(f.sourceRoot, 'game/new.txt', 'late write');
    if (kind === 'template') await write(f.templateRoot, 'assets/main.js', 'late template');
    if (kind === 'receipt') await fs.appendFile(f.receiptPath, '\n');
    await assert.rejects(assertExportSourcesUnchanged(expectation), /Original author project|Shared template changed|Runtime receipt changed/);
  }
});

test('cached or final wrappers must match locked source, not merely their own cached copy', async () => {
  const f = await fixture(); const expectation = await f.prepare();
  const asarPath = await archive(f, { overrides: { 'preload.js': 'unexpected wrapper' } });
  assert.throws(() => verifyFinalArchive({ asar, asarPath, expectation, config }), /Final wrapper differs from locked source/);
  await write(path.join(f.shellRoot, 'resources/app'), 'main.js', 'changed cache');
  await assert.rejects(f.prepare(), /Cached wrapper differs from locked source/);
});

test('unreviewed cached shell public files cannot silently enter the package', async () => {
  const f = await fixture(); await write(path.join(f.shellRoot, 'resources/app'), 'public/extra.js', 'extra');
  await assert.rejects(f.prepare(), /Cached wrapper public assets file set differs/);
});

test('final ASAR must retain the guard, its provenance and its package entry', async () => {
  const f = await fixture(); const expectation = await f.prepare();
  for (const [name, bytes] of [
    [playerShell.ENTRY, 'unreviewed guard'],
    [playerShell.RECEIPT, '{}'],
    ['package.json', JSON.stringify({ name: 'webgal-electron-project', version: '1.0.0', main: 'main.js' })],
  ]) {
    const asarPath = await archive(f, { name: `changed-${name}`, overrides: { [name]: bytes } });
    assert.throws(() => verifyFinalArchive({ asar, asarPath, expectation, config }), /Final wrapper differs from locked source/);
  }
});

test('cached package name drift cannot silently redirect existing player data', async () => {
  const f = await fixture();
  await write(path.join(f.shellRoot, 'resources/app'), 'package.json', JSON.stringify({ name: 'new-profile', version: '1.0.0', main: 'main.js' }));
  await assert.rejects(f.prepare(), /package.json differs from the locked runtime manifest/);
});

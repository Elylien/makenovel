// Apply a source-tracked entry adapter to a disposable COPY of the locked shell.
// Keep the original main and preload intact and preserve the player profile.
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const { HELP_FILES } = require('../../desktop/help-window.cjs');

const ENTRY = 'makenovel-player-main.cjs';
const CLOSE = 'close-progress.cjs';
const CHECK_FILES = ['asset-check.cjs', 'asset-check-preload.cjs'];
const RECEIPT = 'makenovel-player-guard.json';
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const parse = bytes => JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''));

async function readPlain(filename) {
  if (!(await fs.lstat(filename)).isFile()) throw new Error(`Player shell input is not a plain file: ${filename}`);
  return fs.readFile(filename);
}

async function absent(filename) {
  try { await fs.lstat(filename); }
  catch (error) { if (error.code === 'ENOENT') return; throw error; }
  throw new Error(`Player shell adapter target already exists: ${filename}`);
}

async function preparePlayerShellAdapter({ shellAppRoot, shellSourceRoot }) {
  const baseAppRoot = await fs.realpath(shellAppRoot);
  const sourceHashes = {};
  async function input(filename) {
    const bytes = await readPlain(filename);
    sourceHashes[filename] = sha256(bytes);
    return bytes;
  }
  const originalHashes = {};
  for (const name of ['main.js', 'preload.js']) {
    const source = await input(path.join(shellSourceRoot, name));
    const cached = await input(path.join(shellAppRoot, name));
    if (!source.equals(cached)) throw new Error(`Cached wrapper differs from locked source: ${name}`);
    originalHashes[name] = sha256(source);
  }
  const sourcePackage = await input(path.join(shellSourceRoot, 'package.json'));
  const cachedPackage = await input(path.join(shellAppRoot, 'package.json'));
  const sourceManifest = parse(sourcePackage);
  const cachedManifest = parse(cachedPackage);
  // electron-builder 24.12.0 removes exactly these development-only fields.
  // Reject all other drift, including name/productName changes that move userData.
  const { build, scripts, devDependencies, ...runtimeManifest } = sourceManifest;
  if (runtimeManifest.main !== 'main.js' || !isDeepStrictEqual(cachedManifest, runtimeManifest))
    throw new Error('Cached wrapper package.json differs from the locked runtime manifest.');
  await absent(path.join(shellAppRoot, ENTRY));
  await absent(path.join(shellAppRoot, CLOSE));
  await absent(path.join(shellAppRoot, RECEIPT));
  const guardSource = path.join(__dirname, ENTRY);
  const guard = await input(guardSource);
  const close = await input(path.join(__dirname, CLOSE));
  const checks = {};
  for (const name of CHECK_FILES) {
    await absent(path.join(shellAppRoot, name));
    checks[name] = await input(path.join(__dirname, name));
  }
  const manual = {};
  for (const name of ['help-window.cjs', ...HELP_FILES.map(name => 'help/' + name)]) {
    await absent(path.join(shellAppRoot, name));
    manual[name] = await input(path.resolve(__dirname, '../../desktop', name));
  }
  await absent(path.join(shellAppRoot, 'help'));
  await input(__filename);
  const adaptedPackage = Buffer.from(JSON.stringify({ ...cachedManifest, main: ENTRY }, null, 2) + '\n');
  const receipt = {
    schemaVersion: 1, kind: 'makenovel-player-single-instance',
    originalEntry: 'main.js', adaptedEntry: ENTRY,
    upstreamMainPreserved: true, upstreamPreloadPreserved: true, playerDataLocationUnchanged: true,
    upstream: { ...originalHashes, sourcePackageSha256: sha256(sourcePackage), runtimePackageSha256: sha256(cachedPackage) },
    adapter: { source: 'integrations/player-shell/prepare-shell.cjs', sha256: sourceHashes[__filename] },
    guard: { source: `integrations/player-shell/${ENTRY}`, sha256: sha256(guard) },
    close: { source: `integrations/player-shell/${CLOSE}`, sha256: sha256(close) },
    checks: Object.fromEntries(CHECK_FILES.map(name => [name, { source: 'integrations/player-shell/' + name, sha256: sha256(checks[name]) }])),
    help: Object.fromEntries(Object.entries(manual).map(([name, data]) => [name, { source: 'desktop/' + name, sha256: sha256(data) }])),
    adaptedPackageSha256: sha256(adaptedPackage),
  };
  const files = {
    ...manual,
    ...checks,
    [CLOSE]: close,
    [ENTRY]: guard,
    [RECEIPT]: Buffer.from(JSON.stringify(receipt, null, 2) + '\n'),
    'package.json': adaptedPackage,
  };
  return {
    baseAppRoot, originalHashes: { ...originalHashes, 'package.json': sha256(cachedPackage) },
    sourceHashes, files, receipt,
    expectedHashes: { ...originalHashes, ...Object.fromEntries(Object.entries(files).map(([name, bytes]) => [name, sha256(bytes)])) },
  };
}

async function assertPlayerShellAdapterSourcesUnchanged(plan) {
  for (const [filename, expected] of Object.entries(plan.sourceHashes)) {
    if (sha256(await readPlain(filename)) !== expected) throw new Error(`Player shell adapter source changed: ${filename}`);
  }
}

async function applyPlayerShellAdapter(appRoot, plan) {
  if (await fs.realpath(appRoot) === plan.baseAppRoot) throw new Error('Never adapt the original cached player shell. Copy it first.');
  await assertPlayerShellAdapterSourcesUnchanged(plan);
  for (const [name, expected] of Object.entries(plan.originalHashes)) {
    if (sha256(await readPlain(path.join(appRoot, name))) !== expected) throw new Error(`Player shell copy changed before adaptation: ${name}`);
  }
  await absent(path.join(appRoot, ENTRY));
  await absent(path.join(appRoot, CLOSE));
  for (const name of CHECK_FILES) await absent(path.join(appRoot, name));
  await absent(path.join(appRoot, RECEIPT));
  await absent(path.join(appRoot, 'help-window.cjs'));
  // Exclusive create: never follow an existing help/ junction in a copied shell.
  await fs.mkdir(path.join(appRoot, 'help'));
  // Write the entry last. Any failed copy remains a diagnostic artifact only.
  for (const [name, bytes] of Object.entries(plan.files)) {
    await fs.writeFile(path.join(appRoot, name), bytes, { flag: name === 'package.json' ? 'w' : 'wx' });
  }
  for (const [name, expected] of Object.entries(plan.expectedHashes)) {
    if (sha256(await readPlain(path.join(appRoot, name))) !== expected) throw new Error(`Player shell adapter output differs: ${name}`);
  }
  return plan.receipt;
}

module.exports = { ENTRY, RECEIPT, preparePlayerShellAdapter, applyPlayerShellAdapter, assertPlayerShellAdapterSourcesUnchanged };

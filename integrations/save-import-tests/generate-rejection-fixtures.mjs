import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Generates inputs for native GUI testing. It never opens a real player profile,
// connects to a server, commits an import, or overwrites an existing output tree.
const root = fileURLToPath(new URL('../../', import.meta.url));
const usage = `Usage: node integrations/save-import-tests/generate-rejection-fixtures.mjs [options]
  --output NEW_DIRECTORY        Fixture and receipt directory; existing paths are refused
  --backup FILE                 Original native backup with 4 records and 3 save slots
  --baseline FILE               Native one-record before-import baseline
  --game DIRECTORY              Sealed source game matching the original native backup
  --help                        Print help without reading evidence or writing files

Defaults use the Round22 native backup and Round23 source game. All preflights
use isolated storage and local game bytes; no real profile or network is accessed.`;
const failUsage = message => { console.error(`${message}\n\n${usage}`); process.exit(2); };
if (process.argv.length === 3 && process.argv[2] === '--help') { console.log(usage); process.exit(0); }
const defaults = {
  output: 'docs/evidence/local/round24/import-fixtures',
  backup: 'docs/evidence/local/round22/native-player-backup.json',
  baseline: 'docs/evidence/local/round23/player-before-import.json',
  game: '.local/round23-author/games/audio-recovery',
};
const options = { ...defaults };
const supplied = new Set();
for (let i = 2; i < process.argv.length; i += 2) {
  const argument = process.argv[i];
  const key = argument.slice(2);
  if (!argument.startsWith('--') || !Object.hasOwn(options, key)) failUsage(`Unknown option: ${argument}`);
  if (!process.argv[i + 1] || process.argv[i + 1].startsWith('--')) failUsage(`Missing value for ${argument}`);
  if (supplied.has(key)) failUsage(`Repeated option: ${argument}`);
  supplied.add(key);
  options[key] = process.argv[i + 1];
}
const paths = Object.fromEntries(Object.entries(options).map(([key, value]) => [key, path.resolve(root, value)]));
try { await access(paths.output); throw new Error(`OUTPUT_EXISTS: Refusing existing fixture output: ${paths.output}`); }
catch (error) { if (error.code !== 'ENOENT') throw error; }
const sha256 = value => createHash('sha256').update(value).digest('hex');
const relative = value => path.relative(root, value).replaceAll('\\', '/');
const [backupBytes, baselineBytes] = await Promise.all([readFile(paths.backup), readFile(paths.baseline)]);
const original = JSON.parse(backupBytes);
const baseline = JSON.parse(baselineBytes);
const scope = structuredClone(original.payload.scope);
assert.deepEqual(baseline.payload.scope, scope, 'The baseline must belong to the source backup scope.');

const h = { WebGAL: { gameKey: '' }, hasLease: true, current: [], closeCount: 0, writeAttempts: 0 };
const forbiddenWrite = () => { h.writeAttempts++; throw new Error('This fixture generator forbids all player-storage writes.'); };
h.storage = { INDEXEDDB: 'isolated-idb', ready: async () => {}, driver: () => 'isolated-idb',
  config: key => key === 'name' ? 'isolated-fixture-database' : 'records', setItem: forbiddenWrite };
globalThis.__saveImportHarness = h;
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { locks: {} } });
globalThis.document = { baseURI: 'http://round24-fixture.invalid/' };
globalThis.indexedDB = { open() {
  const request = {};
  queueMicrotask(() => {
    request.result = { objectStoreNames: { contains: () => true }, close() { h.closeCount++; } };
    request.onsuccess();
  });
  return request;
} };
const fetched = new Map();
globalThis.fetch = async address => {
  const url = new URL(address, document.baseURI);
  assert.equal(url.origin, 'http://round24-fixture.invalid', 'Real network access is forbidden.');
  const requested = decodeURIComponent(url.pathname.slice(1));
  assert.ok(requested.startsWith('game/'), 'Only sealed game resources may be read.');
  const filename = path.resolve(paths.game, requested);
  assert.ok(filename.startsWith(paths.game + path.sep), 'Resource path must remain inside the sealed game.');
  const bytes = await readFile(filename);
  fetched.set(relative(filename), sha256(bytes));
  return new Response(bytes);
};

const require = createRequire(new URL('../../vendor/WebGAL/package.json', import.meta.url));
const { build } = require('esbuild');
const source = path.join(root, 'vendor/WebGAL/packages/webgal/src');
const transactionSource = path.join(source, 'Core/controller/storage/saveImportTransaction.ts').replaceAll('\\', '/');
const backupSource = path.join(source, 'Core/controller/storage/saveBackup.ts').replaceAll('\\', '/');
const verifiedEntry = path.join(root, 'integrations/save-import-tests/verified-entry.ts').replaceAll('\\', '/');
const ctx = 'const h=globalThis.__saveImportHarness;';
const stubs = {
  localforage: ctx + 'export default h.storage;',
  '@/Core/WebGAL': ctx + 'export const WebGAL=h.WebGAL;',
  './playerStorageSession': ctx + `export const hasPlayerStorageSession=n=>h.hasLease&&n===h.WebGAL.gameKey;
    export const trackPlayerWrite=p=>p;
    export const withExclusivePlayerImport=()=>{h.writeAttempts++;throw Error('Commit is forbidden');};
    export const setPlayerStorage=()=>{h.writeAttempts++;throw Error('Storage writes are forbidden');};`,
  '../../parser/sceneParser': `import {SCRIPT_CONFIG} from 'webgal-parser';
    export {SCRIPT_CONFIG,ADD_NEXT_ARG_LIST} from 'webgal-parser';
    export const scriptRegistry=Object.fromEntries(SCRIPT_CONFIG.map(c=>[c.scriptType,{scriptFunction(){}}]));`,
  '@/Core/parser/sceneParser': `export const SCRIPT_CONFIG=[{scriptString:'say',scriptType:0,scriptFunction(){}}];export const ADD_NEXT_ARG_LIST=[];`,
};
const bundle = await build({
  stdin: { contents: `export * from ${JSON.stringify(verifiedEntry)};
    export {captureSaveBackup,verifySaveBackup,decodePlayerBackupValue} from ${JSON.stringify(backupSource)};`,
    resolveDir: root, sourcefile: 'rejection-fixture-entry.ts', loader: 'ts' },
  bundle: true, platform: 'node', format: 'esm', target: 'node22', write: false, metafile: true,
  tsconfig: path.join(source, '../tsconfig.json'),
  plugins: [{ name: 'readonly-fixture-boundaries', setup(api) {
    api.onResolve({ filter: /.*/ }, args => {
      if (args.path === transactionSource) return { path: path.normalize(transactionSource), namespace: 'file' };
      if (Object.hasOwn(stubs, args.path)) return { path: args.path, namespace: 'stub' };
      if (args.path === './saveImportTransaction') return { path: 'transaction-adapter', namespace: 'stub' };
    });
    api.onLoad({ filter: /.*/, namespace: 'stub' }, args => ({ loader: 'ts', resolveDir: path.join(root, 'vendor/WebGAL'),
      contents: args.path === 'transaction-adapter' ? ctx + `
        export {belongsToImportNamespace,importRecordFingerprint,isSupportedImportKey} from ${JSON.stringify(transactionSource)};
        export const readImportRecords=async()=>structuredClone(h.current);
        export const commitImportRecords=()=>{h.writeAttempts++;throw Error('Commit is forbidden');};` : stubs[args.path] }));
  } }],
});
const api = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString('base64')}`);
await api.verifySaveBackup(original, scope);
await api.verifySaveBackup(baseline, scope);
const decoded = archive => archive.payload.records.map(record => ({ key: record.key, value: api.decodePlayerBackupValue(record.value) }));
const originalRecords = decoded(original);
const baselineRecords = decoded(baseline);
const rootRecord = originalRecords.find(record => !record.key.includes('-saves'));
assert.ok(rootRecord?.key.startsWith('makenovel-v1:'), 'A versioned source root is required.');
const namespace = rootRecord.key;
assert.equal(baselineRecords.length, 1, 'This matrix expects the exported one-record before-import baseline.');
assert.equal(baselineRecords[0].key, namespace);
h.current = structuredClone(baselineRecords);
h.WebGAL.gameKey = namespace;
assert.equal(await api.initializeSaveCompatibility('./game/config.txt', scope.legacyGameKey), namespace);
assert.equal(api.getSaveStatus().ready, true, api.getSaveStatus().error);
api.setSaveStorageEnabled(true);
const capture = async (records, fixtureScope = scope) => {
  const values = new Map(records.map(record => [record.key, record.value]));
  return api.captureSaveBackup({ keys: async () => [...values.keys()], getItem: async key => structuredClone(values.get(key)),
    setItem: forbiddenWrite }, fixtureScope);
};
const encodeJson = value => Buffer.from(JSON.stringify(value, null, 2) + '\n', 'utf8');
const foreignProject = 'd1195947-81ac-45ca-9028-cbe732c07f92';
assert.notEqual(foreignProject, scope.projectId);
const foreignScope = { ...scope, projectId: foreignProject };
const foreignNamespace = namespace.replace(scope.projectId, foreignProject);
const otherVersion = sha256('MakeNovel Round24 intentionally non-current manifest fixture');
assert.notEqual(otherVersion, namespace.split(':').at(-1));
const oldNamespace = `makenovel-v1:${scope.projectId}:${otherVersion}`;
const badChecksum = structuredClone(original);
badChecksum.checksum.value = original.checksum.value === '0'.repeat(64) ? '1'.repeat(64) : '0'.repeat(64);
const badSnapshotRows = structuredClone(originalRecords);
const damagedSlot = badSnapshotRows.find(record => record.key.endsWith('-saves-fast'));
assert.ok(damagedSlot, 'The historical fixture must include its native fast-save slot.');
damagedSlot.value.index = 999;
const fixtures = [
  { name: 'malformed-json', bytes: Buffer.from('{"payload":', 'utf8'), layer: 'JSON.parse', errorType: 'SyntaxError' },
  { name: 'checksum-mismatch', bytes: encodeJson(badChecksum), layer: 'backup checksum',
    expected: '备份摘要不匹配，文件可能损坏或被修改。', archiveValid: false },
  { name: 'valid-other-project', bytes: encodeJson(await capture([{ key: foreignNamespace, value: baselineRecords[0].value }], foreignScope)),
    layer: 'backup scope identity', expected: '备份格式或作品身份不匹配。', archiveValid: true, archiveScope: foreignScope },
  { name: 'valid-same-project-other-version', bytes: encodeJson(await capture([{ key: oldNamespace, value: baselineRecords[0].value }])),
    layer: 'current version record selection', expected: '备份没有当前作品版本的完整记录，不能跨版本或按旧位置迁移。', archiveValid: true },
  { name: 'valid-same-version', bytes: backupBytes, layer: 'complete production preflight', archiveValid: true },
  { name: 'valid-checksum-invalid-snapshot', bytes: encodeJson(await capture(badSnapshotRows)),
    layer: 'snapshot slot validation', expected: '存档位置、时间或缩略图格式无效。', archiveValid: true },
];
const results = [];
for (const fixture of fixtures) {
  const before = JSON.stringify(h.current);
  let input;
  let result;
  try { input = JSON.parse(fixture.bytes); }
  catch (error) {
    assert.equal(error.name, fixture.errorType);
    result = { accepted: false, errorType: error.name, message: error.message };
  }
  let archiveValidation = 'not applicable: malformed JSON';
  if (input) {
    try {
      await api.verifySaveBackup(input, fixture.archiveScope ?? scope);
      assert.equal(fixture.archiveValid, true);
      archiveValidation = 'passed with the archive own scope; checksum is correct';
    } catch (error) {
      assert.equal(fixture.archiveValid, false, `Unexpected archive rejection for ${fixture.name}: ${error.message}`);
      assert.equal(error.message, fixture.expected);
      archiveValidation = error.message;
    }
    try {
      const plan = await api.prepareSaveImport(input);
      assert.equal(fixture.expected, undefined, `Unexpected successful preflight: ${fixture.name}`);
      assert.equal(plan.recordCount, 4);
      assert.equal(plan.saveSlotCount, 3);
      result = { accepted: true, recordCount: plan.recordCount, saveSlotCount: plan.saveSlotCount,
        replacedRecordCount: plan.replacedRecordCount, removedRecordCount: plan.removedRecordCount,
        ignoredRecordCount: plan.ignoredRecordCount, manifestHash: plan.manifestHash };
    } catch (error) {
      assert.equal(error.message, fixture.expected, `Wrong rejection layer for ${fixture.name}`);
      result = { accepted: false, errorType: error.name, message: error.message };
    }
  }
  assert.equal(JSON.stringify(h.current), before);
  assert.equal(h.writeAttempts, 0);
  // Proves rejection does not poison the in-memory production preflight state.
  // Native file-picker retry/cancel and actual IndexedDB durability are separate GUI tests.
  const retry = await api.prepareSaveImport(original);
  assert.equal(retry.recordCount, 4);
  results.push({ file: `${fixture.name}.json`, sha256: sha256(fixture.bytes), bytes: fixture.bytes.length,
    expectedLayer: fixture.layer, expectedError: fixture.expected ?? fixture.errorType ?? null,
    archiveValidation, productionPreflight: result, subsequentValidPreflight: 'passed: 4 records, 3 slots',
    isolatedBaselineUnchanged: true });
}
assert.deepEqual(await readFile(paths.backup), backupBytes);
assert.deepEqual(await readFile(paths.baseline), baselineBytes);
assert.equal(sha256(fixtures.find(fixture => fixture.name === 'valid-same-version').bytes), sha256(backupBytes));
const productionInputs = [];
for (const name of Object.keys(bundle.metafile.inputs).sort()) {
  if (name.startsWith('stub:') || name === 'rejection-fixture-entry.ts') continue;
  const filename = path.resolve(root, name);
  productionInputs.push({ file: relative(filename), sha256: sha256(await readFile(filename)) });
}
const receipt = {
  format: 'makenovel-import-rejection-fixtures', schemaVersion: 1, createdAt: new Date().toISOString(), status: 'passed',
  command: 'node integrations/save-import-tests/generate-rejection-fixtures.mjs --output NEW_DIRECTORY',
  generator: { file: relative(fileURLToPath(import.meta.url)), sha256: sha256(await readFile(fileURLToPath(import.meta.url))) },
  sources: [paths.backup, paths.baseline].map((file, index) => ({ file: relative(file),
    sha256: sha256(index === 0 ? backupBytes : baselineBytes), unchangedAfterChecks: true })),
  target: { scope, namespace, sealedGame: relative(paths.game), baselineRecordCount: baselineRecords.length },
  boundaries: {
    production: ['backup serialization/checksum/scope validation', 'saveImport.prepareSaveImport',
      'manifest and asset hashes', 'snapshot compatibility and stage/scene preflight'],
    isolated: ['localforage and IndexedDB opening', 'storage lease/lock presence', 'transaction read returns cloned exported baseline',
      'scene parser command registry uses production webgal-parser config with inert executors'],
    noRealNetwork: true, noRealProfileAccess: true, noImportCommit: true, storageWriteAttempts: h.writeAttempts,
    notProven: ['native file dialog retry and cancel', 'native error wording wrapper', 'real IndexedDB rejection durability',
      'playability of foreign-project/other-version fixture (settings-only synthetic archives)'],
  },
  fixtures: results, sealedResourceHashes: [...fetched].map(([file, hash]) => ({ file, sha256: hash })), productionInputs,
};
await mkdir(path.dirname(paths.output), { recursive: true });
await mkdir(paths.output); // Atomic refusal if another process created the output during validation.
for (const fixture of fixtures) await writeFile(path.join(paths.output, `${fixture.name}.json`), fixture.bytes, { flag: 'wx' });
await writeFile(path.join(paths.output, 'receipt.json'), encodeJson(receipt), { flag: 'wx' });
console.log(JSON.stringify({ status: receipt.status, output: relative(paths.output), fixtures: results.map(result => ({
  file: result.file, accepted: result.productionPreflight.accepted, expectedLayer: result.expectedLayer,
  message: result.productionPreflight.message })), storageWriteAttempts: h.writeAttempts }, null, 2));

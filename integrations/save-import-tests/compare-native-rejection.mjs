import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Read-only comparison of exports produced by native UI actions. The verifier is
// bundled in memory; no running application or player profile is inspected.
const root = fileURLToPath(new URL('../../', import.meta.url));
const usage = `Usage: node integrations/save-import-tests/compare-native-rejection.mjs [options]
  --before FILE                 Native export before the GUI rejection/cancel steps
  --after FILE                  Native export after those steps
  --output NEW_FILE             Comparison receipt; existing files are refused
  --launch-receipt FILE          Native launch receipt identifying the tested executable
  --screenshot-prefix PREFIX    PNG filename prefix (default: reject-)
  --version VERSION             Operator-declared product version (default: 0.0.23)
  --fixtures FILE               Import-fixture receipt providing the verified scope
  --help                        Print this help without reading evidence or writing files

Defaults describe only the old 0.0.23 Round23 package run. A custom launch receipt
requires an explicit --version; the script does not infer executable versions.`;
const failUsage = message => { console.error(`${message}\n\n${usage}`); process.exit(2); };
if (process.argv.length === 3 && process.argv[2] === '--help') { console.log(usage); process.exit(0); }
const options = {
  before: 'docs/evidence/local/round24/reject-before.json',
  after: 'docs/evidence/local/round24/reject-after.json',
  fixtures: 'docs/evidence/local/round24/import-fixtures/receipt.json',
  'launch-receipt': 'docs/evidence/local/round24/reject-baseline-launch.json',
  output: 'docs/evidence/local/round24/native-rejection-comparison.json',
  'screenshot-prefix': 'reject-',
  version: '0.0.23',
};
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
if (supplied.has('launch-receipt') && !supplied.has('version')) failUsage('A custom --launch-receipt requires explicit --version to avoid mislabeling the tested package.');
if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(options.version)) failUsage('--version must be an explicit semantic version such as 0.0.24.');
if (!options['screenshot-prefix'] || /[\\/\x00-\x1f]/.test(options['screenshot-prefix'])) failUsage('--screenshot-prefix must be a nonempty filename prefix, not a path.');
const paths = Object.fromEntries(['before', 'after', 'fixtures', 'output'].map(key => [key, path.resolve(root, options[key])]));
paths.launch = path.resolve(root, options['launch-receipt']);
try { await fs.lstat(paths.output); throw new Error(`OUTPUT_EXISTS: Refusing existing comparison: ${paths.output}`); }
catch (error) { if (error.code !== 'ENOENT') throw error; }
const sha256 = value => createHash('sha256').update(value).digest('hex');
const relative = filename => path.relative(root, filename).replaceAll('\\', '/');
const inputs = await Promise.all(['before', 'after', 'fixtures', 'launch'].map(async name => {
  const bytes = await fs.readFile(paths[name]);
  return { name, bytes, json: JSON.parse(bytes), file: relative(paths[name]), sha256: sha256(bytes) };
}));
const input = Object.fromEntries(inputs.map(value => [value.name, value]));
assert.equal(typeof input.launch.json.executable, 'string', 'Launch receipt must identify the native executable.');
assert.equal(typeof input.launch.json.userData, 'string', 'Launch receipt must identify the isolated native profile path.');
const scope = input.fixtures.json.target.scope;
const require = createRequire(new URL('../../vendor/WebGAL/package.json', import.meta.url));
const { build } = require('esbuild');
const sourcePath = path.join(root, 'vendor/WebGAL/packages/webgal/src/Core/controller/storage/saveBackup.ts');
const bundle = await build({ entryPoints: [sourcePath], bundle: true, platform: 'node', format: 'esm', target: 'node22',
  write: false, metafile: true });
const production = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString('base64')}`);
const before = await production.verifySaveBackup(input.before.json, scope);
const after = await production.verifySaveBackup(input.after.json, scope);
assert.deepEqual(before.payload.scope, scope);
assert.deepEqual(after.payload.scope, scope);
assert.deepEqual(after.payload.records, before.payload.records, 'Native rejection/cancel must preserve every encoded record exactly.');
assert.deepEqual(after.payload.preserved, before.payload.preserved, 'Native rejection/cancel must preserve every retained archive exactly.');
const withoutExportTime = payload => { const { createdAt, ...rest } = payload; return rest; };
assert.deepEqual(withoutExportTime(after.payload), withoutExportTime(before.payload), 'Only top-level export time/checksum may differ.');
const decoded = archive => archive.payload.records.map(record => ({ key: record.key,
  value: production.decodePlayerBackupValue(record.value) }));
assert.deepEqual(decoded(after), decoded(before));
assert.equal(before.payload.records.length, 1, 'This native matrix must start from the one-record title-screen baseline.');
assert.equal(before.payload.records[0].key, input.fixtures.json.target.namespace);
const evidenceDirectory = path.dirname(paths.before);
const screenshots = [];
for (const name of (await fs.readdir(evidenceDirectory)).sort()) {
  if (!name.startsWith(options['screenshot-prefix']) || !name.endsWith('.png')) continue;
  const filename = path.join(evidenceDirectory, name);
  const bytes = await fs.readFile(filename);
  screenshots.push({ file: relative(filename), bytes: bytes.length, sha256: sha256(bytes) });
}
const uniqueScreenshots = new Set(screenshots.map(image => image.sha256)).size;
const sourceFiles = [];
for (const name of Object.keys(bundle.metafile.inputs).sort()) {
  const filename = path.resolve(root, name);
  sourceFiles.push({ file: relative(filename), sha256: sha256(await fs.readFile(filename)) });
}
for (const value of inputs) assert.deepEqual(await fs.readFile(paths[value.name]), value.bytes, 'Comparison inputs must remain unchanged.');
const report = {
  schemaVersion: 1, round: 24, createdAt: new Date().toISOString(), status: 'passed',
  phase: 'native rejected-import and cancellation data comparison',
  method: 'Read-only comparison of native GUI exports using the actual production verifySaveBackup and decoder bundled in memory. This is evidence comparison, not a new automated test suite or a new GUI run.',
  nativeProvenance: { launchReceipt: input.launch.file, executable: input.launch.json.executable,
    profilePathReportedByLaunch: input.launch.json.userData, profileReadByComparison: false,
    productVersionReportedByNativeOperator: options.version, packageOrigin: 'Executable identified in the supplied native launch receipt',
    versionDeclaration: supplied.has('version') ? 'explicit --version argument' : 'historical 0.0.23 default',
    boundary: `GUI observations are attributed only to the declared ${options.version} package and supplied launch receipt. This comparison neither launches an application nor independently infers an executable version.` },
  verifier: { exportedFunction: 'verifySaveBackup', sourceFiles,
    inMemoryBundleSha256: sha256(bundle.outputFiles[0].contents),
    generator: { file: relative(fileURLToPath(import.meta.url)), sha256: sha256(await fs.readFile(fileURLToPath(import.meta.url))) } },
  scope, namespace: input.fixtures.json.target.namespace,
  inputs: Object.fromEntries(inputs.map(value => [value.name, { file: value.file, bytes: value.bytes.length, sha256: value.sha256 }])),
  exports: Object.fromEntries(['before', 'after'].map(name => { const archive = input[name].json; return [name, {
    createdAt: archive.payload.createdAt, checksum: archive.checksum, checksumVerified: true, scopeVerified: true,
    reason: archive.payload.reason, recordCount: archive.payload.records.length, preservedCount: archive.payload.preserved.length,
  }]; })),
  comparisons: { encodedRecordsDeepStrictEqual: true, decodedRecordsDeepStrictEqual: true, preservedArchivesDeepStrictEqual: true,
    allOtherPayloadFieldsDeepStrictEqual: true, ignoredOnly: ['payload.createdAt', 'checksum'], inputsUnchanged: true },
  uiEvidence: { directory: relative(evidenceDirectory), screenshotPrefix: options['screenshot-prefix'], screenshots, screenshotCount: screenshots.length,
    uniqueScreenshotHashes: uniqueScreenshots,
    warning: screenshots.length === 0 ? 'No PNG evidence matched the requested prefix; this report proves data equality only.' : uniqueScreenshots < screenshots.length
      ? 'Duplicate PNG hashes detected. These stored files cannot independently substantiate each named UI step. Use the native operator live CUA observations and corrected distinct evidence separately.' : null,
    observationSource: 'Native operator live CUA observations are separate. PNG filenames and hashes are recorded without treating this data comparison as proof of particular GUI actions.' },
  boundaries: ['No player profile or actual database opened', 'No import committed', 'No native GUI performed by comparison',
    'Current production verifier validates archived exports; GUI behavior remains attributed to the declared package and launch receipt',
    'Unchanged records prove this exported project scope only; no claim about unrelated database keys or physical storage durability'],
};
await fs.mkdir(path.dirname(paths.output), { recursive: true });
await fs.writeFile(paths.output, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify({ status: report.status, output: relative(paths.output), records: before.payload.records.length,
  preserved: before.payload.preserved.length, comparisons: report.comparisons,
  screenshotCount: screenshots.length, uniqueScreenshotHashes: uniqueScreenshots, warning: report.uiEvidence.warning }, null, 2));

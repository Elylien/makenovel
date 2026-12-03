const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { spawnSync } = require('node:child_process');

const terreRoot = path.resolve(__dirname, '../../vendor/WebGAL_Terre');
const backendRoot = path.join(terreRoot, 'packages/terre2');
const protocolEntry = path.join(terreRoot, 'packages/editor-preview-protocol/dist/cjs/index.js');
const lock = require('../../upstream.lock.json').upstreams.find((entry) => entry.name === 'WebGAL_Terre');
const head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: terreRoot, encoding: 'utf8' });
const lockHash = createHash('sha256').update(fs.readFileSync(path.join(terreRoot, 'yarn.lock'))).digest('hex');

if (head.status !== 0 || head.stdout.trim() !== lock.commit || lockHash.toUpperCase() !== lock.lockSha256) {
  console.error('Terre commit or yarn.lock differs from upstream.lock.json; review the version before testing.');
  process.exit(1);
}

if (!fs.existsSync(protocolEntry)) {
  console.error('Missing generated editor-preview protocol. Build Terre first; this runner never rebuilds shared outputs.');
  process.exit(1);
}

const jestEntry = require.resolve('jest/bin/jest', { paths: [backendRoot] });
const args = process.argv.slice(2);
const e2e = args[0] === '--e2e';
const env = { ...process.env };
if (e2e) {
  args.shift();
  const scratch = path.resolve(__dirname, '../../.scratch');
  fs.mkdirSync(scratch, { recursive: true });
  const fixture = fs.mkdtempSync(path.join(scratch, 'terre-api-e2e-'));
  env.WEBGAL_USER_DATA_ROOT = path.join(fixture, 'author');
  env.WEBGAL_LOG_ROOT = path.join(fixture, 'logs');
  env.WEBGAL_DESKTOP_MODE = '1';
  env.WEBGAL_OPEN_BROWSER = '0';
}
const result = spawnSync(process.execPath, [
  jestEntry,
  '--config', path.join(__dirname, 'jest.config.cjs'),
  '--runInBand',
  ...(e2e ? ['--rootDir', path.join(backendRoot, 'test'), '--testRegex', '\\.e2e-spec\\.ts$'] : []),
  ...args,
], { cwd: backendRoot, stdio: 'inherit', env });

if (result.error) {
  console.error(result.error.message);
}
process.exit(result.status ?? 1);

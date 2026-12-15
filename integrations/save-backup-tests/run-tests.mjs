import { createRequire } from 'node:module';
import { mkdir, readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../../', import.meta.url));
const require = createRequire(new URL('../../vendor/WebGAL/package.json', import.meta.url));
const { build } = require('esbuild');
const bundleRoot = path.join(root, '.scratch/save-backup-tests');
await mkdir(bundleRoot, { recursive: true });
const backupBuild = {
  entryPoints: [path.join(root, 'vendor/WebGAL/packages/webgal/src/Core/controller/storage/saveBackup.ts')],
  outfile: path.join(bundleRoot, 'saveBackup.mjs'),
  bundle: true, platform: 'node', format: 'esm', target: 'node22',
};
await build(backupBuild);
// Keep the same export, byte count and file check with a 4 KiB ceiling so
// recurring boundary tests do not allocate a full 256 MiB download.
await build({ ...backupBuild, outfile: path.join(bundleRoot, 'smallFileLimit.mjs'), plugins: [{
  name: 'small-backup-file-limit',
  setup(api) {
    api.onLoad({ filter: /[\\/]saveBackupSize\.ts$/ }, async ({ path: source }) => {
      const text = await readFile(source, 'utf8');
      const scaled = text.replace('const MAX_BACKUP_FILE_BYTES = 256 * 1024 * 1024;', 'const MAX_BACKUP_FILE_BYTES = 4096;');
      if (text === scaled) throw Error('Review the backup size fixture after changing the production ceiling.');
      return { contents: scaled, loader: 'ts' };
    });
  },
}] });
const run = spawnSync(process.execPath, ['--test', fileURLToPath(new URL('./save-backup.test.mjs', import.meta.url))], {
  stdio: 'inherit', env: { ...process.env, SAVE_BACKUP_TEST_BUNDLE: bundleRoot },
});
if (run.error) throw run.error;
process.exitCode = run.status ?? 1;

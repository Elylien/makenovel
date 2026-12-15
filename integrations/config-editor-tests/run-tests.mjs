import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root = fileURLToPath(new URL('../../', import.meta.url));
const require = createRequire(new URL('../../vendor/WebGAL_Terre/package.json', import.meta.url));
const out = path.join(root, '.scratch/config-editor-tests');
await mkdir(out, { recursive: true });
await require('esbuild').build({ entryPoints: [path.join(root, 'vendor/WebGAL_Terre/packages/origine2/src/pages/editor/Topbar/tabs/GameConfig/configEditing.ts')],
  outfile: path.join(out, 'config.mjs'), bundle: true, platform: 'node', format: 'esm', target: 'node22', alias: { 'webgal-parser': require.resolve('webgal-parser') } });
const result = spawnSync(process.execPath, ['--test', fileURLToPath(new URL('./config-editor.test.mjs', import.meta.url))], {
  stdio: 'inherit', env: { ...process.env, CONFIG_EDITOR_TEST_BUNDLE: path.join(out, 'config.mjs') },
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;

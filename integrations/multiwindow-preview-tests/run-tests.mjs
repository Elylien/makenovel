import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root = fileURLToPath(new URL('../../', import.meta.url));
const require = createRequire(new URL('../../vendor/WebGAL_Terre/package.json', import.meta.url));
const { build } = require('esbuild');
const out = path.join(root, '.scratch/multiwindow-preview-tests');
await mkdir(out, { recursive: true });
await build({
  entryPoints: {
    gateway: path.join(root, 'vendor/WebGAL_Terre/packages/terre2/src/Modules/websocket/websocketGateway.ts'),
    bridge: path.join(root, 'vendor/WebGAL_Terre/packages/origine2/src/utils/desktopBridge.ts'),
    runtime: path.join(root, 'vendor/WebGAL/packages/webgal/src/Core/util/syncWithEditor/runtime/previewSessionUrl.ts'),
  }, outdir: out, outExtension: { '.js': '.cjs' }, bundle: true, platform: 'node', format: 'cjs', target: 'node22',
  plugins: [{ name: 'nest-decorator-only', setup(api) {
    api.onResolve({ filter: /^@nestjs\/websockets$/ }, () => ({ path: 'nest', namespace: 'decorator' }));
    api.onLoad({ filter: /.*/, namespace: 'decorator' }, () => ({ contents: 'export const WebSocketGateway = () => target => target;', loader: 'js' }));
  } }],
});
const result = spawnSync(process.execPath, ['--test', fileURLToPath(new URL('./sessions.test.mjs', import.meta.url))], {
  stdio: 'inherit', env: { ...process.env, PREVIEW_SESSION_BUNDLE: out },
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;

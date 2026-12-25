import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { verifyRuntimeParser } from '../patch-tests/verify-runtime-parser.mjs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../../', import.meta.url));
const require = createRequire(new URL('../../vendor/WebGAL_Terre/package.json', import.meta.url));
const { build } = require('esbuild');
const out = path.join(root, '.scratch/director-session-tests');
await mkdir(out, { recursive: true });
const scene = path.join(root, 'vendor/WebGAL_Terre/packages/origine2/src/pages/editor/SceneDocument');
const runtime = await verifyRuntimeParser(root);
await build({
  entryPoints: {
    director: path.join(scene, 'directorSession.ts'),
    layout: path.join(scene, 'stageLayout.ts'),
    cues: path.join(scene, 'stageCues.ts'),
    timeline: path.join(scene, 'stageTimeline.ts'),
    edits: path.join(scene, 'stageEdits.ts'),
    assetNavigation: path.join(scene, '../../../components/Assets/assetNavigation.ts'),
    assetImport: path.join(scene, '../../../components/Assets/assetImport.ts'),
    navigation: path.join(scene, 'directorNavigation.ts'),
    document: path.join(scene, 'sceneDocument.ts'),
    graph: path.join(scene, 'graphicalSourceEdits.ts'),
    fileCommands: path.join(scene, '../GraphicalEditor/components/fileCommands.ts'),
    runtimeParser: path.join(runtime, 'packages/parser/src/index.ts'),
  },
  outdir: out, outExtension: { '.js': '.mjs' }, bundle: true, platform: 'browser', format: 'esm', target: 'es2022',
});
const tests = ['director-session', 'animation', 'layout', 'timeline', 'asset-navigation'].map(name => fileURLToPath(new URL('./' + name + '.test.mjs', import.meta.url)));
const result = spawnSync(process.execPath, ['--test', ...tests], {
  stdio: 'inherit', env: { ...process.env, DIRECTOR_SESSION_TEST_BUNDLE: out },
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;

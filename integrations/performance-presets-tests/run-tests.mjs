import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root = fileURLToPath(new URL('../../', import.meta.url));
const require = createRequire(new URL('../../vendor/WebGAL/package.json', import.meta.url));
const terreRequire = createRequire(new URL('../../vendor/WebGAL_Terre/package.json', import.meta.url));
const { build } = require('esbuild');
const source = path.join(root, 'vendor/WebGAL/packages/webgal/src');
const out = path.join(root, '.scratch/performance-presets-tests');
await mkdir(out, { recursive: true });
const mocks = {
  'Core/Modules/stage/stageStateManager.ts': 'export const stageStateManager=globalThis.__presetHarness.stage;',
  'Core/WebGAL.ts': 'export const WebGAL=globalThis.__presetHarness.WebGAL;',
  'store/store.ts': 'export const webgalStore={dispatch(){}};',
  'store/userDataReducer.ts': 'export const unlockCgInUserData=payload=>payload;',
  'Core/util/logger.ts': 'export const logger={debug(){},info(){},warn(){},error(){}};',
  'Core/controller/storage/storageController.ts': 'export const dumpToStorageFast=()=>{};',
  'Core/live2DCore.ts': 'export const baseBlinkParam={}; export const baseFocusParam={};',
  'Core/gameScripts/figureAssociatedAnimation.ts': 'export const setFigureAssociatedAnimation=()=>{};',
  'Core/controller/stage/pixi/PixiController.ts': "import {assignPixiTransform} from './stageEffectTransform';export default class PixiStage {static assignTransform(...args){assignPixiTransform(...args);}}",
  'Core/controller/stage/pixi/animations/timeline.ts': 'export const generateTimelineObj=(timeline,target,duration)=>({timeline,target,duration});',
};
await build({ entryPoints: [fileURLToPath(new URL('./runtime-entry.ts', import.meta.url))], outfile: path.join(out, 'runtime.mjs'),
  bundle: true, format: 'esm', platform: 'node', target: 'node22', tsconfig: path.join(source, '../tsconfig.json'),
  plugins: [{ name: 'preset-runtime-host', setup(b) { b.onLoad({ filter: /\.[tj]s$/ }, args => {
    const relative = path.relative(source, args.path).replaceAll('\\', '/');
    return relative in mocks ? { contents: mocks[relative], loader: 'ts' } : undefined;
  }); } }],
});
await build({ entryPoints: [fileURLToPath(new URL('./editor-entry.ts', import.meta.url))], outfile: path.join(out, 'editor.mjs'),
  // Match the package directory so both its entry and the native command enum resolve.
  bundle: true, format: 'esm', platform: 'node', target: 'node22',
  alias: { 'webgal-parser': path.dirname(terreRequire.resolve('webgal-parser/package.json')) } });
const result = spawnSync(process.execPath, ['--test', fileURLToPath(new URL('./presets.test.mjs', import.meta.url))], {
  stdio: 'inherit', env: { ...process.env, PERFORMANCE_PRESETS_TEST_BUNDLE: out },
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;

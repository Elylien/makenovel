import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../../', import.meta.url));
const require = createRequire(new URL('../../vendor/WebGAL/package.json', import.meta.url));
const { build } = require('esbuild');
const source = path.join(root, 'vendor/WebGAL/packages/webgal/src');
const out = path.join(root, '.scratch/player-hotkey-tests');
await mkdir(out, { recursive: true });

// Compile the production hook. Only the framework/lifecycle and game-step
// boundaries are substituted, so tests dispatch its real registered handlers.
const mocks = {
  react: 'export const useState=x=>[x,()=>{}];export const useCallback=f=>f;export const useRef=value=>({current:value});export const useEffect=f=>{const dispose=f();if(dispose)globalThis.__playerHotkey.cleanups.push(dispose);};',
  'react-redux': 'export const useDispatch=()=>action=>globalThis.__playerHotkey.dispatch(action);',
  '@/hooks/useGenSyncRef': 'export const useGenSyncRef=selector=>({get current(){const s=globalThis.__playerHotkey;return selector({GUI:s.gui.current,userData:{optionData:{keyBindings:s.bindings}}});}});',
  '@/hooks/useLifeCycle': 'export const useMounted=f=>f();export const useUnMounted=f=>globalThis.__playerHotkey.cleanups.push(f);export const useUpdated=()=>{};',
  '@/Core/controller/gamePlay/fastSkip': 'export const stopAll=()=>globalThis.__playerHotkey.stops++;export const startFast=()=>globalThis.__playerHotkey.fastStarts++;export const startTemporaryFast=()=>{};export const stopFast=()=>globalThis.__playerHotkey.fastStops++;',
  '@/Core/controller/gamePlay/nextSentence': 'export const nextSentence=()=>globalThis.__playerHotkey.next();',
  '@/Core/controller/storage/fastSaveLoad': 'export const fastSaveGame=()=>{};',
  '@/Core/controller/storage/storageController': 'export const setStorage=()=>globalThis.__playerHotkey.writes++;',
  '@/Core/WebGAL': 'export const WebGAL={gameKey:"fixture"};',
  '@/store/guiInterface': 'export const MenuPanelTag={Save:1,Load:2,Option:3,Flowchart:4};',
  '@/store/GUIReducer': 'export const setVisibility=value=>value;',
  '@/store/store': 'export const webgalStore={};',
  '@/store/userDataReducer': 'export const setOptionData=value=>value;',
  '@/UI/Backlog/backlog.module.scss': 'export default {};',
  'lodash/throttle': 'export default f=>f;',
};

await build({
  entryPoints: [path.join(source, 'hooks/useHotkey.tsx')],
  outfile: path.join(out, 'hook.mjs'),
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node22',
  tsconfig: path.join(source, '../tsconfig.json'),
  plugins: [{ name: 'player-hotkey-boundaries', setup(api) {
    api.onResolve({ filter: /.*/ }, args => Object.hasOwn(mocks, args.path)
      ? { path: args.path, namespace: 'mock' } : undefined);
    api.onLoad({ filter: /.*/, namespace: 'mock' }, args => ({ contents: mocks[args.path], loader: 'js' }));
  } }],
});

await build({
  entryPoints: [path.join(source, 'UI/Translation/useKeyboardLayer.ts')],
  outfile: path.join(out, 'keyboard-layer.mjs'), bundle: true, format: 'esm', platform: 'node', target: 'node22',
  plugins: [{ name: 'layer-effect', setup(api) {
    api.onResolve({ filter: /^react$/ }, args => ({ path: args.path, namespace: 'mock' }));
    api.onLoad({ filter: /.*/, namespace: 'mock' }, () => ({ contents: 'export const useEffect=f=>{globalThis.__layerCleanup=f();};' }));
  } }],
});

const tests = ['./hotkey.test.mjs', './keyboard-layer.test.mjs'].map(file => fileURLToPath(new URL(file, import.meta.url)));
const result = spawnSync(process.execPath, ['--test', ...tests], {
  stdio: 'inherit',
  env: { ...process.env, PLAYER_HOTKEY_BUNDLE: path.join(out, 'hook.mjs'),
    KEYBOARD_LAYER_BUNDLE: path.join(out, 'keyboard-layer.mjs') },
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;

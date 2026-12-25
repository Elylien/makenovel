import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root = fileURLToPath(new URL('../../', import.meta.url));
const require = createRequire(new URL('../../vendor/WebGAL/package.json', import.meta.url));
const { build } = require('esbuild');
const source = path.join(root, 'vendor/WebGAL/packages/webgal/src');
const out = path.join(root, '.scratch/save-import-ui-tests');
await mkdir(out, { recursive: true });
const mocks = {
  react: 'export const useState=(...a)=>globalThis.__importUi.useState(...a);export const useRef=(...a)=>globalThis.__importUi.useRef(...a);export const useEffect=(...a)=>globalThis.__importUi.useEffect(...a);',
  'react/jsx-runtime': 'export const Fragment="fragment";export const jsx=(type,props)=>({type,props});export const jsxs=jsx;',
  localforage: 'export default {getItem:(...a)=>globalThis.__importUi.read(...a)};',
  '@/Core/controller/storage/makenovelCompatibility': 'export const getSaveStatus=()=>globalThis.__importUi.status; export const localCopyVersion=()=>"hash"; export const isSaveStorageEnabled=()=>!globalThis.__importUi.readOnly;',
  '@/Core/controller/storage/saveBackup': `
    export const verifySaveBackup=(...a)=>globalThis.__importUi.verify(...a);
    export const listLocalSaveCopies=(...a)=>globalThis.__importUi.list(...a);
    export const readLocalSaveCopy=(...a)=>globalThis.__importUi.copy(...a);
  `,
  '@/Core/controller/storage/saveImport': 'export const preparePlayerReset=kind=>globalThis.__importUi.reset(kind);export const prepareSaveImport=(...a)=>globalThis.__importUi.prepare(...a);export const commitSaveImport=(...a)=>globalThis.__importUi.commit(...a);export const isSaveImportRestartRequired=()=>globalThis.__importUi.restart;export const getCompletedSaveImport=()=>globalThis.__importUi.completed;',
  './downloadBackup': 'export const downloadBackup=(...a)=>globalThis.__importUi.downloads.push(a);',
};
await build({
  entryPoints: [path.join(source, 'UI/SaveDataTools/SaveImportPanel.tsx')],
  outfile: path.join(out, 'panel.mjs'), bundle: true, format: 'esm', platform: 'node', target: 'node22',
  tsconfig: path.join(source, '../tsconfig.json'),
  plugins: [{ name: 'import-ui-boundaries', setup(api) {
    api.onResolve({ filter: /.*/ }, args => Object.hasOwn(mocks, args.path) ? {path: args.path, namespace: 'mock'} : undefined);
    api.onLoad({filter: /.*/, namespace: 'mock'}, args => ({contents: mocks[args.path], loader: 'js'}));
  }}],
});
const result=spawnSync(process.execPath,['--test',fileURLToPath(new URL('./panel.test.mjs',import.meta.url))],{
  stdio:'inherit',env:{...process.env,SAVE_IMPORT_UI_BUNDLE:path.join(out,'panel.mjs')},
});
if(result.error) throw result.error;
process.exitCode=result.status??1;

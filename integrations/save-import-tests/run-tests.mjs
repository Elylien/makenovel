import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../../', import.meta.url));
const require = createRequire(new URL('../../vendor/WebGAL/package.json', import.meta.url));
const { build } = require('esbuild');
const source = path.join(root, 'vendor/WebGAL/packages/webgal/src');
const out = path.join(root, '.scratch/save-import-tests');
await mkdir(out, { recursive: true });
const ctx = 'const h=globalThis.__saveImportHarness;';
const stubs = {
  'localforage': ctx + 'export default h.storage;',
  '@/Core/WebGAL': ctx + 'export const WebGAL=h.WebGAL;',
  './makenovelCompatibility': ctx + `
    export const captureSaveCompatibility=()=>h.enabled?h.meta:undefined;
    export const getSaveStatus=()=>({scope:h.scope,importInProgress:h.checking || h.committing});
    export const getSaveStorageEpoch=()=>h.epoch;
    export const isSaveStorageEnabled=()=>h.enabled;
    export const isSaveImportRestartRequired=()=>h.restart;
    export const getSaveUnavailableMessage=m=>m;
    export const setSaveStorageEnabled=v=>{h.enabled=v&&!h.restart;h.epoch++;};
    export const reportSaveError=e=>h.errors.push(e.message);
    export const startImportCheck=()=>{if(h.checking||h.restart)throw Error('正在恢复');h.checking=true;};
    export const cancelImportCheck=()=>{h.checking=false;};
    export const beginSaveImport=()=>{h.checking=false;h.committing=true;h.restart=true;h.enabled=false;h.epoch++;};
    export const finishSaveImport=v=>{h.committing=false;h.finished=v;};
    export const validateForSave=async()=>{h.versionChecks++;await h.validationGate;if(h.validationError)throw h.validationError;return h.meta;};
    export const createSnapshotPreflightValidator=async()=>{h.batchChecks++;return async s=>{
      h.checked.push(s);if(s.makenovel?.manifestHash!==h.meta.manifestHash)throw Error('快照版本不匹配');
      return {rawScene:'say:first;\\nsay:second;',sceneSources:new Map([['game/scene/parent.txt','say:parent;']])};
    };};
    export const assertCompatibleSnapshot=async()=>{};
    export const sha256=async()=>'';
    export const readVerifiedVocalAsset=async()=>new Blob();`,
  './playerStorageSession': ctx + `export const hasPlayerStorageSession=n=>h.hasLease&&n===h.WebGAL.gameKey;
    export const trackPlayerWrite=p=>p;
    export const waitForBackupWrites=async()=>{await h.writes;if(h.writeError)throw h.writeError;};
    export const withExclusivePlayerImport=async(n,fn)=>{h.exclusiveCalls++;if(h.lockError)throw h.lockError;return fn();};
    export const setPlayerStorage=()=>{throw Error('preflight must not write');};`,
  '../../parser/sceneParser': `export const SCRIPT_CONFIG=[{scriptString:'say',scriptType:0,scriptFunction(){}}];
    export const ADD_NEXT_ARG_LIST=[];export const scriptRegistry={0:SCRIPT_CONFIG[0],11:{scriptFunction(){}}};`,
  '@/Core/parser/sceneParser': `export const SCRIPT_CONFIG=[{scriptString:'say',scriptType:0,scriptFunction(){}}];export const ADD_NEXT_ARG_LIST=[];`,
};
const realTransaction = path.join(source, 'Core/controller/storage/saveImportTransaction.ts').replaceAll('\\', '/');
const buildOptions = {
  entryPoints: { api: path.join(source, 'Core/controller/storage/saveImport.ts'), backup: path.join(source, 'Core/controller/storage/saveBackup.ts'),
    transaction: realTransaction },
  outdir: out, outExtension: { '.js': '.mjs' }, bundle: true, platform: 'node', format: 'esm', target: 'node22',
  tsconfig: path.join(source, '../tsconfig.json'),
  plugins: [{ name: 'import-boundaries', setup(api) {
    api.onResolve({ filter: /.*/ }, args => {
      if (args.path === realTransaction) return { path: path.normalize(realTransaction), namespace: 'file' };
      if (Object.hasOwn(stubs, args.path)) return { path: args.path, namespace: 'stub' };
      if (args.path === './saveImportTransaction') return { path: 'transaction-adapter', namespace: 'stub' };
    });
    api.onLoad({ filter: /.*/, namespace: 'stub' }, args => ({ loader: 'ts', resolveDir:path.join(root,'vendor/WebGAL'), contents: args.path === 'transaction-adapter' ? ctx + `
      export {belongsToImportNamespace,importRecordFingerprint,isSupportedImportKey} from ${JSON.stringify(realTransaction)};
      export const readImportRecords=async()=>structuredClone(h.current);
      export const commitImportRecords=async(...args)=>{h.commitArgs=args;if(h.commitError)throw h.commitError;h.current=structuredClone(args[4]);};`
      : stubs[args.path] }));
  } }],
};
await build(buildOptions);
// The optional historical native fixture also runs the real manifest/hash/stage validators.
delete stubs['./makenovelCompatibility'];
stubs['../../parser/sceneParser'] = `import {SCRIPT_CONFIG} from 'webgal-parser';
  export {SCRIPT_CONFIG,ADD_NEXT_ARG_LIST} from 'webgal-parser';
  export const scriptRegistry=Object.fromEntries(SCRIPT_CONFIG.map(c=>[c.scriptType,{scriptFunction(){}}]));`;
await build({...buildOptions,entryPoints:{verified:path.join(root,'integrations/save-import-tests/verified-entry.ts')}});
const result = spawnSync(process.execPath, ['--test', fileURLToPath(new URL('./save-import.test.mjs', import.meta.url))], {
  stdio: 'inherit', env: { ...process.env, SAVE_IMPORT_TEST_BUNDLE: out },
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;

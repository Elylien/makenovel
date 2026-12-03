import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { REPO } from '../stage-demo/generate.mjs';

const requireRuntime = createRequire(new URL('../../vendor/WebGAL/package.json', import.meta.url));
const { build } = requireRuntime('esbuild');
const parserModule = requireRuntime('./packages/parser/build/cjs/index.cjs');
const source = path.join(REPO, 'vendor/WebGAL/packages/webgal/src');
const ctx = 'const h=globalThis.__integratedStoryHarness;';
const mocks = {
  'Core/WebGAL.ts': ctx + 'export const WebGAL=h.WebGAL;',
  'store/store.ts': ctx + 'export const webgalStore={getState:()=>({userData:{globalGameVar:{}}}),dispatch(){}};',
  'store/userDataReducer.ts': 'export const setScriptManagedGlobalVar=p=>p;',
  'Core/controller/storage/storageController.ts': 'export const dumpToStorageFast=()=>{};',
  'Core/Modules/stage/stageStateManager.ts': ctx + 'export const stageStateManager={getCalculationStageState:()=>h.stage,setStageVar:p=>{h.stage.GameVar[p.key]=p.value;}};',
  'Core/controller/gamePlay/runScript.ts': ctx + 'export const runScript=s=>h.run(s);',
  'Core/controller/gamePlay/nextSentence.ts': ctx + 'export const continueSentence=()=>h.continue();',
  'Core/controller/scene/sceneFetcher.ts': ctx + 'export const sceneFetcher=async url=>{const v=h.files.get(url.replace(/^\\.\\//,""));if(v===undefined)throw new Error("missing scene "+url);return v;};',
  'Core/parser/sceneParser.ts': ctx + 'export const sceneParser=(raw,name,url)=>h.parse(raw,name,url);',
  'Core/Modules/visualReadiness.ts': 'export const notifyVisualReadiness=()=>{};',
  'Core/util/prefetcher/assetsPrefetcher.ts': 'export const clearPrefetchLinks=()=>{};',
  'Core/util/prefetcher/progressPrefetcher.ts': 'export const prefetchCurrentSceneByProgress=()=>{};',
  'Core/util/logger.ts': ctx + 'export const logger={debug(){},warn(){},error:(...v)=>h.errors.push(v)};',
};
export async function loadRuntimeHarness() {
  const directory = path.join(REPO, '.scratch/integrated-story-tests');
  await fs.mkdir(directory, { recursive: true });
  const output = path.join(directory, 'runtime.mjs');
  await build({
    stdin: { contents: [
      "export { SceneManager } from './Core/Modules/scene';",
      "export { scriptExecutor, whenChecker } from './Core/controller/gamePlay/scriptExecutor';",
      "export { callSceneScript } from './Core/gameScripts/callSceneScript';",
      "export { returnScript } from './Core/gameScripts/returnScript';",
      "export { setVar, getValueFromState } from './Core/gameScripts/setVar';",
      "export { jumpToLabel } from './Core/gameScripts/label/jumpToLabel';",
      "export { assetSetter } from './Core/util/gameAssetsAccess/assetSetter';",
    ].join('\n'), resolveDir: source, loader: 'ts' },
    outfile: output, bundle: true, format: 'esm', platform: 'node', target: 'node22',
    tsconfig: path.join(source, '../tsconfig.json'),
    plugins: [{ name: 'integration-render-and-io-boundaries', setup(api) {
      api.onResolve({ filter: /.*/ }, args => {
        const absolute = args.path.startsWith('@/') ? path.join(source, args.path.slice(2)) :
          args.path.startsWith('.') ? path.resolve(args.resolveDir, args.path) : null;
        if (!absolute) return;
        const relative = path.relative(source, absolute).split(path.sep).join('/');
        const key = [relative, relative + '.ts', relative + '.tsx'].find(key => key in mocks);
        if (key) return { path: key, namespace: 'boundary' };
      });
      api.onLoad({ filter: /.*/, namespace: 'boundary' }, args => ({ contents: mocks[args.path], loader: 'ts' }));
    } }],
  });
  const h = globalThis.__integratedStoryHarness = { WebGAL: {}, errors: [] };
  const runtime = await import(pathToFileURL(output).href + '?test=' + Date.now());
  const parser = new parserModule.default(() => {}, runtime.assetSetter, parserModule.ADD_NEXT_ARG_LIST, parserModule.SCRIPT_CONFIG);
  const types = Object.fromEntries(parserModule.SCRIPT_CONFIG.map(s => [s.scriptString, s.scriptType]));
  h.parse = (raw, name, url) => parser.parse(raw.replace(/^\uFEFF/, ''), name, url);
  function reset(files) {
    h.files = new Map(files); h.errors = []; h.dialogues = []; h.snapshots = []; h.choice = null; h.ended = false;
    h.stage = { GameVar: {}, PerformList: [], bgName: '' };
    h.WebGAL.sceneManager = new runtime.SceneManager();
    h.WebGAL.gameplay = { isFastPreview: false, performController: { hasPendingBlockingStateCalculationPerform: () => Boolean(h.choice) } };
    h.WebGAL.readHistoryManager = { checkIsRead() {} };
    h.WebGAL.backlogManager = { saveCurrentStateToBacklog() {} };
    h.WebGAL.flowchartManager = { waitForCurrentSceneDialog() {} };
    const manager = h.WebGAL.sceneManager;
    manager.sceneData.currentScene = h.parse(files.get('game/scene/start.txt'), 'start.txt', './game/scene/start.txt');
    h.continue = () => runtime.scriptExecutor();
    h.run = s => {
      if (s.command === types.setVar) runtime.setVar(s);
      else if (s.command === types.callScene) runtime.callSceneScript(s);
      else if (s.command === types.return) runtime.returnScript(s);
      else if (s.command === types.choose) h.choice = s;
      else if (s.command === types.changeBg) h.stage.bgName = s.content;
      else if (s.command === types.say) {
        h.dialogues.push(s.content);
        h.snapshots.push(structuredClone({ content: s.content, scene: manager.sceneData, vars: h.stage.GameVar, background: h.stage.bgName }));
      } else if (s.command === types.end) h.ended = true;
    };
    return h;
  }
  async function advance() {
    runtime.scriptExecutor();
    for (let i = 0; i < 10 && h.WebGAL.sceneManager.sceneWritePromise; i++) await h.WebGAL.sceneManager.sceneWritePromise;
  }
  async function choose(index) {
    if (!h.choice) throw new Error('No active choice');
    const option = h.choice.content.split('|')[index];
    if (!option) throw new Error('Invalid choice');
    h.choice = null;
    if (!runtime.jumpToLabel(option.split(':')[1])) throw new Error('Missing choice target');
    await advance();
  }
  return { h, runtime, parser, types, reset, advance, choose };
}

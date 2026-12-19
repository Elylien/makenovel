import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const requireRuntime = createRequire(new URL('../../vendor/WebGAL/package.json', import.meta.url));
const { build } = requireRuntime('esbuild');
const parserModule = requireRuntime('./packages/parser/build/cjs/index.cjs');
const source = path.join(root, 'vendor/WebGAL/packages/webgal/src');
const ctx = 'const h=globalThis.__conditionalRuntimeHarness;';
const mocks = {
  'Core/WebGAL.ts': ctx + 'export const WebGAL=h.WebGAL;',
  'store/store.ts': ctx + 'export const webgalStore={getState:()=>({userData:{globalGameVar:h.globalVars}}),dispatch:p=>{h.globalVars[p.key]=p.value;}};',
  'store/userDataReducer.ts': 'export const setScriptManagedGlobalVar=p=>p;',
  'Core/controller/storage/storageController.ts': 'export const dumpToStorageFast=()=>{};',
  'Core/Modules/stage/stageStateManager.ts': ctx + 'export const stageStateManager={getCalculationStageState:()=>h.stage,setStage:(key,value)=>{h.stage[key]=value},setStageVar:p=>{h.stage.GameVar[p.key]=p.value;}};',
  'Core/controller/gamePlay/runScript.ts': ctx + 'export const runScript=s=>h.run(s);',
  'Core/controller/gamePlay/nextSentence.ts': ctx + 'export const continueSentence=()=>h.continue();',
  'Core/controller/scene/sceneFetcher.ts': ctx + 'export const sceneFetcher=async url=>{h.fetches.push(url);const v=h.files.get(url.replace(/^\\.\\//,""));if(v===undefined)throw new Error("missing scene "+url);return v;};',
  'Core/parser/sceneParser.ts': ctx + 'export const sceneParser=(raw,name,url)=>h.parse(raw,name,url);',
  'Core/gameScripts/choose/AiBranch.tsx': 'export const AiBranch=()=>null;',
  'Core/Modules/visualReadiness.ts': 'export const notifyVisualReadiness=()=>{};',
  'Core/util/prefetcher/assetsPrefetcher.ts': 'export const clearPrefetchLinks=()=>{};',
  'Core/util/prefetcher/progressPrefetcher.ts': 'export const prefetchCurrentSceneByProgress=()=>{};',
  'Core/util/logger.ts': ctx + 'export const logger={debug(){},warn:(...v)=>h.warnings.push(v),error:(...v)=>h.errors.push(v)};',
  'hooks/useSoundEffect.ts': ctx + 'export const useSEByWebgalStore=()=>({playSeEnter(){},playSeClick(){h.clickSounds++;}});',
  'hooks/useApplyStyle.ts': 'export default ()=>name=>name;',
  'hooks/useFontFamily.ts': 'export const useFontFamily=()=>"test-font";',
};
const packages = {
  react: 'export default {createElement:(type,props,...children)=>({type,props:{...props,children}})};',
  'react/jsx-runtime': 'export const jsx=(type,props)=>({type,props:props??{}});export const jsxs=jsx;export const Fragment="fragment";',
  'react-dom': ctx + 'export default {render:tree=>{h.tree=h.render(tree);}};',
  'react-redux': 'export const Provider=props=>props.children;',
};

/**
 * Executes production parsing, conditions, choose rendering/callbacks, variables,
 * label control flow and asynchronous scene stack operations. React's host renderer,
 * sound/storage/assets, scene file IO and perform commit are boundary doubles.
 * Dialogue and end are observations, not a claim of canvas/title-screen testing.
 */
export async function loadConditionalRuntimeHarness() {
  const directory = path.join(root, '.scratch/conditional-runtime-tests');
  await fs.mkdir(directory, { recursive: true });
  const output = path.join(directory, `runtime-${process.pid}.mjs`);
  await build({
    stdin: { contents: [
      "export { SceneManager } from './Core/Modules/scene';",
      "export { scriptExecutor, whenChecker } from './Core/controller/gamePlay/scriptExecutor';",
      "export { choose } from './Core/gameScripts/choose';",
      "export { callSceneScript } from './Core/gameScripts/callSceneScript';",
      "export { changeSceneScript } from './Core/gameScripts/changeSceneScript';",
      "export { returnScript } from './Core/gameScripts/returnScript';",
      "export { comment } from './Core/gameScripts/comment';",
      "export { setVar, getValueFromState } from './Core/gameScripts/setVar';",
      "export { assetSetter } from './Core/util/gameAssetsAccess/assetSetter';",
    ].join('\n'), resolveDir: source, loader: 'ts' },
    outfile: output, bundle: true, format: 'esm', platform: 'node', target: 'node22',
    tsconfig: path.join(source, '../tsconfig.json'),
    plugins: [{ name: 'conditional-render-and-io-boundaries', setup(api) {
      api.onResolve({ filter: /.*/ }, args => {
        if (Object.hasOwn(packages, args.path)) return { path: args.path, namespace: 'package-boundary' };
        if (args.path.endsWith('.scss')) return { path: 'styles', namespace: 'package-boundary' };
        const absolute = args.path.startsWith('@/') ? path.join(source, args.path.slice(2)) :
          args.path.startsWith('.') ? path.resolve(args.resolveDir, args.path) : null;
        if (!absolute) return;
        const relative = path.relative(source, absolute).split(path.sep).join('/');
        const key = [relative, relative + '.ts', relative + '.tsx'].find(key => Object.hasOwn(mocks, key));
        if (key) return { path: key, namespace: 'source-boundary' };
      });
      api.onLoad({ filter: /.*/, namespace: 'source-boundary' }, args => ({ contents: mocks[args.path], loader: 'ts' }));
      api.onLoad({ filter: /.*/, namespace: 'package-boundary' }, args => ({ contents: packages[args.path] ?? 'export default {};', loader: 'js' }));
    } }],
  });
  const h = globalThis.__conditionalRuntimeHarness = { WebGAL: {}, errors: [] };
  const originalDocument = globalThis.document;
  globalThis.document = { getElementById: id => ({ id }) };
  const runtime = await import(pathToFileURL(output).href + '?test=' + Date.now());
  const parser = new parserModule.default(() => {}, runtime.assetSetter, parserModule.ADD_NEXT_ARG_LIST, parserModule.SCRIPT_CONFIG);
  const types = Object.fromEntries(parserModule.SCRIPT_CONFIG.map(s => [s.scriptString, s.scriptType]));
  h.parse = (raw, name, url) => parser.parse(raw.replace(/^\uFEFF/, ''), name, url);
  h.render = node => {
    if (Array.isArray(node)) return node.map(h.render);
    if (!node || typeof node !== 'object') return node;
    if (typeof node.type === 'function') return h.render(node.type(node.props));
    return { ...node, props: { ...node.props, children: h.render(node.props.children) } };
  };
  function choices() {
    const found = [];
    const visit = node => {
      if (Array.isArray(node)) { node.forEach(visit); return; }
      if (!node || typeof node !== 'object') return;
      if (typeof node.props?.onClick === 'function') found.push({
        text: node.props.children,
        enabled: node.props.className === 'Choose_item',
        click: node.props.onClick,
      });
      visit(node.props?.children);
    };
    visit(h.tree);
    return found;
  }
  function reset(files, { fastPreview = false } = {}) {
    h.files = new Map(files); h.fetches = []; h.errors = []; h.warnings = [];
    h.dialogues = []; h.snapshots = []; h.tree = null; h.choice = null;
    h.ended = false; h.clickSounds = 0; h.globalVars = {};
    h.stage = { GameVar: {}, PerformList: [], bgName: '' };
    const manager = h.WebGAL.sceneManager = new runtime.SceneManager();
    h.WebGAL.gameplay = { isFastPreview: fastPreview, performController: {
      hasPendingBlockingStateCalculationPerform: () => Boolean(h.choice),
      unmountPerform(name) {
        if (name !== 'choose' || !h.choice) throw new Error('Unexpected perform unmount: ' + name);
        const previous = h.choice; h.choice = null; previous.stopFunction();
      },
    } };
    h.WebGAL.readHistoryManager = { checkIsRead() {} };
    h.WebGAL.backlogManager = { saveCurrentStateToBacklog() {} };
    h.WebGAL.flowchartManager = { waitForCurrentSceneDialog() {} };
    manager.sceneData.currentScene = h.parse(h.files.get('game/scene/start.txt'), 'start.txt', './game/scene/start.txt');
    h.continue = () => runtime.scriptExecutor();
    h.run = sentence => {
      if (sentence.command === types.setVar) runtime.setVar(sentence);
      else if (sentence.command === types.callScene) runtime.callSceneScript(sentence);
      else if (sentence.command === types.changeScene) runtime.changeSceneScript(sentence);
      else if (sentence.command === types.return) runtime.returnScript(sentence);
      else if (sentence.commandRaw === 'comment') runtime.comment(sentence);
      else if (sentence.command === types.choose) {
        const perform = runtime.choose(sentence);
        if (perform.performName === 'choose') { h.choice = perform; perform.startFunction(); }
      } else if (sentence.command === types.say) {
        h.dialogues.push(sentence.content);
        h.snapshots.push(structuredClone({ content: sentence.content, scene: manager.sceneData, vars: h.stage.GameVar }));
      } else if (sentence.command === types.end) h.ended = true;
      else if (sentence.command !== types.label) throw new Error('Unexpected command in branch fixture: ' + sentence.commandRaw);
    };
    return h;
  }
  async function settle() {
    for (let i = 0; i < 20; i++) {
      const pending = h.WebGAL.sceneManager.sceneWritePromise;
      if (!pending) return;
      await pending;
    }
    throw new Error('Scene writes did not settle');
  }
  async function advance() {
    if (h.choice || h.ended) throw new Error('Cannot advance past an active choice or observed end');
    runtime.scriptExecutor();
    await settle();
  }
  async function click(text) {
    const option = choices().find(option => option.text === text);
    if (!option) throw new Error('No rendered option: ' + text);
    option.click(); // Actual production callback, including the disabled no-op.
    await settle();
  }
  function dispose() {
    if (originalDocument === undefined) delete globalThis.document;
    else globalThis.document = originalDocument;
    delete globalThis.__conditionalRuntimeHarness;
  }
  return { h, runtime, parser, types, reset, advance, click, choices, settle, dispose };
}

import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { computeManifestHash, RUNTIME_COMPATIBILITY_ID } from '../game-manifest/manifest.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const requireRuntime = createRequire(new URL('../../vendor/WebGAL/package.json', import.meta.url));
const { build } = requireRuntime('esbuild');
const parserModule = requireRuntime('./packages/parser/build/cjs/index.cjs');
const source = path.join(root, 'vendor/WebGAL/packages/webgal/src');
const ctx = 'const h=globalThis.__storyRestoreHarness;';
const mocks = {
  'Core/WebGAL.ts': ctx + 'export const WebGAL=h.WebGAL;',
  'store/store.ts': ctx + 'export const webgalStore={getState:()=>h.storeState,dispatch:action=>h.dispatch(action)};',
  'store/userDataReducer.ts': 'export const setScriptManagedGlobalVar=payload=>({type:"global",payload});',
  'store/GUIReducer.ts': 'export const setVisibility=payload=>({type:"visibility",payload}); export const setMenuPanelTag=payload=>({type:"menu",payload});',
  'store/savesReducer.ts': 'export const saveActions={saveGame:payload=>({type:"save",payload}),setFastSave:payload=>({type:"fast",payload})};',
  'Core/controller/storage/storageController.ts': 'export const dumpToStorageFast=()=>{};',
  'Core/controller/gamePlay/runScript.ts': ctx + 'export const runScript=s=>h.run(s);',
  'Core/controller/gamePlay/nextSentence.ts': ctx + 'export const continueSentence=()=>h.continue();export const hasDeferredStoryContinue=()=>false;',
  'Core/controller/gamePlay/fastSkip.ts': 'export const stopAll=()=>{};',
  'Core/gameScripts/changeBg/setEbg.ts': 'export const setEbg=()=>{};',
  'Core/gameScripts/say/createSayPerform.ts': 'export const createSayPerform=()=>({performName:"restored-say",isHoldOn:false});',
  'Core/controller/scene/sceneFetcher.ts': ctx + 'export const sceneFetcher=async url=>{h.fetches.push(url);const v=h.files.get(url.replace(/^\\.\\//,""));if(v===undefined)throw new Error("missing scene "+url);return v;};',
  'Core/parser/sceneParser.ts': ctx + 'export const SCRIPT_CONFIG=h.parserModule.SCRIPT_CONFIG;export const ADD_NEXT_ARG_LIST=h.parserModule.ADD_NEXT_ARG_LIST;export const scriptRegistry=Object.fromEntries(SCRIPT_CONFIG.map(c=>[c.scriptType,{...c,scriptFunction(){}}]));export const sceneParser=(raw,name,url)=>h.parse(raw,name,url);',
  'Core/Modules/visualReadiness.ts': 'export const notifyVisualReadiness=()=>{};export const subscribeVisualReadiness=()=>()=>{};',
  'Core/util/prefetcher/assetsPrefetcher.ts': 'export const clearPrefetchLinks=()=>{};',
  'Core/util/prefetcher/progressPrefetcher.ts': 'export const prefetchCurrentSceneByProgress=()=>{};',
  'Core/util/logger.ts': ctx + 'export const logger={debug(){},warn:(...v)=>h.warnings.push(v),error:(...v)=>h.errors.push(v)};',
  'hooks/useSoundEffect.ts': ctx + 'export const useSEByWebgalStore=()=>({playSeEnter(){},playSeClick(){h.clickSounds++;}});',
  'hooks/useApplyStyle.ts': 'export default ()=>name=>name;',
  'hooks/useFontFamily.ts': 'export const useFontFamily=()=>"test-font";',
};
const packages = {
  react: 'export default {createElement:(type,props,...children)=>({type,props:{...props,children}})};export const useState=v=>[v,()=>{}],useEffect=()=>{},useRef=()=>({});',
  'react/jsx-runtime': 'export const jsx=(type,props)=>({type,props:props??{}});export const jsxs=jsx;export const Fragment="fragment";',
  'react-dom': ctx + 'export default {render:tree=>{h.tree=h.render(tree);}};',
  'react-redux': 'export const Provider=props=>props.children;',
  localforage: ctx + 'export default {getItem:async key=>structuredClone(h.disk.get(key)??null),setItem:async(key,value)=>{h.storageWrites.push(key);if(h.beforeWrite)await h.beforeWrite(key,value);h.disk.set(key,structuredClone(value));return value;},removeItem:async key=>{h.disk.delete(key);}};',
};

/**
 * Production compatibility/manifest verification, snapshot/save/load, queued storage
 * controller, parser, backlog, scene stack, executor and choice callbacks all run.
 * Network and localforage are host boundaries, with copied persisted values. Stage,
 * dialogue drawing and perform commit are rendering doubles; no GPU/audio/IndexedDB
 * durability, OS restart or real UI click claim follows from these tests.
 */
export async function loadStoryRestoreHarness() {
  const directory = path.join(root, '.scratch/story-restore-tests');
  await fs.mkdir(directory, { recursive: true });
  const editorRequire = createRequire(new URL('../../vendor/WebGAL_Terre/package.json', import.meta.url));
  const ts = editorRequire('typescript');
  const stageSource = ts.createSourceFile('stage.ts', await fs.readFile(path.join(source, 'Core/Modules/stage/stageStateManager.ts'), 'utf8'), ts.ScriptTarget.Latest, true);
  let initializer;
  stageSource.forEachChild(statement => {
    if (ts.isVariableStatement(statement)) for (const declaration of statement.declarationList.declarations)
      if (ts.isIdentifier(declaration.name) && declaration.name.text === 'initState') initializer = declaration.initializer;
  });
  assert.ok(initializer, 'Native stage initializer changed; inspect the render boundary');
  const nativeStagePath = path.join(directory, `native-stage-${process.pid}.ts`);
  await fs.writeFile(nativeStagePath, `import {baseTransform} from ${JSON.stringify(path.join(source, 'Core/Modules/stage/stageInterface.ts'))};\nexport const initState=${initializer.getText(stageSource)};\n`);
  mocks['Core/Modules/stage/stageStateManager.ts'] = ctx + `export {initState} from ${JSON.stringify(nativeStagePath)};export const stageStateManager=h.stageManager;`;
  const output = path.join(directory, `runtime-${process.pid}.mjs`);
  await build({
    stdin: { contents: [
      "export { SceneManager } from './Core/Modules/scene';",
      "export { BacklogManager } from './Core/Modules/backlog';",
      "export { initState } from './Core/Modules/stage/stageStateManager';",
      "export * from './Core/controller/storage/makenovelCompatibility';",
      "export { saveGame, generateCurrentStageData } from './Core/controller/storage/saveGame';",
      "export { loadGame, loadGameFromStageData } from './Core/controller/storage/loadGame';",
      "export { fastSaveGame, loadFastSaveGame, autoFastSaveGame, flushPlayerProgressOnClose } from './Core/controller/storage/fastSaveLoad';",
      "export { getSavesFromStorage, getFastSaveFromStorage, writeSaveSlot } from './Core/controller/storage/savesController';",
      "export { settlePlayerStorageWrites } from './Core/controller/storage/playerStorageSession';",
      "export { scriptExecutor, whenChecker } from './Core/controller/gamePlay/scriptExecutor';",
      "export { choose } from './Core/gameScripts/choose';",
      "export { callSceneScript } from './Core/gameScripts/callSceneScript';",
      "export { changeSceneScript } from './Core/gameScripts/changeSceneScript';",
      "export { returnScript } from './Core/gameScripts/returnScript';",
      "export { comment } from './Core/gameScripts/comment';",
      "export { setVar, getValueFromState } from './Core/gameScripts/setVar';",
      "export { assetSetter } from './Core/util/gameAssetsAccess/assetSetter';",
      `export {createBranchSession,commitBranchSession} from ${JSON.stringify(path.join(root, 'vendor/WebGAL_Terre/packages/origine2/src/pages/editor/SceneDocument/branchAuthoring.ts'))};`,
    ].join('\n'), resolveDir: source, loader: 'ts' },
    outfile: output, bundle: true, format: 'esm', platform: 'node', target: 'node22',
    tsconfig: path.join(source, '../tsconfig.json'),
    plugins: [{ name: 'story-restore-render-and-io-boundaries', setup(api) {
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
      api.onLoad({ filter: /.*/, namespace: 'source-boundary' }, args => ({ contents: mocks[args.path], loader: 'ts', resolveDir: source }));
      api.onLoad({ filter: /.*/, namespace: 'package-boundary' }, args => ({ contents: packages[args.path] ?? 'export default {};', loader: 'js' }));
    } }],
  });
  const h = globalThis.__storyRestoreHarness = { WebGAL: {}, stageManager: {}, errors: [], parserModule };
  const originals = Object.fromEntries(['document', 'window', 'fetch'].map(key => [key, globalThis[key]]));
  const baseURI = 'http://127.0.0.1:3001/games/story-restore/';
  globalThis.document = { baseURI, querySelector: () => null, getElementById: id => ({ id }),
    createElement: () => ({ getContext: () => ({ drawImage() {} }), toDataURL: () => 'data:image/webp;base64,fixture', remove() {} }) };
  globalThis.window = { addEventListener() {}, dispatchEvent() {}, location: { protocol: 'http:', hostname: '127.0.0.1', port: '3001' } };
  globalThis.fetch = async (input, options) => {
    const url = new URL(input);
    assert.equal(url.origin, new URL(baseURI).origin);
    assert.ok(url.pathname.startsWith(new URL(baseURI).pathname));
    assert.equal(options?.cache, 'no-store');
    const name = decodeURIComponent(url.pathname.slice(new URL(baseURI).pathname.length));
    h.verifiedFetches.push(name);
    return h.files.has(name) ? new Response(h.files.get(name)) : new Response('missing', { status: 404 });
  };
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
        enabled: node.type === 'button' ? !node.props.disabled : node.props.className === 'Choose_item',
        click: node.props.onClick,
      });
      visit(node.props?.children);
    };
    visit(h.tree);
    return found;
  }
  async function reset(files, { fastPreview = false, disk = new Map() } = {}) {
    runtime.autoFastSaveGame.cancel();
    h.files = new Map(files); h.fetches = []; h.verifiedFetches = []; h.errors = []; h.warnings = [];
    h.dialogues = []; h.snapshots = []; h.tree = null; h.choice = null;
    h.ended = false; h.clickSounds = 0; h.disk = disk; h.storageWrites = [];
    h.storeState = { userData: { globalGameVar: {} }, GUI: { showTitle: false, showMenuPanel: false, showBacklog: false, showTextBox: true }, saveData: { saveData: [], quickSaveData: null } };
    h.dispatch = ({ type, payload }) => {
      if (type === 'global') h.storeState.userData.globalGameVar[payload.key] = payload.value;
      if (type === 'visibility') h.storeState.GUI[payload.component] = payload.visibility;
      if (type === 'save') h.storeState.saveData.saveData[payload.index] = payload.saveData;
      if (type === 'fast') h.storeState.saveData.quickSaveData = payload;
    };
    h.stage = structuredClone(runtime.initState);
    Object.assign(h.stageManager, {
      getCalculationStageState: () => h.stage, getViewStageState: () => h.stage,
      replaceCalculationStageState: stage => { h.stage = stage; },
      setStageVar: ({ key, value }) => { h.stage.GameVar[key] = value; },
      removeAllPerform: () => { h.stage.PerformList = []; },
      setStage: (key, value) => { h.stage[key] = value; }, commit() {}, applyCommittedPixiEffects() {},
    });
    const manager = h.WebGAL.sceneManager = new runtime.SceneManager();
    h.WebGAL.gameplay = { isFastPreview: fastPreview, pixiStage: { getAllStageObj: () => [], requestRender() {} }, performController: {
      hasPendingBlockingStateCalculationPerform: () => Boolean(h.choice),
      unmountPerform(name) {
        if (name !== 'choose' || !h.choice) throw new Error('Unexpected perform unmount: ' + name);
        const previous = h.choice; h.choice = null; previous.stopFunction(); h.stage.PerformList = [];
      },
      removeAllPerform() { h.choice?.stopFunction(); h.choice = null; },
      beginCollectingPerforms() {}, endCollectingPerforms() {}, commitPendingPerforms() {},
      arrangeNewPerform(perform, script) { h.stage.PerformList.push({ id: perform.performName, isHoldOn: !!perform.isHoldOn, script: structuredClone(script) }); },
    } };
    h.WebGAL.readHistoryManager = { checkIsRead() {} };
    h.WebGAL.backlogManager = new runtime.BacklogManager(manager);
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
        if (perform.performName === 'choose') {
          h.stage.PerformList = [{ id: 'choose', isHoldOn: false, script: structuredClone(sentence) }];
          h.choice = perform; perform.startFunction();
        }
      } else if (sentence.command === types.say) {
        h.stage.showText = sentence.content;
        h.stage.PerformList = [{ id: 'say', isHoldOn: false, script: structuredClone(sentence) }];
        h.dialogues.push(sentence.content);
        h.snapshots.push(structuredClone({ content: sentence.content, scene: manager.sceneData, vars: h.stage.GameVar }));
      } else if (sentence.command === types.end) h.ended = true;
      else if (sentence.command !== types.label) throw new Error('Unexpected command in branch fixture: ' + sentence.commandRaw);
    };
    const gameKey = 'conditional-story-restore';
    if (!h.files.has('game/config.txt')) h.files.set('game/config.txt', `Game_name:Conditional restore;\nGame_key:${gameKey};\n`);
    const manifest = { schemaVersion: 1, projectId: '8196901b-cded-43c1-b35f-580db4a2375e', gameKey, runtimeCompatibilityId: RUNTIME_COMPATIBILITY_ID,
      files: [...h.files].filter(([name]) => name.startsWith('game/') && name !== 'game/makenovel-manifest.json').sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([name, raw]) => {
        const bytes = Buffer.from(raw); return { path: name, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
      }) };
    manifest.manifestHash = computeManifestHash(manifest);
    h.files.set('game/makenovel-manifest.json', JSON.stringify(manifest));
    h.WebGAL.gameName = 'Conditional restore';
    h.WebGAL.gameKey = await runtime.initializeSaveCompatibility('./game/config.txt', gameKey);
    assert.equal(runtime.getSaveStatus().ready, true, runtime.getSaveStatus().error);
    runtime.setSaveStorageEnabled(true);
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
  let disposed = false;
  function dispose() {
    if (disposed) return;
    disposed = true;
    runtime.autoFastSaveGame.cancel();
    for (const [key, value] of Object.entries(originals)) {
      if (value === undefined) delete globalThis[key]; else globalThis[key] = value;
    }
    delete globalThis.__storyRestoreHarness;
  }
  return { h, runtime, parser, types, reset, advance, click, choices, settle, dispose };
}

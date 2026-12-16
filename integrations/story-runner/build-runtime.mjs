import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const source = path.join(root, 'vendor/WebGAL/packages/webgal/src');
const requireRuntime = createRequire(new URL('../../vendor/WebGAL/package.json', import.meta.url));
const requireEditor = createRequire(new URL('../../vendor/WebGAL_Terre/package.json', import.meta.url));
const hostPath = fileURLToPath(new URL('./host.ts', import.meta.url));
const ctx = `import {host as h} from ${JSON.stringify(hostPath)};`;

/** Build production logic with explicit rendering/IO boundaries, for development or packaging. */
export async function buildStoryRuntime({ write = false, outfile, metafile = true } = {}) {
  const ts = requireEditor('typescript');
  const stagePath = path.join(source, 'Core/Modules/stage/stageStateManager.ts');
  const stageSource = ts.createSourceFile(stagePath, await fs.readFile(stagePath, 'utf8'), ts.ScriptTarget.Latest, true);
  let initializer;
  stageSource.forEachChild(statement => {
    if (ts.isVariableStatement(statement)) for (const declaration of statement.declarationList.declarations)
      if (ts.isIdentifier(declaration.name) && declaration.name.text === 'initState') initializer = declaration.initializer;
  });
  if (!initializer) throw new Error('Production stage initializer changed; review the headless stage boundary.');
  const mocks = {
    'Core/WebGAL.ts': ctx + 'export const WebGAL=h.WebGAL;',
    'store/store.ts': ctx + 'export const webgalStore={getState:()=>h.storeState,dispatch:p=>h.dispatch(p)};',
    'store/userDataReducer.ts': 'export const setScriptManagedGlobalVar=payload=>({type:"global",payload});',
    'Core/controller/storage/storageController.ts': 'export const dumpToStorageFast=()=>{};',
    'Core/Modules/stage/stageStateManager.ts': ctx + `import {baseTransform} from ${JSON.stringify(path.join(source, 'Core/Modules/stage/stageInterface.ts'))};export const initState=${initializer.getText(stageSource)};export const stageStateManager=h.stageManager;`,
    'Core/controller/gamePlay/nextSentence.ts': ctx + 'export const continueSentence=()=>h.continue();',
    'Core/controller/scene/sceneFetcher.ts': ctx + 'export const sceneFetcher=async url=>h.fetchScene(url);',
    'Core/parser/sceneParser.ts': ctx + 'export const scriptRegistry=h.scriptRegistry;export const SCRIPT_TAG_MAP={say:{scriptFunction:s=>h.say(s)}};export const sceneParser=(raw,name,url)=>h.parse(raw,name,url);',
    'Core/gameScripts/say/createSayPerform.ts': 'export const createSayPerform=()=>({performName:"headless-say",isHoldOn:false});',
    'Core/gameScripts/choose/AiBranch.tsx': `export const AiBranch=({getOptions,selectFixed})=>getOptions().map(option=>({
      type:'button',props:{children:option.text,'data-mn-choice':option.index+1,className:option.enabled?'Choose_item':'Choose_item_disabled',
      onClick:()=>{if(option.enabled)selectFixed(option.index);}}
    }));`,
    'Core/Modules/visualReadiness.ts': 'export const notifyVisualReadiness=()=>{};',
    'Core/util/prefetcher/assetsPrefetcher.ts': 'export const clearPrefetchLinks=()=>{};',
    'Core/util/prefetcher/progressPrefetcher.ts': 'export const prefetchCurrentSceneByProgress=()=>{};',
    'Core/util/logger.ts': ctx + 'export const logger={debug(){},info(){},warn:(...v)=>h.log("warning",v),error:(...v)=>h.log("error",v)};',
    'hooks/useSoundEffect.ts': 'export const useSEByWebgalStore=()=>({playSeEnter(){},playSeClick(){}});',
    'hooks/useApplyStyle.ts': 'export default ()=>name=>name;',
    'hooks/useFontFamily.ts': 'export const useFontFamily=()=>"headless";',
  };
  const packages = {
    react: 'export default {createElement:(type,props,...children)=>({type,props:{...props,children}})};',
    'react/jsx-runtime': 'export const jsx=(type,props)=>({type,props:props??{}});export const jsxs=jsx;export const Fragment="fragment";',
    'react-dom': ctx + 'export default {render:tree=>{h.tree=h.render(tree);}};',
    'react-redux': 'export const Provider=props=>props.children;',
  };
  const result = await requireRuntime('esbuild').build({
    absWorkingDir: root, entryPoints: [fileURLToPath(new URL('./runtime-entry.ts', import.meta.url))],
    alias: { 'webgal-parser': path.join(root, 'vendor/WebGAL/packages/parser/build/cjs/index.cjs') },
    bundle: true, platform: 'node', format: 'esm', target: 'node22', write, metafile,
    ...(outfile ? { outfile } : {}), logLevel: 'silent', tsconfig: path.join(source, '../tsconfig.json'),
    plugins: [{ name: 'headless-host-boundaries', setup(api) {
      api.onResolve({ filter: /.*/ }, args => {
        if (Object.hasOwn(packages, args.path)) return { path: args.path, namespace: 'host-package' };
        if (args.path.endsWith('.scss')) return { path: 'styles', namespace: 'host-package' };
        const absolute = args.path.startsWith('@/') ? path.join(source, args.path.slice(2)) : args.path.startsWith('.') ? path.resolve(args.resolveDir, args.path) : path.isAbsolute(args.path) ? args.path : null;
        if (!absolute) return;
        const relative = path.relative(source, absolute).split(path.sep).join('/');
        const key = [relative, relative + '.ts', relative + '.tsx'].find(key => Object.hasOwn(mocks, key));
        if (key) return { path: key, namespace: 'host-source' };
      });
      api.onLoad({ filter: /.*/, namespace: 'host-source' }, args => ({ contents: mocks[args.path], loader: 'ts', resolveDir: source }));
      api.onLoad({ filter: /.*/, namespace: 'host-package' }, args => ({ contents: packages[args.path] ?? 'export default {};', loader: 'js', resolveDir: source }));
      // Keep the real evaluator intact, but gate the actual dereference boundary.
      // Checking raw script text is insufficient: interpolation can introduce a
      // $stage/$userData expression inside setVar, when or a return expression.
      api.onLoad({ filter: /[\\/]Core[\\/]gameScripts[\\/]setVar\.ts$/ }, async args => {
        const original = await fs.readFile(args.path, 'utf8');
        const anchor = 'export function getValueFromState(key: string) {';
        if (original.split(anchor).length !== 2) throw new Error('Production variable lookup changed; review the host-state access guard.');
        return { contents: ctx + original.replace(anchor, anchor + '\n  h.assertVariableAccess(key);'), loader: 'ts', resolveDir: path.dirname(args.path) };
      });
    } }],
  });
  result.sourcePaths = [...new Set([
    fileURLToPath(import.meta.url), stagePath,
    ...Object.keys(result.metafile?.inputs || {}).filter(name => !name.startsWith('host-')).map(name => path.resolve(root, name)),
  ])];
  return result;
}

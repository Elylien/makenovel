import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../../', import.meta.url));
const require = createRequire(new URL('../../vendor/WebGAL_Terre/package.json', import.meta.url));
const { build } = require('esbuild');
const out = path.join(root, '.scratch/branch-authoring-tests');
await mkdir(out, { recursive: true });
const editor = path.join(root, 'vendor/WebGAL_Terre/packages/origine2/src/pages/editor');
const mocks = {
  react: `const h=()=>globalThis.__branchHooks;export const useState=x=>h().state(x),useRef=x=>h().ref(x),useLayoutEffect=(fn,d)=>h().effect(fn,d),useEffect=useLayoutEffect,useMemo=(fn,d)=>h().memo(fn,d),useCallback=(fn,d)=>h().memo(()=>fn,d),memo=fn=>fn;`,
  'react/jsx-runtime': `export const jsx=(type,props,key)=>({type,props:props??{},key});export const jsxs=jsx;export const Fragment='fragment';`,
  '@fluentui/react-components': `export const Button='button',Dialog='dialog',DialogActions='actions',DialogBody='body',DialogContent='content',DialogSurface='surface',DialogTitle='title',DialogTrigger='trigger',Input='input',Checkbox='checkbox',Tag='tag';`,
  '@fluentui/react-icons': `export const Add20Filled='icon',Add20Regular='icon',ArrowRight20Filled='icon',ArrowRight20Regular='icon',Delete20Filled='icon',Delete20Regular='icon',bundleIcon=()=> 'icon';`,
  '../../ChooseFile/ChooseFile': `export default 'choose-file';`,
  '../../SceneDocument/sceneDocumentRegistry': `export const holdScenePreview=path=>globalThis.__branchPreviewHold(path);`,
  '../SceneDocument/sceneDocumentRegistry': `export const holdScenePreview=path=>globalThis.__branchPreviewHold(path);`,
  '../../SceneDocument/branchSceneCatalog': `export const readBranchSceneCatalog=path=>globalThis.__branchReadSceneCatalog(path);`,
  axios: `export default {get:(...args)=>globalThis.__branchCatalogGet(...args),isAxiosError:error=>Boolean(error?.isAxiosError)};`,
  './components/BranchWizard': `export const BranchWizard='branch-wizard';`,
  './components/DirectorPanel': `export const DirectorPanel='director-panel';`,
  '@lingui/macro': `export const t=(parts,...args)=>parts.reduce((s,v,i)=>s+v+(args[i]??''),'');`,
  '@icon-park/react': `export const DeleteFive='icon',Sort='icon',DownOne='icon',RightOne='icon',Play='icon',LinkOne='icon';`,
  '@tanstack/react-virtual': `export const useVirtualizer=()=>({getVirtualItems:()=>[],getTotalSize:()=>0,measureElement:()=>{},scrollToIndex:()=>{}});`,
  '@hello-pangea/dnd': `export const DragDropContext='drag-context',Droppable='droppable',Draggable='draggable';`,
  './SentenceEditor': `export const sentenceEditorConfig=[],sentenceEditorDefault={component:'sentence-editor',title:()=>''};`,
  '../SceneDocument/useSceneDocument': `export const useSceneDocument=()=>({document:globalThis.__branchDocument,state:globalThis.__branchDocument.getSnapshot()});`,
  '../SceneDocument/useSavedScenePreview': `export const useSavedScenePreview=()=>async()=>{throw new Error('Unexpected saved preview');};`,
  '../SceneDocument/DocumentBar': `export const DocumentBar='document-bar';`,
  '@/runtime/WG_ORIGINE_RUNTIME': `export const editorLineHolder={getSceneLine:()=>globalThis.__branchSelectedLine??0,recordSceneEditingLine:()=>{}};`,
  '../../../utils/editorPreviewClient': `export const EditorPreviewClient={sendSyncScene:()=>{throw new Error('Unexpected preview');}};`,
  '../../../utils/logger': `export const logger={info:()=>{}};`,
  '@/utils/eventBus': `export const eventBus={on:()=>{},off:()=>{},emit:()=>{}};`,
  './components/AddSentence': `export const AddSentenceButton='button',AddSentenceDialog='dialog',addSentenceType={forward:1};`,
  './components/SentenceArgOption': `export default 'arg-option';`,
  './components/TerrePanel': `export const GlobalTerrePanel=()=>null;`,
};
await build({entryPoints:{
  branch: path.join(editor, 'SceneDocument/branchAuthoring.ts'),
  dialogue: path.join(editor, 'SceneDocument/shortDialogue.ts'),
  aiAuthoring: path.join(editor, 'SceneDocument/aiBranchAuthoring.ts'),
  aiProtocol: path.join(root, 'vendor/WebGAL/packages/webgal/src/Core/gameScripts/choose/aiBranchProtocol.ts'),
  catalog: path.join(editor, 'SceneDocument/branchSceneCatalog.ts'),
  document: path.join(editor, 'SceneDocument/sceneDocument.ts'),
  identity: path.join(editor, 'SceneDocument/sceneContract.ts'),
  native: path.join(editor, 'SceneDocument/graphicalSourceEdits.ts'),
  wizard: path.join(editor, 'GraphicalEditor/components/BranchWizard.tsx'),
  choose: path.join(editor, 'GraphicalEditor/SentenceEditor/Choose.tsx'),
  graph: path.join(editor, 'GraphicalEditor/GraphicalEditor.tsx'),
},outdir:out,outExtension:{'.js':'.mjs'},bundle:true,format:'esm',platform:'node',target:'node22',define:{'import.meta.env.DEV':'false'},
plugins:[{name:'wizard-ui-boundary',setup(api){
  api.onResolve({filter:/.*/},args=>Object.hasOwn(mocks,args.path)?{path:args.path,namespace:'mock'}:args.path.endsWith('.scss')?{path:'styles',namespace:'mock'}:undefined);
  api.onLoad({filter:/.*/,namespace:'mock'},args=>({contents:args.path==='styles'?'export default {};':mocks[args.path],loader:'js'}));
}}]});
const run=spawnSync(process.execPath,['--test',...['branch-authoring','wizard-boundary','graph-entry','conditional-branch','conditional-runtime','scene-catalog','choose-editor','ai-branch-authoring','dialogue'].map(name=>fileURLToPath(new URL(`./${name}.test.mjs`,import.meta.url)))],{stdio:'inherit',env:{...process.env,BRANCH_AUTHORING_BUNDLE:out}});
if(run.error)throw run.error;
process.exitCode=run.status??1;

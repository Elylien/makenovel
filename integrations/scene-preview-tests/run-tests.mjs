import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../../', import.meta.url));
const require = createRequire(new URL('../../vendor/WebGAL_Terre/package.json', import.meta.url));
const { build } = require('esbuild');
const source = path.join(root, 'vendor/WebGAL_Terre/packages/origine2/src/pages/editor/SceneDocument');
const out = path.join(root, '.scratch/scene-preview-tests');
await mkdir(out, { recursive: true });
await build({ entryPoints: { document: path.join(source, 'sceneDocument.ts'), preview: path.join(source, 'savedPreview.ts') },
  outdir: out, outExtension: { '.js': '.mjs' }, bundle: true, platform: 'node', format: 'esm', target: 'node22' });
const mocks = {
  react: 'export const useRef=x=>globalThis.__previewHooks.ref(x),useEffect=(fn,d)=>globalThis.__previewHooks.effect(fn,d),useCallback=(fn,d)=>globalThis.__previewHooks.memo(fn,d);',
  '@/store/useEditorStore': 'export default {getState:()=>globalThis.__previewState};',
  '@/utils/editorPreviewClient': 'export const EditorPreviewClient={sendSyncScene:x=>globalThis.__previewSend(x)};',
  './sceneDocumentRegistry': 'export const canPreviewDocuments=()=>true,pendingScenePaths=()=>[];',
};
await build({ entryPoints: { hook: path.join(source, 'useSavedScenePreview.ts') }, outdir: out,
  outExtension: { '.js': '.mjs' }, bundle: true, platform: 'node', format: 'esm', target: 'node22',
  plugins: [{name:'preview-hook-boundary',setup(api) {
    api.onResolve({filter:/.*/},args=>Object.hasOwn(mocks,args.path)?{path:args.path,namespace:'mock'}:undefined);
    api.onLoad({filter:/.*/,namespace:'mock'},args=>({contents:mocks[args.path],loader:'js'}));
  }}],
});
const result = spawnSync(process.execPath, ['--test', fileURLToPath(new URL('./saved-preview.test.mjs', import.meta.url))], {
  stdio: 'inherit', env: { ...process.env, SCENE_PREVIEW_TEST_BUNDLE: out },
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;

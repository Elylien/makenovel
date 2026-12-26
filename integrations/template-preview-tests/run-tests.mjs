import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../../', import.meta.url));
const require = createRequire(new URL('../../vendor/WebGAL_Terre/package.json', import.meta.url));
const { build } = require('esbuild');
const out = path.join(root, '.scratch/template-preview-tests');
await mkdir(out, { recursive: true });
await build({
  entryPoints: {
    styleParser: path.join(root, 'vendor/WebGAL/packages/parser/src/styleParser/index.ts'),
    session: path.join(root, 'vendor/WebGAL_Terre/packages/origine2/src/pages/templateEditor/templatePreviewSession.ts'),
    mode: path.join(root, 'vendor/WebGAL/packages/webgal/src/Core/util/coreInitialFunction/templatePreviewMode.ts'),
    host: path.join(root, 'vendor/WebGAL/packages/webgal/src/Core/util/previewHost.ts'),
    compatibility: path.join(root, 'vendor/WebGAL/packages/webgal/src/Core/controller/storage/makenovelCompatibility.ts'),
  }, outdir: out, outExtension: { '.js': '.cjs' }, bundle: true, platform: 'node', format: 'cjs', target: 'node22',
});
const editorSource = path.join(root, 'vendor/WebGAL_Terre/packages/origine2/src');
await build({
  stdin: {
    contents: `
      export { api } from './api';
      export { followTemplate } from './utils/templateUpdates';
      export { checkOrApply, getTemplateBackups } from './pages/templateEditor/TemplateEditorSidebar/templateChange';
      export { TemplateFiles, relativeTemplatePath } from './pages/templateEditor/templateFiles';
      export { readConfig, updateConfig, sourceRow } from './pages/templateEditor/templateConfig';
      export * from './pages/templateEditor/templateAssets';
      export { listRecoveryDrafts } from './pages/editor/SceneDocument/draftVault';
      export { extractCss } from './pages/templateEditor/TemplateGraphicalEditor/utils/extractCss';
      export { updateScssFile } from './pages/templateEditor/TemplateGraphicalEditor/utils/updateScssFile';
    `,
    loader: 'ts', resolveDir: editorSource,
  },
  outfile: path.join(out, 'change.cjs'), alias: { '@': editorSource },
  // Use the same ESM entry as Studio. The UMD parser resolves imports at runtime.
  mainFields: ['module', 'main'],
  bundle: true, platform: 'node', format: 'cjs', target: 'node22',
});
// Exercise the real startup language effect without mounting unrelated engine UI.
const languageStubs = {
  react: `export const useRef = current => ({ current });
    export const useEffect = fn => globalThis.__templateLanguageTest.effects.push(fn);
    export const useState = initial => [globalThis.__templateLanguageTest.shown ?? initial,
      value => { globalThis.__templateLanguageTest.shown = value; }];`,
  'react/jsx-runtime': `export const Fragment = 'fragment';
    export const jsx = (type, props) => ({ type, props }); export const jsxs = jsx;`,
  'react-redux': 'export const useSelector = selector => selector(globalThis.__templateLanguageTest.state);',
  '@/hooks/useLanguage': 'export default () => (...args) => globalThis.__templateLanguageTest.languageCalls.push(args);',
  '@/config/language': `export const language = { zhCn: 0, en: 1, jp: 2, fr: 3, de: 4, zhTw: 5, ptBr: 6, ko: 7 };
    export default { zhCn: '简体中文', en: 'English' };`,
  './translation.module.scss': 'export default { trans: "trans", langWrapper: "langWrapper", lang: "lang", langSelect: "langSelect", langSelectButton: "langSelectButton" };',
};
await build({
  entryPoints: { translation: path.join(root, 'vendor/WebGAL/packages/webgal/src/UI/Translation/Translation.tsx') },
  outdir: out, outExtension: { '.js': '.cjs' }, bundle: true, platform: 'node', format: 'cjs', target: 'node22',
  plugins: [{ name: 'template-language-boundaries', setup(build) {
    build.onResolve({ filter: /.*/ }, args => {
      if (Object.hasOwn(languageStubs, args.path)) return { path: args.path, namespace: 'boundary' };
      if (args.path.startsWith('@/')) return { path: path.join(root, 'vendor/WebGAL/packages/webgal/src', `${args.path.slice(2)}.ts`) };
    });
    build.onLoad({ filter: /.*/, namespace: 'boundary' }, args => ({ contents: languageStubs[args.path], loader: 'ts' }));
  } }],
});
const tests = ['template-preview.test.mjs', 'template-files.test.mjs'].map(file => fileURLToPath(new URL(file, import.meta.url)));
const result = spawnSync(process.execPath, ['--test', ...tests], {
  stdio: 'inherit', env: { ...process.env, TEMPLATE_PREVIEW_TEST_BUNDLE: out },
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;

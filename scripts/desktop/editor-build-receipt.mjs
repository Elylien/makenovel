import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { hash, listFiles, inside } from './package-desktop.mjs';

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
const terreRoot = path.join(repoRoot, 'vendor/WebGAL_Terre');
const stateRoot = path.join(repoRoot, '.local/runtime-sync');
const receiptPath = path.join(stateRoot, 'editor-build.json');
const sourceTrees = [
  'packages/terre2/src', 'packages/origine2/src', 'packages/origine2/public',
  'packages/editor-preview-protocol/src', 'packages/terre2/assets/templates/MakeNovel_Blank',
];
const sourceFiles = [
  'package.json', 'yarn.lock',
  'packages/terre2/package.json', 'packages/terre2/tsconfig.json', 'packages/terre2/tsconfig.build.json',
  'packages/terre2/nest-cli.json', 'packages/terre2/update-webgal.ts',
  'packages/origine2/package.json', 'packages/origine2/tsconfig.json', 'packages/origine2/tsconfig.node.json',
  'packages/origine2/vite.config.ts', 'packages/origine2/lingui.config.js', 'packages/origine2/index.html',
  'packages/editor-preview-protocol/package.json', 'packages/editor-preview-protocol/tsconfig.json',
  'packages/editor-preview-protocol/tsconfig.cjs.json', 'packages/editor-preview-protocol/tsconfig.esm.json',
];
const outputTrees = ['packages/terre2/dist', 'packages/origine2/dist', 'packages/editor-preview-protocol/dist'];
const generatedLocales = /^packages\/origine2\/src\/locales\/[^/]+\.ts$/;

async function treeHashes(trees, files = [], include = () => true) {
  const paths = [...files];
  for (const root of trees) for (const file of await listFiles(path.join(terreRoot, root))) paths.push(`${root}/${file}`);
  const result = {};
  for (const filename of paths.sort()) if (include(filename)) result[filename] = hash(await fs.readFile(path.join(terreRoot, filename)));
  return result;
}
const inputHashes = () => treeHashes(sourceTrees, sourceFiles, filename => !generatedLocales.test(filename));
async function outputHashes() {
  const localeFiles = (await listFiles(path.join(terreRoot, 'packages/origine2/src/locales')))
    .map(filename => `packages/origine2/src/locales/${filename}`).filter(filename => generatedLocales.test(filename));
  if (localeFiles.length !== 4) throw new Error('Expected all four generated Lingui TypeScript catalogs after compilation.');
  return treeHashes(outputTrees, localeFiles);
}
const readJson = filename => fs.readFile(filename, 'utf8').then(text => JSON.parse(text.replace(/^\uFEFF/, '')));
const equal = (actual, expected, message) => { if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(message); };
function checkedCapture(filename) {
  const absolute = path.resolve(filename);
  if (!inside(stateRoot, absolute) || !path.basename(absolute).startsWith('editor-build-input-')) throw new Error('Build input snapshots must be named editor-build-input-* beneath .local/runtime-sync.');
  return absolute;
}

export async function captureEditorBuild(filename) {
  const captured = { schemaVersion: 1, capturedAt: new Date().toISOString(), sources: await inputHashes() };
  await fs.mkdir(stateRoot, { recursive: true });
  await fs.writeFile(checkedCapture(filename), JSON.stringify(captured, null, 2) + '\n', { flag: 'wx' });
  return { captured: true, sourceFiles: Object.keys(captured.sources).length };
}
export async function recordEditorBuild(filename) {
  const captured = await readJson(checkedCapture(filename));
  const current = await inputHashes();
  equal(current, captured.sources, 'Terre sources changed during the controlled build. Rebuild before packaging.');
  const receipt = { schemaVersion: 1, builtAt: new Date().toISOString(), capturedAt: captured.capturedAt, sources: current, outputs: await outputHashes() };
  await fs.writeFile(receiptPath, JSON.stringify(receipt, null, 2) + '\n');
  return { recorded: true, sourceFiles: Object.keys(current).length, outputFiles: Object.keys(receipt.outputs).length, receiptPath };
}
export async function checkEditorBuild() {
  const receipt = await readJson(receiptPath);
  if (receipt.schemaVersion !== 1) throw new Error('Unsupported Terre build receipt.');
  equal(await inputHashes(), receipt.sources, 'Terre sources differ from the controlled build receipt. Run editor:build.');
  equal(await outputHashes(), receipt.outputs, 'Terre compiled output differs from the controlled build receipt. Run editor:build.');
  return { verified: true, sourceFiles: Object.keys(receipt.sources).length, outputFiles: Object.keys(receipt.outputs).length, builtAt: receipt.builtAt };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const [action, filename] = process.argv.slice(2);
  try {
    const result = action === 'capture' && filename ? await captureEditorBuild(filename)
      : action === 'record' && filename ? await recordEditorBuild(filename)
      : action === 'check' && !filename ? await checkEditorBuild()
      : (() => { throw new Error('Expected capture <new-snapshot>, record <snapshot>, or check.'); })();
    console.log(JSON.stringify(result, null, 2));
  } catch (error) { console.error(error.stack); process.exitCode = 1; }
}

import { editorLicenses, engineLicenses } from './engine-licenses.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { adaptGameManifest, hash, inside, listFiles } from './package-files.mjs';
import { collectPlayerFiles } from './package-player.mjs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import playerShell from '../../integrations/player-shell/prepare-shell.cjs';
import portable from '../../desktop/portable-player.cjs';
import { buildStoryRuntime } from '../../integrations/story-runner/build-runtime.mjs';
import { desktopGuides, renderGuide } from './package-guides.mjs';

export { adaptGameManifest, hash, inside, listFiles };
async function exists(filename) { try { await fs.access(filename); return true; } catch { return false; } }
const json = filename => fs.readFile(filename, 'utf8').then(text => JSON.parse(text.replace(/^\uFEFF/, '')));
const slash = value => value.replaceAll(path.sep, '/');

// Keep absolute filenames in the in-memory verification map only. Installed
// Node and its license are the two inputs outside the repository.
export function sourceLabel(repoRoot, nodePath, filename) {
  if (filename === nodePath) return '@node/node.exe';
  if (filename === path.join(path.dirname(nodePath), 'LICENSE')) return '@node/LICENSE';
  if (!inside(repoRoot, filename)) throw new Error('Unrecognized external input in desktop package.');
  const label = slash(path.relative(repoRoot, filename));
  if (/^@node(?:\/|$)/i.test(label)) throw new Error('The @node source label is reserved.');
  return label;
}

export async function resolvePackage(name, fromDirectory) {
  const require = createRequire(path.join(fromDirectory, 'package.json'));
  // A declared npm dependency can share a builtin name. Query a package
  // subpath so process/buffer/events resolve to installed packages, not Node.
  for (const directory of require.resolve.paths(`${name}/package.json`) ?? []) {
    const candidate = path.join(directory, name);
    if (await exists(path.join(candidate, 'package.json'))) return { location: candidate, root: await fs.realpath(candidate) };
  }
  throw Object.assign(new Error(`Missing runtime dependency ${name} from ${fromDirectory}`), { code: 'MODULE_NOT_FOUND' });
}

/** Retain Node's installed hoisting and nested-version layout, including peers. */
export async function collectDependencies(backendRoot, installedRoot, additionalDependencies = []) {
  const production = await json(path.join(backendRoot, 'package.json'));
  const queue = Object.keys({ ...production.dependencies, 'fs-extra': '*', ...Object.fromEntries(additionalDependencies.map(name => [name, '*'])) })
    .map(name => ({ name, from: backendRoot, optional: false }));
  const packages = new Map();
  const omitted = [];
  while (queue.length) {
    const { name, from, optional } = queue.shift();
    let resolved;
    try { resolved = await resolvePackage(name, from); }
    catch (error) {
      if (optional && error.code === 'MODULE_NOT_FOUND') { omitted.push({ name, from: slash(path.relative(installedRoot, from)) }); continue; }
      throw error;
    }
    if (!inside(installedRoot, resolved.location) || !inside(installedRoot, resolved.root)) throw new Error(`Dependency escaped the locked checkout: ${name}`);
    const relative = slash(path.relative(installedRoot, resolved.location));
    let destination;
    if (relative.startsWith('node_modules/')) destination = relative;
    else if (relative.startsWith('packages/terre2/node_modules/')) destination = relative.replace('packages/terre2/', 'terre/');
    else throw new Error(`Unexpected dependency install layout: ${relative}`);
    if (packages.has(destination)) continue;
    const manifest = await json(path.join(resolved.root, 'package.json'));
    const supports = (values, target) => !values || (!values.includes(`!${target}`) && (!values.some(value => !value.startsWith('!')) || values.includes(target)));
    if (!supports(manifest.os, 'win32') || !supports(manifest.cpu, 'x64')) {
      if (optional) { omitted.push({ name, reason: 'platform' }); continue; }
      throw new Error(`Required dependency does not support Windows x64: ${name}`);
    }
    packages.set(destination, { ...resolved, destination, name: manifest.name, version: manifest.version, license: manifest.license ?? null });
    for (const dependency of Object.keys(manifest.dependencies ?? {})) queue.push({ name: dependency, from: resolved.root, optional: Object.hasOwn(manifest.optionalDependencies ?? {}, dependency) });
    for (const dependency of Object.keys(manifest.optionalDependencies ?? {})) queue.push({ name: dependency, from: resolved.root, optional: true });
    // Installed peers may be imported even when not explicitly declared by Terre.
    for (const dependency of Object.keys(manifest.peerDependencies ?? {})) queue.push({ name: dependency, from: resolved.root, optional: true });
  }
  return { packages: [...packages.values()], omitted };
}

/** Import the real bundled backend without starting a listener or using repo dependencies. */
export function smokePackagedBackend(outputRoot, nodePath, requiredModules = ['@nestjs/core', 'archiver', 'yauzl', 'pngjs', 'fs-extra', 'process/', 'buffer/', './dist/src/app.module.js']) {
  const script = `
    const fs = require('node:fs');
    const path = require('node:path');
    const Module = require('node:module');
    const root = fs.realpathSync.native(process.argv[1]);
    const allowed = filename => {
      const relative = path.relative(root, fs.realpathSync.native(filename));
      return relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
    };
    const original = Module._resolveFilename;
    Module._resolveFilename = function (...args) {
      const resolved = original.apply(this, args);
      if (path.isAbsolute(resolved) && !allowed(resolved)) throw new Error('Package resolved a dependency outside its own directory: ' + resolved);
      return resolved;
    };
    const localRequire = Module.createRequire(path.join(root, 'resources/services/terre/package.json'));
    const names = JSON.parse(process.argv[2]);
    for (const name of names) localRequire(name);
    process.stdout.write(JSON.stringify({ passed: true, node: process.version, checkedModules: names, outsidePackageModules: 0 }));
  `;
  const environment = { ...process.env };
  delete environment.NODE_PATH;
  delete environment.NODE_OPTIONS;
  delete environment.ELECTRON_RUN_AS_NODE;
  const result = execFileSync(nodePath, ['--eval', script, outputRoot, JSON.stringify(requiredModules)], {
    cwd: path.join(outputRoot, 'resources/services/terre'), encoding: 'utf8', windowsHide: true,
    env: environment, timeout: 90000, maxBuffer: 2 * 1024 * 1024,
  });
  return JSON.parse(result);
}

/** Execute the packaged worker using only its precompiled runtime and bundled Node. */
export function smokePackagedStoryRunner(outputRoot, nodePath) {
  const script = `
    (async () => {
      const path = require('node:path');
      const { pathToFileURL } = require('node:url');
      const { runSnapshots } = await import(pathToFileURL(path.join(process.argv[1], 'resources/story-runner/run-route.mjs')).href);
      const result = await runSnapshots({
        input: { gameName: 'packaged-smoke', maxSteps: 16 },
        scenes: [{ path: 'game/scene/start.txt', text: 'say:Packaged route ready.;\\nend;', revision: '0'.repeat(64) }]
      });
      if (result.status !== 'completed' || result.reason !== 'end' || result.dialogues.length !== 1 || result.dialogues[0].text !== 'Packaged route ready.')
        throw new Error('Packaged route worker did not execute the expected native dialogue/end.');
      process.stdout.write(JSON.stringify({ passed: true, status: result.status, reason: result.reason, dialogues: result.dialogues.length, coverage: result.coverage }));
    })().catch(error => { console.error(error.stack); process.exitCode = 1; });
  `;
  const environment = { ...process.env };
  for (const name of ['NODE_PATH', 'NODE_OPTIONS', 'ELECTRON_RUN_AS_NODE']) delete environment[name];
  const result = execFileSync(nodePath, ['--eval', script, outputRoot], {
    cwd: outputRoot, encoding: 'utf8', windowsHide: true, env: environment, timeout: 40000, maxBuffer: 1024 * 1024,
  });
  return JSON.parse(result);
}

export async function verifyPackage(outputRoot) {
  const receipt = await json(path.join(outputRoot, 'makenovel-desktop.json'));
  if (receipt.schemaVersion !== 1 || receipt.kind !== 'makenovel-desktop-directory') throw new Error('Unsupported desktop receipt.');
  const files = await listFiles(outputRoot, relative => relative !== 'makenovel-desktop.json');
  if (JSON.stringify(files) !== JSON.stringify(Object.keys(receipt.files).sort())) throw new Error('The desktop file set differs from its receipt.');
  for (const filename of files) {
    if (hash(await fs.readFile(path.join(outputRoot, filename))) !== receipt.files[filename]) throw new Error(`Packaged file differs from its receipt: ${filename}`);
  }
  return { outputRoot, version: receipt.version, files: files.length, electron: receipt.electron.version, node: receipt.node.version, verified: true };
}

/** The Studio's export template uses the same entry bytes and provenance as CLI exports. */
export async function adaptPackagedPlayerShell({ outputRoot, packagedBackend, plan, sources, generated }) {
  const appRoot = path.join(packagedBackend, 'assets/templates/WebGAL_Electron_Template/resources/app');
  await playerShell.applyPlayerShellAdapter(appRoot, plan);
  for (const [filename, value] of Object.entries(plan.sourceHashes)) sources.set(filename, value);
  for (const [filename, bytes] of Object.entries(plan.files)) {
    generated[slash(path.relative(outputRoot, path.join(appRoot, filename)))] = {
      sha256: hash(bytes), source: plan.receipt.help[filename] ? [plan.receipt.help[filename].source] :
        plan.receipt.checks[filename] ? [plan.receipt.checks[filename].source] :
        ['integrations/player-shell/prepare-shell.cjs', plan.receipt.guard.source, plan.receipt.close.source,
          ...Object.values(plan.receipt.checks).map(item => item.source)],
    };
  }
}

export async function packageDesktop({ repoRoot, runtimeRoot, nodePath, outputRoot, shellRoot }) {
  for (const value of [repoRoot, runtimeRoot, nodePath, outputRoot, shellRoot]) if (!path.isAbsolute(value)) throw new Error('All build paths must be absolute.');
  if (!inside(path.join(repoRoot, '.local', 'desktop-packages'), outputRoot)) throw new Error('Desktop packages must be created beneath .local/desktop-packages.');
  if (await exists(outputRoot)) throw new Error('The output already exists; never overwrite a previous package.');
  const terreRoot = path.join(repoRoot, 'vendor/WebGAL_Terre');
  const backendRoot = path.join(terreRoot, 'packages/terre2');
  const desktopRoot = path.join(repoRoot, 'desktop');
  const runtimeLock = await json(path.join(repoRoot, 'scripts/desktop/runtime.lock.json'));
  const runtimeReceipt = await json(path.join(runtimeRoot, 'makenovel-runtime.json'));
  if (runtimeReceipt.archiveSha256 !== runtimeLock.electron.sha256) throw new Error('Electron runtime receipt does not match the pinned release.');
  if (JSON.stringify(await listFiles(runtimeRoot, relative => relative !== 'makenovel-runtime.json')) !== JSON.stringify(Object.keys(runtimeReceipt.files).sort())) throw new Error('Electron cache contains unexpected or missing files.');
  for (const [relative, expected] of Object.entries(runtimeReceipt.files)) {
    if (hash(await fs.readFile(path.join(runtimeRoot, relative))) !== expected) throw new Error(`Electron cache changed: ${relative}`);
  }
  const nodeVersion = execFileSync(nodePath, ['--version'], { encoding: 'utf8', windowsHide: true }).trim();
  if (!nodeVersion.startsWith(`v${runtimeLock.nodeMajor}.`)) throw new Error('The backend requires the tested Node 22 major.');
  const rootManifest = await json(path.join(repoRoot, 'package.json'));
  const appManifest = await json(path.join(desktopRoot, 'package.json'));
  const builtLogger = await fs.readFile(path.join(backendRoot, 'dist/src/logger.js'), 'utf8');
  const builtLogFile = await fs.readFile(path.join(backendRoot, 'dist/src/log-file.js'), 'utf8');
  if (!builtLogger.includes('createLogFileSink') || !builtLogFile.includes('WEBGAL_LOG_ROOT')) throw new Error('Rebuild the desktop-aware backend logger and log-file helper before packaging.');
  const playerShellAdapter = await playerShell.preparePlayerShellAdapter({
    shellAppRoot: path.join(shellRoot, 'resources/app'), shellSourceRoot: path.join(terreRoot, 'packages/WebGAL-electron'),
  });
  const sources = new Map();
  const sourceTrees = [];
  const generated = {};
  await fs.mkdir(outputRoot);
  async function copyFile(source, destination) {
    const bytes = await fs.readFile(source);
    sources.set(source, hash(bytes));
    await fs.mkdir(path.dirname(destination), { recursive: true });
    await fs.writeFile(destination, bytes, { flag: 'wx' });
  }
  async function copyTree(source, destination, filter = () => true) {
    const files = await listFiles(source, filter);
    sourceTrees.push({ source, files, filter });
    for (const relative of files) await copyFile(path.join(source, relative), path.join(destination, relative));
  }
  async function writeGenerated(relative, bytes, source) {
    const destination = path.join(outputRoot, relative);
    await fs.mkdir(path.dirname(destination), { recursive: true });
    await fs.writeFile(destination, bytes, { flag: 'wx' });
    generated[relative] = { sha256: hash(bytes), source };
  }
  await copyTree(runtimeRoot, outputRoot, relative => !['electron.exe', 'makenovel-runtime.json', 'resources/default_app.asar'].includes(relative));
  await copyFile(path.join(runtimeRoot, 'electron.exe'), path.join(outputRoot, 'MakeNovel.exe'));
  await copyTree(desktopRoot, path.join(outputRoot, 'resources/app'), relative =>
    !/(^|\/)(node_modules|\.git|test|tests)(\/|$)/.test(relative) && !/\.test\.[cm]?js$/.test(relative) &&
    (!relative.startsWith('lesson-assets/') || relative.endsWith('.png')) && !relative.startsWith('notices/') && relative !== 'package.json');
  const player = await collectPlayerFiles(runtimeRoot);
  if (player.version !== rootManifest.version) throw new Error('Studio and Player versions differ.');
  await writeGenerated('resources/app/package.json', JSON.stringify({
    ...appManifest, version: rootManifest.version, portablePlayerSha256: portable.playerFingerprint(player.files),
  }, null, 2) + '\n', ['desktop/package.json', 'package.json', 'scripts/desktop/package-player.mjs']);
  await copyFile(nodePath, path.join(outputRoot, 'resources/node/node.exe'));
  await copyFile(path.join(path.dirname(nodePath), 'LICENSE'), path.join(outputRoot, 'resources/node/LICENSE'));
  const servicesRoot = path.join(outputRoot, 'resources/services');
  const packagedBackend = path.join(servicesRoot, 'terre');
  await copyTree(path.join(backendRoot, 'dist'), path.join(packagedBackend, 'dist'));
  await copyFile(path.join(backendRoot, 'package.json'), path.join(packagedBackend, 'package.json'));
  for (const name of ['WebGAL_Template', 'WebGAL_Default_Template', 'MakeNovel_Blank']) {
    await copyTree(path.join(backendRoot, 'assets/templates', name), path.join(packagedBackend, 'assets/templates', name));
  }
  await fs.mkdir(path.join(packagedBackend, 'assets/templates/Derivative_Engine'), { recursive: true });
  await fs.mkdir(path.join(packagedBackend, 'public/games'), { recursive: true });
  // Only versioned built-in template files are included, never user games.
  const publicTemplates = execFileSync('git', ['-C', terreRoot, 'ls-files', '-z', '--', 'packages/terre2/public/templates'], { encoding: 'utf8', windowsHide: true }).split('\0').filter(Boolean);
  for (const relative of publicTemplates) await copyFile(path.join(terreRoot, relative), path.join(packagedBackend, relative.replace('packages/terre2/', '')));
  await copyTree(shellRoot, path.join(packagedBackend, 'assets/templates/WebGAL_Electron_Template'));
  await adaptPackagedPlayerShell({ outputRoot, packagedBackend, plan: playerShellAdapter, sources, generated });
  await copyTree(path.join(terreRoot, 'packages/origine2/dist'), path.join(servicesRoot, 'editor'));
  // Desktop ZIP verification and sprite alignment use these locked modules from the Terre installation.
  const dependencies = await collectDependencies(backendRoot, terreRoot, ['yauzl', 'pngjs']);
  const packageFilter = relative => !/(^|\/)node_modules(?:\/|$)/.test(relative) && !/(^|\/)\.git(?:\/|$)/.test(relative);
  for (const dependency of dependencies.packages) await copyTree(dependency.root, path.join(servicesRoot, dependency.destination), packageFilter);
  const require = createRequire(path.join(terreRoot, 'package.json'));
  const native = await require('esbuild').build({ absWorkingDir: repoRoot, entryPoints: [path.join(repoRoot, 'integrations/author-tools/native.ts')], alias: { 'webgal-parser': require.resolve('webgal-parser') }, bundle: true, platform: 'node', format: 'esm', target: 'node22', write: false, metafile: true });
  for (const input of Object.keys(native.metafile.inputs)) { const filename = path.resolve(repoRoot, input); sources.set(filename, hash(await fs.readFile(filename))); }
  for (const name of ['author-tools.mjs', 'story-inspection.mjs', 'story-execution.mjs', 'dialogue-replace.mjs', 'interface-contract.mjs', 'cli.mjs', 'README.md']) await copyFile(path.join(repoRoot, 'integrations/author-tools', name), path.join(outputRoot, 'resources/author-tools', name));
  await writeGenerated('resources/author-tools/native.mjs', native.outputFiles[0].contents, Object.keys(native.metafile.inputs));
  await writeGenerated('resources/author-tools/load-native.mjs', "export function loadNative() { return import('./native.mjs'); }\n", 'Precompiled real shared Terre contracts; no runtime compiler or workspace write.');
  const storyRuntime = await buildStoryRuntime({ write: false, metafile: true });
  for (const filename of storyRuntime.sourcePaths) sources.set(filename, hash(await fs.readFile(filename)));
  for (const name of ['kernel.mjs', 'worker.mjs', 'run-route.mjs', 'contract.mjs', 'README.md'])
    await copyFile(path.join(repoRoot, 'integrations/story-runner', name), path.join(outputRoot, 'resources/story-runner', name));
  await writeGenerated('resources/story-runner/runtime.mjs', storyRuntime.outputFiles[0].contents, storyRuntime.sourcePaths.map(filename => sourceLabel(repoRoot, nodePath, filename)));
  await writeGenerated('resources/story-runner/load-runtime.mjs', "export function loadRuntime() { return import('./runtime.mjs'); }\n", 'Precompiled native control-flow runtime; disposable worker; no runtime compiler, rendering or player storage.');
  for (const name of ['cli.mjs', 'pack-cli.mjs', 'pack-reader.mjs', 'pack-writer.mjs', 'offline-branches.mjs', 'delivery-guard.mjs', 'public-files.cjs'])
    await copyFile(path.join(repoRoot, 'integrations/game-manifest', name), path.join(outputRoot, 'resources/game-manifest', name));
  const manifestSource = path.join(repoRoot, 'integrations/game-manifest/manifest.mjs');
  const manifestBytes = await fs.readFile(manifestSource);
  sources.set(manifestSource, hash(manifestBytes));
  await writeGenerated('resources/game-manifest/manifest.mjs', adaptGameManifest(manifestBytes), 'integrations/game-manifest/manifest.mjs; only native parser installation path adapted');
  await copyFile(path.join(repoRoot, 'vendor/WebGAL/packages/parser/build/cjs/index.cjs'), path.join(outputRoot, 'resources/game-manifest/native-parser/index.cjs'));
  await copyFile(path.join(repoRoot, 'vendor/WebGAL/node_modules/@pixi/unsafe-eval/LICENSE'), path.join(outputRoot, 'resources/notices/LICENSE.PixiStaticShaders.txt'));
  for (const [source, target] of [['LICENSE', 'LICENSE.MakeNovel.txt'], ['vendor/WebGAL/LICENSE', 'LICENSE.WebGAL.txt'], ['vendor/WebGAL_Terre/LICENSE', 'LICENSE.Terre.txt'], ['upstream.lock.json', 'upstream.lock.json'], ['scripts/desktop/runtime.lock.json', 'desktop-runtime.lock.json'], ['.local/runtime-sync/runtime-build.json', 'runtime-build.json'], ['.local/runtime-sync/editor-build.json', 'editor-build.json']]) await copyFile(path.join(repoRoot, source), path.join(outputRoot, 'resources/notices', target));
  for (const [source, target] of [['THIRD_PARTY_NOTICES.md'], ['desktop/notices/THIRD_PARTY_STUDIO.md'], ['desktop/notices/LICENSE.JetBrainsMono.txt'],
    ['player/notices/GPL-3.0.txt', 'LICENSE.GPL-3.0.txt'], ['vendor/WebGAL/packages/webgal/src/assets/fonts/LICENSE-ResourceHanRounded', 'LICENSE.Fonts.txt'],
    ['vendor/WebGAL/packages/webgal/src/assets/se/license.txt', 'LICENSE.Sounds.txt']]) await copyFile(path.join(repoRoot, source), path.join(outputRoot, 'resources/notices', target ?? path.basename(source)));
  await writeGenerated('resources/notices/LICENSES.Engine.txt', await engineLicenses(path.join(repoRoot, 'vendor/WebGAL')), 'License files of installed engine dependencies');
  await writeGenerated('resources/notices/LICENSES.Editor.txt', await editorLicenses(terreRoot), 'License files of installed editor dependencies');
  await writeGenerated('使用说明.txt', 'MakeNovel 桌面创作套件\r\n\r\n双击 MakeNovel.exe。请保留整个文件夹，不能只复制 EXE。\r\n编辑器、预览与导出游戏均为独立程序窗口。首次使用的数据与日志位于用户 AppData 的 MakeNovel Studio 目录。\r\n本包不含本地旧作品或私有输入；使用菜单导入作品副本。\r\n本开发包没有发行签名；Windows 游戏导出仍使用锁定上游 Electron 29.3.3 壳。\r\n来源、依赖和逐文件校验见 makenovel-desktop.json 与 resources/notices。\r\n', 'Generated package instructions');
  for (const name of desktopGuides) {
    const source = path.join(repoRoot, 'docs', name);
    const bytes = await fs.readFile(source);
    sources.set(source, hash(bytes));
    for (const [target, content] of renderGuide(name, bytes.toString('utf8'))) {
      await writeGenerated(target, content, `docs/${name} (offline edition)`);
    }
  }
  const backendImportSmoke = smokePackagedBackend(outputRoot, path.join(outputRoot, 'resources/node/node.exe'));
  const storyRunnerSmoke = smokePackagedStoryRunner(outputRoot, path.join(outputRoot, 'resources/node/node.exe'));
  for (const [filename, expected] of player.sources) {
    if (sources.has(filename) && sources.get(filename) !== expected) throw new Error(`Shared Player input changed: ${filename}`);
    sources.set(filename, expected);
  }
  for (const { source, files, filter } of sourceTrees) if (JSON.stringify(await listFiles(source, filter)) !== JSON.stringify(files)) throw new Error(`Source file set changed during packaging: ${source}`);
  for (const [filename, expected] of sources) if (hash(await fs.readFile(filename)) !== expected) throw new Error(`Source changed during packaging: ${filename}`);
  const files = {};
  for (const filename of await listFiles(outputRoot)) files[filename] = hash(await fs.readFile(path.join(outputRoot, filename)));
  const receipt = {
    schemaVersion: 1, kind: 'makenovel-desktop-directory', createdAt: new Date().toISOString(), version: rootManifest.version,
    electron: runtimeLock.electron, node: { version: nodeVersion, sha256: hash(await fs.readFile(nodePath)), source: sourceLabel(repoRoot, nodePath, nodePath) },
    gameExportShell: { electron: '29.3.3', source: slash(path.relative(repoRoot, shellRoot)), adapter: playerShellAdapter.receipt },
    upstream: await json(path.join(repoRoot, 'upstream.lock.json')),
    sources: Object.fromEntries([...sources].map(([filename, value]) => [sourceLabel(repoRoot, nodePath, filename), value])),
    generated, dependencies: dependencies.packages.map(({ name, version, license, destination }) => ({ name, version, license, destination })), omittedOptionalDependencies: dependencies.omitted,
    files, backendImportSmoke, storyRunnerSmoke, acceptance: { contents: true, backendImports: true, headlessRouteWorker: true, gui: 'not-run', cleanMachine: 'not-run', offline: 'not-run' },
  };
  await fs.writeFile(path.join(outputRoot, 'makenovel-desktop.json'), JSON.stringify(receipt, null, 2) + '\n', { flag: 'wx' });
  return verifyPackage(outputRoot);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const [command, ...args] = process.argv.slice(2);
  try {
    let result;
    if (command === 'verify' && args.length === 1) result = await verifyPackage(path.resolve(args[0]));
    else if (command === 'build' && args.length === 5) {
      const [repoRoot, runtimeRoot, nodePath, outputRoot, shellRoot] = args.map(value => path.resolve(value));
      result = await packageDesktop({ repoRoot, runtimeRoot, nodePath, outputRoot, shellRoot });
    } else throw new Error('Expected: verify <package> OR build <repo> <electron> <node> <output> <game-shell>');
    console.log(JSON.stringify(result, null, 2));
  } catch (error) { console.error(error.stack); process.exitCode = 1; }
}

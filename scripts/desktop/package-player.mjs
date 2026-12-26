import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { adaptGameManifest, hash, inside, listFiles } from './package-files.mjs';
import { engineLicenses } from './engine-licenses.mjs';
import { loadEngine } from '../../player/protocol.mjs';
import handbook from '../../desktop/help-window.cjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const receiptName = 'makenovel-player.json';
const read = async name => JSON.parse((await fs.readFile(name, 'utf8')).replace(/^\uFEFF/, ''));
const pretty = object => JSON.stringify(object, null, 2) + '\n';
const instructions = `MakeNovel Player · Windows x64

安装版可以从开始菜单打开。使用免安装版时请保留整个目录，双击 MakeNovel Player.exe。
点“打开作品包”或拖入 .mnpkg 文件，作品包无需解压。
也可以右键作品包 → 打开方式，选择此播放器。游玩时按 F10 返回书架。
移动作品包后，在书架中重新定位原版本。移除记录不会删除作品文件或存档。
存档位于当前用户的 MakeNovel Player 数据目录，和 Studio 预览及独立 EXE 分开。
请从可信作者获取作品。校验可以识别损坏，不能证明作者身份。
本版本为未签名的离线播放器。运行不需要 Studio、编辑服务或外部 Node。
源码与补丁 https://github.com/Elylien/makenovel
许可证和组件说明见 resources/notices。
`.replaceAll('\n', '\r\n');

export async function verifyPlayer(output) {
  const receipt = await read(path.join(output, receiptName));
  if (receipt.schemaVersion !== 1 || receipt.kind !== 'makenovel-player-directory') throw new Error('Unsupported player receipt.');
  const names = (await listFiles(output)).filter(name => name !== receiptName);
  if (JSON.stringify(names) !== JSON.stringify(Object.keys(receipt.files).sort())) throw new Error('Player file set differs from its receipt.');
  for (const name of ['MakeNovel Player.exe', 'resources/app/main.mjs', 'resources/app/package.json',
    'resources/app/shelf.html', 'resources/game-manifest/pack-reader.mjs', 'resources/engine-files.json']) {
    if (!receipt.files[name]) throw new Error(`Missing required player file: ${name}`);
  }
  for (const name of names) {
    if (hash(await fs.readFile(path.join(output, name))) !== receipt.files[name]) throw new Error(`Player file changed: ${name}`);
  }
  const { engineFiles } = await read(path.join(output, 'resources/engine-files.json'));
  const app = await read(path.join(output, 'resources/app/package.json'));
  if (app.version !== receipt.version || app.main !== 'main.mjs') throw new Error('Player application metadata differs from its receipt.');
  await loadEngine(path.join(output, 'resources/engine'), engineFiles);
  return { output, version: receipt.version, files: names.length, engine: Object.keys(engineFiles).length, verified: true };
}

// Both Studio and Player need the same byte-for-byte plan, including generated
// files. Omitting output computes the hashes without creating a second package.
export async function collectPlayerFiles(runtime, output) {
  if (output !== undefined && !inside(path.join(root, '.local/player-packages'), output)) throw new Error('Choose a new directory under .local/player-packages.');
  const runtimeLock = await read(path.join(root, 'scripts/desktop/runtime.lock.json'));
  const electron = await read(path.join(runtime, 'makenovel-runtime.json'));
  if (electron.archiveSha256 !== runtimeLock.electron.sha256) throw new Error('Unsupported Electron cache.');
  const engineBuild = await read(path.join(root, '.local/runtime-sync/runtime-build.json'));
  const engineFiles = { ...engineBuild.engineFiles };
  delete engineFiles['webgal-serviceworker.js'];
  const { version } = await read(path.join(root, 'package.json'));
  const files = {};
  const sources = new Map();
  if (output) await fs.mkdir(output);
  async function write(name, bytes) {
    if (output) {
      const destination = path.join(output, name);
      await fs.mkdir(path.dirname(destination), { recursive: true });
      await fs.writeFile(destination, bytes, { flag: 'wx' });
    }
    files[name] = hash(bytes);
  }
  async function copy(source, name, expected, transform) {
    const filename = path.resolve(root, source);
    const bytes = await fs.readFile(filename);
    const digest = hash(bytes);
    if (expected && digest !== expected) throw new Error(`Player input differs from its build receipt: ${source}`);
    sources.set(filename, digest);
    await write(name, transform ? transform(bytes) : bytes);
  }
  for (const [name, digest] of Object.entries(electron.files)) {
    if (name === 'resources/default_app.asar') continue;
    await copy(path.join(runtime, name), name === 'electron.exe' ? 'MakeNovel Player.exe' : name, digest);
  }
  if (!files['MakeNovel Player.exe']) throw new Error('Missing Electron executable.');
  for (const name of ['main.mjs', 'library.mjs', 'protocol.mjs', 'preload.cjs', 'game-preload.cjs', 'shelf.css', 'shelf.html', 'shelf.js']) {
    await copy(`player/${name}`, `resources/app/${name}`);
  }
  await copy('player/package.json', 'resources/app/package.json', null, bytes => pretty({ ...JSON.parse(bytes), version }));
  await copy('integrations/player-shell/close-progress.cjs', 'resources/integrations/player-shell/close-progress.cjs');
  for (const name of ['help-window.cjs', ...handbook.HELP_FILES.map(file => 'help/' + file)]) {
    await copy('desktop/' + name, 'resources/desktop/' + name);
  }
  await copy('integrations/game-manifest/manifest.mjs', 'resources/game-manifest/manifest.mjs', null, adaptGameManifest);
  await copy('integrations/game-manifest/pack-reader.mjs', 'resources/game-manifest/pack-reader.mjs');
  await copy('vendor/WebGAL/packages/parser/build/cjs/index.cjs', 'resources/game-manifest/native-parser/index.cjs');
  for (const [name, digest] of Object.entries(engineFiles)) {
    await copy(`vendor/WebGAL/packages/webgal/dist/${name}`, `resources/engine/${name}`, digest);
  }
  await write('resources/engine-files.json', pretty({ engineFiles }));
  for (const [source, name] of [['LICENSE', 'LICENSE.MakeNovel.txt'], ['vendor/WebGAL/LICENSE', 'LICENSE.WebGAL.txt'],
    ['vendor/WebGAL/node_modules/@pixi/unsafe-eval/LICENSE', 'LICENSE.PixiStaticShaders.txt'],
    ['vendor/WebGAL/packages/webgal/src/assets/fonts/LICENSE-ResourceHanRounded', 'LICENSE.Fonts.txt'],
    ['vendor/WebGAL/packages/webgal/src/assets/se/license.txt', 'LICENSE.Sounds.txt'],
    ['player/notices/GPL-3.0.txt', 'LICENSE.GPL-3.0.txt'],
    ['THIRD_PARTY_NOTICES.md', 'THIRD_PARTY_NOTICES.md'], ['patches/webgal/manifest.json', 'webgal-patches.json']]) {
    await copy(source, `resources/notices/${name}`);
  }
  await write('resources/notices/LICENSES.Engine.txt', await engineLicenses(path.join(root, 'vendor/WebGAL')));
  await write('使用说明.txt', instructions);
  for (const [source, digest] of sources) {
    if (hash(await fs.readFile(source)) !== digest) throw new Error(`Player input changed during build: ${source}`);
  }
  return { version, electron: runtimeLock.electron, runtime: engineBuild.source, sources, files };
}

export async function buildPlayer(runtime, output) {
  if (!output) throw new Error('Choose a Player output directory.');
  const { version, electron, runtime: source, files } = await collectPlayerFiles(runtime, output);
  await fs.writeFile(path.join(output, receiptName), pretty({
    schemaVersion: 1, kind: 'makenovel-player-directory', version, electron,
    builtAt: new Date().toISOString(), runtime: source, files,
  }), { flag: 'wx' });
  return verifyPlayer(output);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const [command, ...args] = process.argv.slice(2);
  if (command === 'build' && args.length === 2) console.log(JSON.stringify(await buildPlayer(...args.map(name => path.resolve(name))), null, 2));
  else if (command === 'verify' && args.length === 1) console.log(JSON.stringify(await verifyPlayer(path.resolve(args[0])), null, 2));
  else throw new Error('Expected build <Electron runtime> <new directory> or verify <player directory>');
}

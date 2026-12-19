// Both directory receipts must already have been verified against their files.
// The version alone cannot distinguish two different builds of the same release.
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import handbook from '../../desktop/help-window.cjs';
import portable from '../../desktop/portable-player.cjs';

const template = 'resources/services/terre/assets/templates/WebGAL_Template/';
const playerEngine = 'resources/engine/';
export function checkPair(studio, player, runtime, app) {
  if (studio.kind !== 'makenovel-desktop-directory' || player.kind !== 'makenovel-player-directory' ||
      !studio.version || studio.version !== player.version) throw new Error('Choose matching Studio and Player versions.');
  function same(left, right, label) {
    if (!/^[a-f0-9]{64}$/.test(left) || left !== right) throw new Error('Studio and Player differ at ' + label);
  }
  const compare = (a, b = a) => same(studio.files[a], player.files[b], b);
  compare('MakeNovel.exe', 'MakeNovel Player.exe');
  for (const file of ['manifest.mjs', 'pack-reader.mjs', 'native-parser/index.cjs']) {
    compare('resources/game-manifest/' + file);
  }
  for (const file of ['help-window.cjs', ...handbook.HELP_FILES.map(name => 'help/' + name)]) {
    compare('resources/app/' + file, 'resources/desktop/' + file);
  }
  for (const field of ['sourceSha256', 'patchManifestSha256']) {
    same(runtime.source[field], player.runtime[field], field);
  }
  const expected = new Set(Object.keys(runtime.engineFiles));
  // The offline reader omits the browser-only service worker.
  expected.delete('webgal-serviceworker.js');
  const packaged = Object.keys(player.files).filter(file => file.startsWith(playerEngine));
  if (!expected.has('index.html') || packaged.length !== expected.size) throw new Error('Different engine file sets.');
  for (const name of expected) {
    same(runtime.engineFiles[name], studio.files[template + name], template + name);
    compare(template + name, playerEngine + name);
  }
  same(app?.portablePlayerSha256, portable.playerFingerprint(player.files), 'portable Player payload');
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const [studio, player] = process.argv.slice(2);
  const read = async file => JSON.parse(await fs.readFile(file, 'utf8'));
  checkPair(await read(path.join(studio, 'makenovel-desktop.json')), await read(path.join(player, 'makenovel-player.json')),
    await read(path.join(studio, 'resources/notices/runtime-build.json')),
    await read(path.join(studio, 'resources/app/package.json')));
}

import assert from 'node:assert/strict';
import test from 'node:test';
import handbook from '../../desktop/help-window.cjs';
import portable from '../../desktop/portable-player.cjs';
import { checkPair } from './check-pair.mjs';

function fixture() {
  const digest = '1'.repeat(64);
  const template = 'resources/services/terre/assets/templates/WebGAL_Template/';
  const runtime = { source: { sourceSha256: digest, patchManifestSha256: digest },
    engineFiles: { 'index.html': digest, 'assets/game.js': digest, 'webgal-serviceworker.js': digest } };
  const studio = { kind: 'makenovel-desktop-directory', version: '1.0.0', files: { 'MakeNovel.exe': digest } };
  const player = { kind: 'makenovel-player-directory', version: '1.0.0', runtime: { ...runtime.source },
    files: { 'MakeNovel Player.exe': digest } };
  for (const name of ['manifest.mjs', 'pack-reader.mjs', 'native-parser/index.cjs']) {
    studio.files['resources/game-manifest/' + name] = player.files['resources/game-manifest/' + name] = digest;
  }
  for (const name of ['help-window.cjs', ...handbook.HELP_FILES.map(file => 'help/' + file)]) {
    studio.files['resources/app/' + name] = player.files['resources/desktop/' + name] = digest;
  }
  for (const name of Object.keys(runtime.engineFiles)) {
    studio.files[template + name] = digest;
    if (name !== 'webgal-serviceworker.js') player.files['resources/engine/' + name] = digest;
  }
  player.files['resources/app/main.mjs'] = digest;
  const app = { portablePlayerSha256: portable.playerFingerprint(player.files) };
  return { studio, player, runtime, check: () => checkPair(studio, player, runtime, app) };
}

test('a verified Player receipt must match the fingerprint built into Studio', () => {
  const { studio, player, runtime, check } = fixture();
  assert.throws(() => checkPair(studio, player, runtime), /portable Player/);
  player.files['resources/app/main.mjs'] = 'f'.repeat(64);
  assert.throws(check, /portable Player/);
});

test('suite accepts a matched offline engine and rejects the wrong product or release', () => {
  const { studio, player, runtime, check } = fixture();
  check();
  assert.throws(() => checkPair(player, studio, runtime), /matching/);
  player.version = '1.0.1';
  assert.throws(check, /matching/);
});

test('the same version cannot conceal a different engine, reader, parser, executable or help', () => {
  for (const name of Object.keys(fixture().player.files)) {
    const { player, check } = fixture();
    player.files[name] = '2'.repeat(64);
    assert.throws(check, /differ/, name);
  }
  for (const field of ['sourceSha256', 'patchManifestSha256']) {
    const { player, check } = fixture();
    player.runtime[field] = '3'.repeat(64);
    assert.throws(check, /differ/);
  }
  const { runtime, check } = fixture();
  runtime.engineFiles['index.html'] = '4'.repeat(64);
  assert.throws(check, /differ/);
});

test('missing and extra runtime files are refused even if counts match', () => {
  const { player, check } = fixture();
  player.files['resources/engine/extra.js'] = '5'.repeat(64);
  assert.throws(check, /sets/);
  delete player.files['resources/engine/index.html'];
  assert.throws(check, /differ/);
  delete player.files['resources/engine/extra.js'];
  assert.throws(check, /sets/);
});

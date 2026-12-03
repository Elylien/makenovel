import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { audioAcceptanceFiles, generateAudioAcceptance, tones } from './generate.mjs';
import { loadRuntimeHarness } from '../integrated-story-demo/runtime-harness.mjs';
import { verifyGame } from '../game-manifest/manifest.mjs';
import { REPO } from '../stage-demo/generate.mjs';

const files = audioAcceptanceFiles('audio-test');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

for (const tone of tones) test(`actual WAV ${tone.frequency} Hz is decodable mono PCM16, bounded and deterministic`, () => {
  const wav = files.get(tone.path);
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
  assert.equal(wav.readUInt32LE(4), wav.length - 8);
  assert.equal(wav.toString('ascii', 8, 16), 'WAVEfmt ');
  assert.equal(wav.readUInt16LE(20), 1);
  assert.equal(wav.readUInt16LE(22), 1);
  assert.equal(wav.readUInt16LE(34), 16);
  assert.equal(wav.toString('ascii', 36, 40), 'data');
  const rate = wav.readUInt32LE(24);
  assert.equal(wav.readUInt32LE(40), rate * tone.seconds * 2);
  assert.equal(wav.length, 44 + rate * tone.seconds * 2);
  let peak = 0, sumSquares = 0, crossings = 0, sum = 0;
  for (let i = rate; i < rate * 2; i++) {
    const sample = wav.readInt16LE(44 + i * 2) / 32768;
    const previous = wav.readInt16LE(44 + (i - 1) * 2) / 32768;
    peak = Math.max(peak, Math.abs(sample)); sumSquares += sample * sample; sum += sample;
    if (sample >= 0 && previous < 0) crossings++;
  }
  assert.ok(peak > 0.11 && peak <= 0.1201, `low-gain peak ${peak}`);
  assert.ok(Math.sqrt(sumSquares / rate) > 0.08, 'steady tone is not accidental silence');
  assert.ok(Math.abs(sum / rate) < 0.00001, 'no DC offset');
  assert.ok(Math.abs(crossings - tone.frequency) <= 1, `measured ${crossings} Hz`);
  assert.equal(wav.readInt16LE(44), 0, 'gentle start');
  assert.ok(Math.abs(wav.readInt16LE(wav.length - 2)) <= 4, 'gentle end');
  assert.deepEqual(audioAcceptanceFiles('another-identity').get(tone.path), wav);
});

test('production parser resolves audio resources, paired loop stop, silence and 40-to-10 volume checkpoints', async () => {
  const { h, types } = await loadRuntimeHarness();
  const raw = files.get('game/scene/start.txt');
  const parsed = h.parse(raw, 'start.txt', './game/scene/start.txt');
  for (const asset of parsed.assetsList) assert.ok(files.has(asset.url.replace(/^\.\//, '')), asset.url);
  const arg = (s, key) => s.args.find(a => a.key === key)?.value;
  const audio = parsed.sentenceList.filter(s => [types.bgm, types.playEffect].includes(s.command));
  assert.deepEqual(audio.filter(s => s.command === types.bgm).map(s => [path.basename(s.content), arg(s, 'volume')]),
    [['bgm-220.wav', 40], ['', undefined], ['bgm-220.wav', 40], ['bgm-220.wav', 10], ['', undefined]]);
  const effects = audio.filter(s => s.command === types.playEffect);
  assert.equal(effects.length, 2);
  assert.equal(arg(effects[0], 'id'), 'diagnostic');
  assert.equal(arg(effects[1], 'id'), 'diagnostic');
  assert.equal(effects[1].content, '');
  const voices = parsed.sentenceList.filter(s => arg(s, 'vocal'));
  assert.equal(voices.length, 1);
  assert.match(arg(voices[0], 'vocal'), /voice-440\.wav$/);
  const checkpoints = parsed.sentenceList.filter(s => s.command === types.say).map(s => s.content.match(/【A(\d)/)?.[1]);
  assert.deepEqual(checkpoints, ['0', '1', '2', '3', '4', '5', '6', '7']);
  const ids = [...raw.matchAll(/@makenovel-node (\S+)/g)].map(m => m[1]);
  assert.equal(ids.length, 18); assert.equal(new Set(ids).size, ids.length);
});

test('original diagnostics contain no network media or embedded SVG scripts', () => {
  for (const [name, bytes] of files) {
    if (name.endsWith('.svg')) assert.doesNotMatch(bytes, /<(?:image|script|foreignObject)|(?:href|url\s*\()/i, name);
    if (name.endsWith('.txt')) assert.doesNotMatch(bytes, /https?:\/\//i, name);
  }
});

test('generated projects verify, isolate player identity, and preserve existing destinations', async () => {
  const parent = await fs.mkdtemp(path.join(REPO, '.scratch/audio-acceptance-'));
  const target = path.join(parent, 'first');
  const receipt = await generateAudioAcceptance(target);
  const verified = await verifyGame(target);
  assert.equal(verified.manifestHash, receipt.manifestHash);
  assert.equal(verified.files.length, 12);
  for (const tone of receipt.tones) assert.equal(hash(await fs.readFile(path.join(target, tone.path))), tone.sha256);
  const before = await fs.readFile(path.join(target, 'game/makenovel-manifest.json'));
  await assert.rejects(generateAudioAcceptance(target), /OUTPUT_EXISTS/);
  assert.deepEqual(await fs.readFile(path.join(target, 'game/makenovel-manifest.json')), before);
  const existingFile = path.join(parent, 'keep.txt'); await fs.writeFile(existingFile, 'keep');
  await assert.rejects(generateAudioAcceptance(existingFile), /OUTPUT_EXISTS/);
  assert.equal(await fs.readFile(existingFile, 'utf8'), 'keep');
  const second = await generateAudioAcceptance(path.join(parent, 'second'));
  assert.notEqual(second.gameKey, receipt.gameKey); assert.notEqual(second.projectId, receipt.projectId);
});

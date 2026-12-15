import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { integratedStoryFiles, generateIntegratedStory } from './generate.mjs';
import { loadRuntimeHarness } from './runtime-harness.mjs';
import { verifyGame } from '../game-manifest/manifest.mjs';
import { REPO } from '../stage-demo/generate.mjs';

const harness = await loadRuntimeHarness();
const files = integratedStoryFiles('integration-test');
const parsed = new Map([...files].filter(([name]) => name.startsWith('game/scene/')).map(([name, raw]) =>
  [name, harness.h.parse(raw, path.basename(name), './' + name)]));
const { types } = harness;

test('real parser resolves all three scenes, choice labels, conditions and actual media resources', () => {
  const ids = new Set();
  for (const [name, parsedScene] of parsed) {
    const labels = new Set(parsedScene.sentenceList.filter(s => s.command === types.label).map(s => s.content));
    for (const sentence of parsedScene.sentenceList) {
      if (sentence.command === types.callScene) assert.ok(files.has(sentence.content.replace(/^\.\//, '')), sentence.content);
      if (sentence.command === types.jumpLabel) assert.ok(labels.has(sentence.content), sentence.content);
      if (sentence.command === types.choose) for (const option of sentence.content.split('|')) assert.ok(labels.has(option.split(':')[1]));
    }
    for (const asset of parsedScene.assetsList) assert.ok(files.has(asset.url.replace(/^\.\//, '')), asset.url);
    for (const [, id] of files.get(name).matchAll(/@makenovel-node (\S+)/g)) {
      assert.ok(!ids.has(id), `Duplicate identity ${id}`); ids.add(id);
    }
    assert.equal([...files.get(name).matchAll(/@makenovel-node /g)].length,
      files.get(name).split('\r\n').filter(line => line && !line.replace(/^\uFEFF/, '').startsWith(';')).length);
  }
  assert.equal(ids.size, 29);
  const conditional = parsed.get('game/scene/start.txt').sentenceList.filter(s => s.args.some(a => a.key === 'when'));
  assert.deepEqual(conditional.map(s => s.args.find(a => a.key === 'when').value), ['route==1', 'route==2']);
});

for (const [index, route, token, echo, ending] of [[0, 1, 11, 111, '窗边结局'], [1, 2, 22, 122, '月台结局']]) {
  test(`production executor, local scope and call/return controllers traverse route ${route}`, async () => {
    const h = harness.reset(files);
    await harness.advance(); // opening
    await harness.advance(); // choice
    await harness.choose(index); // memory, depth 1
    assert.match(h.dialogues.at(-1), new RegExp(`回廊·普通档.*路线${route}，信号${token}`));
    assert.equal(h.WebGAL.sceneManager.sceneData.sceneStack.length, 1);
    assert.equal(h.WebGAL.sceneManager.sceneData.currentLocals.token, token);
    await harness.advance(); // echo, depth 2
    assert.match(h.dialogues.at(-1), new RegExp(`回声·快速档.*回声${echo}`));
    assert.equal(h.WebGAL.sceneManager.sceneData.sceneStack.length, 2);
    assert.equal(h.WebGAL.sceneManager.sceneData.currentLocals.echoToken, echo);
    assert.equal(h.WebGAL.sceneManager.sceneData.currentLocals.token, undefined);
    await harness.advance(); // returns echo into stage, restores memory locals
    assert.match(h.dialogues.at(-1), new RegExp(`归途·自动继续.*信号${token}，回声${echo}`));
    assert.equal(h.WebGAL.sceneManager.sceneData.sceneStack.length, 1);
    assert.equal(h.WebGAL.sceneManager.sceneData.currentLocals.token, token);
    assert.equal(h.WebGAL.sceneManager.sceneData.currentLocals.echoToken, undefined);
    await harness.advance(); // returns to start
    assert.match(h.dialogues.at(-1), new RegExp(`回到书桌.*信号是${token}，远处回声是${echo}`));
    assert.equal(h.WebGAL.sceneManager.sceneData.sceneStack.length, 0);
    assert.deepEqual(h.WebGAL.sceneManager.sceneData.currentLocals, {});
    assert.deepEqual(h.stage.GameVar, { route, reply: token, echoResult: echo });
    await harness.advance();
    assert.match(h.dialogues.at(-1), new RegExp(ending));
    await harness.advance();
    assert.equal(h.ended, true);
    assert.equal(h.dialogues.length, 6);
    assert.equal(h.errors.length, 0);
  });
}

test('missing called scene cannot leave a spurious frame or replace current locals', async () => {
  const broken = new Map(files); broken.delete('game/scene/memory.txt');
  const h = harness.reset(broken);
  await harness.advance(); await harness.advance(); await harness.choose(0);
  assert.equal(h.WebGAL.sceneManager.sceneData.sceneStack.length, 0);
  assert.equal(h.WebGAL.sceneManager.sceneData.currentScene.sceneName, 'start.txt');
  assert.deepEqual(h.WebGAL.sceneManager.sceneData.currentLocals, {});
  assert.equal(h.dialogues.length, 1);
  assert.equal(h.errors.length, 1);
});

test('original assets have no external SVG references or executable embedded content', () => {
  for (const [name, value] of files) if (name.endsWith('.svg')) {
    assert.doesNotMatch(value, /<(?:image|script|foreignObject)|(?:href|url\s*\()/i, name);
  }
  assert.equal([...files.keys()].filter(name => name.includes('/figure/')).length, 2);
  assert.notEqual(files.get('game/background/day.svg'), files.get('game/background/night.svg'));
});

test('generation seals all sources and refuses existing project/file paths without modifying them', async () => {
  const parent = await fs.mkdtemp(path.join(REPO, '.scratch/integrated-story-'));
  const target = path.join(parent, 'new-story');
  const receipt = await generateIntegratedStory(target);
  assert.equal(receipt.version, 2);
  assert.deepEqual(receipt.saveSlots, { bottomPanelQuickSave: 'saves0', automaticContinue: 'saves-fast', independent: true });
  assert.match(receipt.limitation, /ordinary slot 0 \(saves0\).*independent saves-fast/);
  assert.doesNotMatch(receipt.limitation, /share the same runtime slot/);
  const storedReceipt = JSON.parse(await fs.readFile(path.join(target, 'integrated-story-receipt.json'), 'utf8'));
  assert.equal(storedReceipt.version, receipt.version);
  assert.deepEqual(storedReceipt.saveSlots, receipt.saveSlots);
  const verified = await verifyGame(target);
  assert.equal(verified.manifestHash, receipt.manifestHash);
  assert.equal(verified.files.length, 13);
  const before = await fs.readFile(path.join(target, 'game/makenovel-manifest.json'));
  await assert.rejects(generateIntegratedStory(target), /OUTPUT_EXISTS/);
  assert.deepEqual(await fs.readFile(path.join(target, 'game/makenovel-manifest.json')), before);
  const existing = path.join(parent, 'keep.txt');
  await fs.writeFile(existing, 'keep');
  await assert.rejects(generateIntegratedStory(existing), /OUTPUT_EXISTS/);
  assert.equal(await fs.readFile(existing, 'utf8'), 'keep');
  const second = await generateIntegratedStory(path.join(parent, 'another-story'));
  assert.notEqual(second.gameKey, receipt.gameKey);
  assert.notEqual(second.projectId, receipt.projectId);
});

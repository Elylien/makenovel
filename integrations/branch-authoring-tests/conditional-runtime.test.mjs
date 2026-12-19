import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadConditionalRuntimeHarness } from './conditional-runtime-harness.mjs';

const { createBranchSession, commitBranchSession } = await import(pathToFileURL(path.join(process.env.BRANCH_AUTHORING_BUNDLE, 'branch.mjs')));
const harness = await loadConditionalRuntimeHarness();
const { h, reset, advance, click, choices } = harness;
after(() => harness.dispose());

function branchInput() {
  return { options: [
    { text: '回访雨夜', speaker: '', dialogue: '决定回访。', condition: { variable: 'trust', operator: '>=', value: 5, mode: 'hide' }, destination: { mode: 'callScene', scene: '回忆/雨夜.txt' } },
    { text: '走向结局', speaker: '', dialogue: '决定离开。', condition: { variable: 'trust', operator: '>=', value: 5, mode: 'disable' }, destination: { mode: 'changeScene', scene: '结局/晨光.txt' } },
    { text: '留在站厅', speaker: '', dialogue: '决定留下。' },
  ], mergeSpeaker: '', mergeDialogue: '共同后续。' };
}
function generate(data = branchInput()) {
  let id = 0;
  return commitBranchSession('', 0, createBranchSession('', 0), data, () => `runtime_node_${++id}`, () => 'runtime_branch').source;
}
function files(value, data = branchInput()) {
  return new Map([
    ['game/scene/start.txt', (value === undefined ? '' : `setVar:trust=${value};\n`) + generate(data)],
    ['game/scene/回忆/雨夜.txt', 'setVar:trust=trust+1;\nsay:雨夜回忆。;\nreturn;\n'],
    ['game/scene/结局/晨光.txt', 'say:独立结局。;\nend;\n'],
  ]);
}
const visible = () => choices().map(({ text, enabled }) => ({ text, enabled }));

test('skipped commands leave short dialogue context intact until the actual exit is reached', async () => {
  reset(new Map([['game/scene/start.txt', [
    'setVar:flag=0;', 'end -when=flag==1;', 'choose:结束:done -when=flag==1;',
    'say:仍在对话中;', 'label:done;', 'say:已退出;', 'end;',
  ].join('\n')]]));
  const progress={ scene: './game/scene/start.txt', mode:'dynamic', exit:'done', limit:3, id:'test', topics:['first'] };
  h.stage.dialogueProgress=progress;
  await advance();
  assert.deepEqual(h.stage.dialogueProgress,progress);
  await advance();
  assert.equal(h.stage.dialogueProgress,undefined);
});

test('low variable hides a route, renders the disabled route inert and keeps fallback playable', async () => {
  reset(files(2)); await advance();
  assert.equal(h.stage.GameVar.trust, 2);
  assert.deepEqual(visible(), [{ text: '走向结局', enabled: false }, { text: '留在站厅', enabled: true }]);
  const before = structuredClone(h.WebGAL.sceneManager.sceneData);
  await click('走向结局');
  assert.deepEqual(h.WebGAL.sceneManager.sceneData, before);
  assert.deepEqual(h.dialogues, []);
  assert.deepEqual(h.fetches, []);
  assert.equal(h.clickSounds, 0);
  assert.ok(h.choice);
  await assert.rejects(click('回访雨夜'), /No rendered option/);
  await click('留在站厅');
  assert.equal(h.choice, null);
  assert.equal(h.clickSounds, 1);
  assert.deepEqual(h.dialogues, ['决定留下。']);
  await advance();
  assert.deepEqual(h.dialogues, ['决定留下。', '共同后续。']);
  await advance(); assert.equal(h.ended, true);
  assert.deepEqual(h.errors, []);
});

test('high variable enables both routes and callScene returns through the generated merge jump', async () => {
  reset(files(5)); await advance();
  assert.deepEqual(visible(), ['回访雨夜', '走向结局', '留在站厅'].map(text => ({ text, enabled: true })));
  await click('回访雨夜');
  assert.deepEqual(h.dialogues, ['决定回访。']);
  await advance();
  assert.deepEqual(h.dialogues, ['决定回访。', '雨夜回忆。']);
  assert.equal(h.stage.GameVar.trust, 6);
  assert.equal(h.WebGAL.sceneManager.sceneData.sceneStack.length, 1);
  assert.equal(h.WebGAL.sceneManager.sceneData.currentScene.sceneUrl, './game/scene/回忆/雨夜.txt');
  await advance();
  assert.deepEqual(h.dialogues, ['决定回访。', '雨夜回忆。', '共同后续。']);
  assert.equal(h.WebGAL.sceneManager.sceneData.sceneStack.length, 0);
  assert.equal(h.WebGAL.sceneManager.sceneData.currentScene.sceneUrl, './game/scene/start.txt');
  assert.deepEqual(h.fetches, ['./game/scene/回忆/雨夜.txt', './game/scene/start.txt']);
  await advance(); assert.equal(h.ended, true);
  assert.deepEqual(h.errors, []);
});

test('changeScene plays local dialogue then the destination ending without executing merge or another route', async () => {
  reset(files(9)); await advance(); await click('走向结局');
  assert.deepEqual(h.dialogues, ['决定离开。']);
  await advance();
  assert.deepEqual(h.dialogues, ['决定离开。', '独立结局。']);
  assert.equal(h.WebGAL.sceneManager.sceneData.currentScene.sceneUrl, './game/scene/结局/晨光.txt');
  assert.equal(h.WebGAL.sceneManager.sceneData.sceneStack.length, 0);
  await advance(); assert.equal(h.ended, true);
  assert.deepEqual(h.fetches, ['./game/scene/结局/晨光.txt']);
  assert.deepEqual(h.errors, []);
});

test('callScene without explicit return restores its caller at the generated merge jump', async () => {
  const scenes = files(5); scenes.set('game/scene/回忆/雨夜.txt', 'say:自然返回。;\n');
  reset(scenes); await advance(); await click('回访雨夜'); await advance(); await advance();
  assert.deepEqual(h.dialogues, ['决定回访。', '自然返回。', '共同后续。']);
  assert.equal(h.WebGAL.sceneManager.sceneData.sceneStack.length, 0);
  assert.deepEqual(h.errors, []);
});

test('all authored numeric comparisons are evaluated by production whenChecker, including negative decimals', async () => {
  const cases = [
    ['==', -2.5, -2.5, true], ['==', -2.5, -2.4, false],
    ['!=', -2.5, -2.4, true], ['!=', -2.5, -2.5, false],
    ['>', -2.5, -2.4, true], ['>', -2.5, -2.5, false],
    ['>=', -2.5, -2.5, true], ['>=', -2.5, -2.6, false],
    ['<', -2.5, -2.6, true], ['<', -2.5, -2.5, false],
    ['<=', -2.5, -2.5, true], ['<=', -2.5, -2.4, false],
    ['==', 1e21, 1e21, true], ['==', 1e-7, 1e-7, true], ['==', -1.25e-8, -1.25e-8, true],
  ];
  for (const [operator, threshold, value, expected] of cases) {
    const data = branchInput();
    for (const option of data.options.slice(0, 2)) Object.assign(option.condition, { operator, value: threshold });
    reset(files(value, data)); await advance();
    assert.equal(h.stage.GameVar.trust, value);
    assert.deepEqual(visible(), [
      ...(expected ? [{ text: '回访雨夜', enabled: true }] : []),
      { text: '走向结局', enabled: expected }, { text: '留在站厅', enabled: true },
    ], `trust=${value}; comparison ${operator}${threshold}`);
    assert.deepEqual(h.errors, []);
  }
});

test('uninitialized comparison variable still leaves the unconditional route usable', async () => {
  reset(files(undefined)); await advance();
  assert.equal(h.stage.GameVar.trust, undefined);
  assert.deepEqual(visible(), [{ text: '走向结局', enabled: false }, { text: '留在站厅', enabled: true }]);
  await click('留在站厅'); await advance();
  assert.deepEqual(h.dialogues, ['决定留下。', '共同后续。']);
});

test('fast preview defaultChoose cannot bypass hidden or disabled authored routes', async () => {
  for (const defaultChoice of [1, 2]) {
    const scenes = files(2);
    scenes.set('game/scene/start.txt', scenes.get('game/scene/start.txt').replace(/(choose:[^;]+);/, `$1 -defaultChoose=${defaultChoice};`));
    reset(scenes, { fastPreview: true }); await advance();
    assert.ok(h.choice); assert.deepEqual(h.dialogues, []);
    assert.deepEqual(visible(), [{ text: '走向结局', enabled: false }, { text: '留在站厅', enabled: true }]);
  }
  const scenes = files(2);
  scenes.set('game/scene/start.txt', scenes.get('game/scene/start.txt').replace(/(choose:[^;]+);/, '$1 -defaultChoose=3;'));
  reset(scenes, { fastPreview: true }); await advance();
  assert.equal(h.choice, null);
  assert.deepEqual(h.dialogues, ['决定留下。']);
});

test('ordinary play continues to require a click even when defaultChoose is valid', async () => {
  const scenes = files(9);
  scenes.set('game/scene/start.txt', scenes.get('game/scene/start.txt').replace(/(choose:[^;]+);/, '$1 -defaultChoose=3;'));
  reset(scenes); await advance();
  assert.ok(h.choice); assert.deepEqual(h.dialogues, []);
  await click('留在站厅'); assert.deepEqual(h.dialogues, ['决定留下。']);
});

test('missing destinations report the real scene load failure and do not fabricate transition or return frames', async () => {
  for (const [option, target, localDialogue] of [
    ['回访雨夜', 'game/scene/回忆/雨夜.txt', '决定回访。'],
    ['走向结局', 'game/scene/结局/晨光.txt', '决定离开。'],
  ]) {
    const scenes = files(5); scenes.delete(target);
    reset(scenes); await advance(); await click(option); await advance();
    assert.deepEqual(h.dialogues, [localDialogue]);
    assert.equal(h.errors.length, 1);
    assert.equal(h.errors[0][0], '场景调用错误');
    assert.match(String(h.errors[0][1]), /missing scene/);
    assert.ok(String(h.errors[0][1]).includes(target));
    assert.equal(h.WebGAL.sceneManager.sceneData.currentScene.sceneUrl, './game/scene/start.txt');
    assert.equal(h.WebGAL.sceneManager.sceneData.sceneStack.length, 0);
    assert.equal(h.WebGAL.sceneManager.lockSceneWrite, false);
    assert.equal(h.WebGAL.sceneManager.sceneWritePromise, null);
    assert.equal(h.ended, false);
    await advance();
    assert.deepEqual(h.dialogues, [localDialogue, '共同后续。']);
    assert.equal(h.errors.length, 1);
    await advance(); assert.equal(h.ended, true);
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { loadStoryRestoreHarness } from './story-restore-harness.mjs';

function story(runtime) {
  const branch = { options: [
    { text: '条件回忆', speaker: '', dialogue: '进入回忆前。', condition: { variable: 'trust', operator: '>=', value: 5, mode: 'hide' }, destination: { mode: 'callScene', scene: '章节/回忆.txt' } },
    { text: '条件结局', speaker: '', dialogue: '前往结局。', condition: { variable: 'trust', operator: '>=', value: 5, mode: 'disable' }, destination: { mode: 'changeScene', scene: '结局/清晨.txt' } },
    { text: '无条件后续', speaker: '', dialogue: '普通路线。' },
  ], mergeSpeaker: '', mergeDialogue: '分支汇合。' };
  let node = 0;
  const generated = runtime.commitBranchSession('', 0, runtime.createBranchSession('', 0), branch, () => `restore_node_${++node}`, () => 'restore_branch').source;
  return new Map([
    ['game/scene/start.txt', 'setVar:echoResult=0;\nchoose:高信任:high|低信任:low;\nlabel:high;\nsetVar:trust=6;\njumpLabel:branch;\nlabel:low;\nsetVar:trust=1;\nlabel:branch;\n' + generated],
    ['game/scene/章节/回忆.txt', 'setVar:token=trust+10 -local;\nsay:外层回忆{token}。;\ncallScene:章节/深层/回声.txt -seed={token} -writeReturnTo=echoResult;\nsay:外层归来{token}，回声{echoResult}。;\nreturn:token;\n'],
    ['game/scene/章节/深层/回声.txt', 'setVar:echoToken=seed+100 -local;\nsay:深层回声{echoToken}。;\nreturn:echoToken;\n'],
    ['game/scene/结局/清晨.txt', 'say:清晨结局。;\nend;\n'],
  ]);
}
async function page(t, files, disk) {
  const harness = await loadStoryRestoreHarness();
  t.after(() => harness.dispose());
  const scenes = files ?? story(harness.runtime);
  await harness.reset(scenes, { disk });
  return { ...harness, files: scenes };
}
async function enterMemory(p) {
  await p.advance(); await p.click('高信任');
  assert.deepEqual(p.choices().map(({ text, enabled }) => ({ text, enabled })), [
    { text: '条件回忆', enabled: true }, { text: '条件结局', enabled: true }, { text: '无条件后续', enabled: true },
  ]);
  await p.click('条件回忆'); await p.advance();
  assert.equal(p.h.stage.showText, '外层回忆16。');
  assert.equal(p.h.WebGAL.sceneManager.sceneData.sceneStack.length, 1);
}
async function enterLowBranch(p) {
  await p.reset(p.files, { disk: p.h.disk });
  await p.advance(); await p.click('低信任');
  assert.deepEqual(p.choices().map(({ text, enabled }) => ({ text, enabled })), [
    { text: '条件结局', enabled: false }, { text: '无条件后续', enabled: true },
  ]);
}
async function waitForStored(p, key) {
  const until = Date.now() + 3000;
  while (!p.h.disk.has(key)) {
    if (Date.now() > until) assert.fail(`Timed out waiting for production queued save ${key}: ${p.runtime.getSaveStatus().error}`);
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  await p.runtime.settlePlayerStorageWrites();
}

test('production ordinary save restores two nested call frames, locals and branch variables before returning exactly to merge', async t => {
  const p = await page(t); await enterMemory(p); await p.advance();
  assert.equal(p.h.stage.showText, '深层回声116。');
  assert.equal(await p.runtime.saveGame(1), true, p.runtime.getSaveStatus().error);
  const namespace = p.h.WebGAL.gameKey;
  const saved = structuredClone(p.h.disk.get(namespace + '-saves1'));
  assert.equal(saved.sceneData.sceneStack.length, 2);
  assert.deepEqual(saved.sceneData.currentLocals, { seed: 16, writeReturnTo: 'echoResult', echoToken: 116 });
  assert.equal(saved.sceneData.sceneStack[1].locals.token, 16);
  assert.equal(saved.sceneData.sceneStack[1].writeReturnTo, 'echoResult');
  await enterLowBranch(p);
  assert.equal(p.h.stage.GameVar.trust, 1);
  await p.runtime.getSavesFromStorage(1, 1);
  assert.equal(await p.runtime.loadGame(1), true, p.runtime.getSaveStatus().error);
  assert.equal(p.h.stage.showText, '深层回声116。');
  assert.equal(p.h.choice, null);
  assert.equal(p.h.stage.GameVar.trust, 6);
  assert.equal(p.h.stage.GameVar.echoResult, 0);
  assert.deepEqual(p.h.WebGAL.sceneManager.sceneData.currentLocals, { seed: 16, writeReturnTo: 'echoResult', echoToken: 116 });
  await p.advance();
  assert.equal(p.h.stage.showText, '外层归来16，回声116。');
  assert.deepEqual(p.h.WebGAL.sceneManager.sceneData.currentLocals, { token: 16 });
  assert.equal(p.h.WebGAL.sceneManager.sceneData.sceneStack.length, 1);
  await p.advance();
  assert.equal(p.h.stage.showText, '分支汇合。');
  assert.equal(p.h.WebGAL.sceneManager.sceneData.currentScene.sceneUrl, './game/scene/start.txt');
  assert.deepEqual(p.h.WebGAL.sceneManager.sceneData.currentLocals, {});
  assert.deepEqual(p.h.stage.GameVar, { trust: 6, echoResult: 116 });
  assert.equal(p.h.WebGAL.sceneManager.sceneData.sceneStack.length, 0);
  assert.deepEqual(p.h.dialogues, ['外层归来16，回声116。', '分支汇合。']);
  assert.deepEqual(p.h.disk.get(namespace + '-saves1'), saved, 'Resuming and returning must not mutate persisted slot');
});

test('bottom-panel quick slot saves0 remains independent of automatic saves-fast and both restore their original call depth', async t => {
  const p = await page(t); await enterMemory(p);
  assert.equal(await p.runtime.saveGame(0), true, p.runtime.getSaveStatus().error);
  const namespace = p.h.WebGAL.gameKey;
  const quickKey = namespace + '-saves0', automaticKey = namespace + '-saves-fast';
  const quick = structuredClone(p.h.disk.get(quickKey));
  assert.equal(quick.sceneData.sceneStack.length, 1);
  await p.advance();
  p.runtime.autoFastSaveGame();
  await waitForStored(p, automaticKey); p.runtime.autoFastSaveGame.cancel();
  const automatic = structuredClone(p.h.disk.get(automaticKey));
  assert.equal(automatic.sceneData.sceneStack.length, 2);
  assert.equal(automatic.nowStageState.showText, '深层回声116。');
  assert.deepEqual(p.h.disk.get(quickKey), quick);
  assert.deepEqual(p.h.storageWrites, [quickKey, automaticKey]);
  await enterLowBranch(p);
  assert.equal(await p.runtime.loadFastSaveGame(), true, p.runtime.getSaveStatus().error);
  assert.equal(p.h.stage.showText, '深层回声116。');
  await p.advance(); await p.advance();
  assert.equal(p.h.stage.showText, '分支汇合。');
  await p.runtime.getSavesFromStorage(0, 0);
  assert.equal(await p.runtime.loadGame(0), true, p.runtime.getSaveStatus().error);
  assert.equal(p.h.stage.showText, '外层回忆16。');
  assert.equal(p.h.stage.GameVar.echoResult, 0);
  assert.equal(p.h.WebGAL.sceneManager.sceneData.sceneStack.length, 1);
  await p.advance(); await p.advance(); await p.advance();
  assert.equal(p.h.stage.showText, '分支汇合。');
  assert.deepEqual(p.h.disk.get(quickKey), quick);
  assert.deepEqual(p.h.disk.get(automaticKey), automatic);
});

test('fresh module page reloads persisted nested-call snapshot through production storage and restores return destinations', async t => {
  const first = await page(t); await enterMemory(first); await first.advance();
  assert.equal(await first.runtime.saveGame(2), true, first.runtime.getSaveStatus().error);
  const disk = first.h.disk;
  first.dispose();
  const second = await page(t, first.files, disk);
  assert.equal(second.h.storeState.saveData.saveData[2], undefined);
  assert.deepEqual(second.h.WebGAL.sceneManager.sceneData.sceneStack, []);
  await second.runtime.getSavesFromStorage(2, 2);
  assert.equal(await second.runtime.loadGame(2), true, second.runtime.getSaveStatus().error);
  assert.equal(second.h.stage.showText, '深层回声116。');
  await second.advance(); await second.advance();
  assert.equal(second.h.stage.showText, '分支汇合。');
  assert.deepEqual(second.h.stage.GameVar, { trust: 6, echoResult: 116 });
  assert.deepEqual(second.h.WebGAL.sceneManager.sceneData.sceneStack, []);
});

test('restoring a conditional choice recalculates visibility and disabled callbacks from saved variables', async t => {
  const p = await page(t); await enterLowBranch(p);
  assert.equal(await p.runtime.saveGame(3), true, p.runtime.getSaveStatus().error);
  await p.reset(p.files, { disk: p.h.disk });
  await p.advance(); await p.click('高信任');
  assert.equal(p.choices().length, 3);
  await p.runtime.getSavesFromStorage(3, 3);
  assert.equal(await p.runtime.loadGame(3), true, p.runtime.getSaveStatus().error);
  assert.equal(p.h.stage.GameVar.trust, 1);
  assert.deepEqual(p.choices().map(({ text, enabled }) => ({ text, enabled })), [
    { text: '条件结局', enabled: false }, { text: '无条件后续', enabled: true },
  ]);
  const before = structuredClone(p.h.WebGAL.sceneManager.sceneData);
  await p.click('条件结局');
  assert.deepEqual(p.h.WebGAL.sceneManager.sceneData, before);
  assert.equal(p.h.choice?.performName, 'choose');
  await p.click('无条件后续'); await p.advance();
  assert.equal(p.h.stage.showText, '分支汇合。');
  assert.equal(p.h.stage.GameVar.trust, 1);
  assert.equal(p.h.fetches.length, 0, 'Neither disabled nor unrelated call route executes');
});

for (const failure of ['missing-parent', 'changed-child', 'invalid-parent-pointer']) {
  test(`real save compatibility and preflight reject ${failure} without replacing active low branch or slot`, async t => {
    const p = await page(t); await enterMemory(p); await p.advance();
    assert.equal(await p.runtime.saveGame(4), true, p.runtime.getSaveStatus().error);
    await enterLowBranch(p); await p.runtime.getSavesFromStorage(4, 4);
    const slotKey = p.h.WebGAL.gameKey + '-saves4';
    const saved = structuredClone(p.h.disk.get(slotKey));
    if (failure === 'missing-parent') p.h.files.delete('game/scene/章节/回忆.txt');
    if (failure === 'changed-child') p.h.files.set('game/scene/章节/深层/回声.txt', 'say:changed;\nreturn;');
    if (failure === 'invalid-parent-pointer') p.h.storeState.saveData.saveData[4].sceneData.sceneStack[1].continueLine = 9999;
    const scene = structuredClone(p.h.WebGAL.sceneManager.sceneData);
    const stage = structuredClone(p.h.stage);
    const choice = p.h.choice;
    assert.equal(await p.runtime.loadGame(4), false);
    assert.deepEqual(p.h.WebGAL.sceneManager.sceneData, scene);
    assert.deepEqual(p.h.stage, stage);
    assert.equal(p.h.choice, choice);
    assert.equal(p.h.WebGAL.sceneManager.lockSceneWrite, false);
    assert.deepEqual(p.h.disk.get(slotKey), saved);
    assert.match(p.runtime.getSaveStatus().error, /无法读取作品文件|作品内容已变化|父调用位置/);
  });
}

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

test('production close checks version, keeps A after write failure and continues B only after successful retry', async t => {
  const p = await page(t, new Map([['game/scene/start.txt', 'say:A;\nsay:B;\nend;']]));
  await p.advance();
  assert.equal((await p.runtime.flushPlayerProgressOnClose()).status, 'saved');
  const key = p.h.WebGAL.gameKey + '-saves-fast';
  const old = structuredClone(p.h.disk.get(key));
  assert.equal(old.nowStageState.showText, 'A');
  await p.advance();
  p.h.beforeWrite = () => { throw new DOMException('fixture quota', 'QuotaExceededError'); };
  assert.deepEqual(await p.runtime.flushPlayerProgressOnClose(), { status: 'failed', reason: 'quota' });
  assert.deepEqual(p.h.disk.get(key), old);
  p.h.beforeWrite = null;
  const original = p.h.files.get('game/scene/start.txt');
  p.h.files.set('game/scene/start.txt', original + 'say:unsealed;');
  assert.deepEqual(await p.runtime.flushPlayerProgressOnClose(), { status: 'failed', reason: 'verification' });
  assert.deepEqual(p.h.disk.get(key), old);
  p.h.files.set('game/scene/start.txt', original);
  assert.equal((await p.runtime.flushPlayerProgressOnClose()).status, 'saved');
  await p.reset(p.files, { disk: p.h.disk });
  assert.equal(await p.runtime.loadFastSaveGame(), true);
  assert.equal(p.h.stage.showText, 'B');
});

test('a guarded manual slot checks the exact displayed save even if the save time is unchanged', async t => {
  const p = await page(t, new Map([['game/scene/start.txt', 'say:A;\nsay:B;\nend;']]));
  await p.advance();
  const index = 7;
  const key = p.h.WebGAL.gameKey + '-saves' + index;
  const first = p.runtime.generateCurrentStageData(index, false);
  await p.runtime.writeSaveSlot(index, first, null);
  const next = structuredClone(first);
  next.nowStageState.showText = 'Other window';
  p.h.disk.set(key, structuredClone(next));
  const count = p.h.storageWrites.length;
  for (const previous of [null, first]) {
    await assert.rejects(p.runtime.writeSaveSlot(index, first, previous), /存档 7 已变化/);
    assert.deepEqual(p.h.disk.get(key), next);
    assert.deepEqual(p.h.storeState.saveData.saveData[index], next);
    assert.equal(p.h.storageWrites.length, count);
  }
  await p.runtime.writeSaveSlot(index, first, next);
  assert.deepEqual(p.h.disk.get(key), first);
  p.h.disk.delete(key);
  await assert.rejects(p.runtime.writeSaveSlot(index, first, first), /本次未覆盖/);
  assert.equal(p.h.disk.has(key), false);
  assert.equal(p.h.storeState.saveData.saveData[index], null);
});

test('two saves from the same empty preview cannot silently replace one another', async t => {
  const p = await page(t, new Map([['game/scene/start.txt', 'say:A;\nend;']]));
  await p.advance();
  const key = p.h.WebGAL.gameKey + '-saves200';
  const wanted = p.runtime.generateCurrentStageData(200, false);
  const later = structuredClone(wanted);
  later.nowStageState.showText = 'Later';
  const first = p.runtime.writeSaveSlot(200, wanted, null);
  const second = assert.rejects(p.runtime.writeSaveSlot(200, later, null), /本次未覆盖/);
  await Promise.all([first, second]);
  assert.deepEqual(p.h.disk.get(key), wanted);
  assert.deepEqual(p.h.storageWrites.filter(k => k === key), [key]);
  assert.deepEqual(p.h.storeState.saveData.saveData[200], wanted);
});

test('exit waits for a queued slot write and observes its rejection, even at the title', async t => {
  const p = await page(t, new Map([['game/scene/start.txt', 'say:A;\nend;']]));
  await p.advance();
  const slot = p.runtime.generateCurrentStageData(1, false);
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  let queued = 0;
  p.h.beforeWrite = async () => { if (++queued === 1) await gate; else throw new Error('failed second write'); };
  const first = p.runtime.writeSaveSlot(1, slot);
  const second = assert.rejects(p.runtime.writeSaveSlot(1, null), /failed second/);
  p.h.storeState.GUI.showTitle = true;
  const closing = p.runtime.flushPlayerProgressOnClose();
  release();
  assert.deepEqual(await closing, { status: 'failed', reason: 'write' });
  await Promise.all([first, second]);
  assert.deepEqual(p.h.disk.get(p.h.WebGAL.gameKey + '-saves1'), slot);
  assert.deepEqual(await p.runtime.flushPlayerProgressOnClose(), { status: 'skipped', reason: 'title' });
});

const offlineChoice = 'choose:(trust>1)->隐藏:hidden|[trust>1]->禁用:disabled|留下:stay|离开:leave|无目标:missing|重复:dup|坏场景:missing.txt|换场:夜.txt';
const branchArg = ' -aiBranch=' + JSON.stringify({
  scope: '留在渡口或者离开', context: '雨停了', clarify: '能说清楚些吗？',
  routes: [{ id: 'stay', intent: '留下', target: 'stay' }, { id: 'leave', intent: '离开', target: 'leave' }],
});
const offlineFiles = choice => new Map([
  ['game/scene/start.txt', ['setVar:trust=0;', choice + branchArg + ';', 'label:stay;', 'say:在此等候。;', 'end;',
    'label:leave;', 'say:转身离开。;', 'end;', 'label:dup;', 'label:dup;', 'label:hidden;', 'label:disabled;'].join('\n')],
  ['game/scene/夜.txt', 'say:到了夜晚。;\nend;'],
]);
test('packed choices use the real offline view, visibility, labels, verified scenes and fixed callbacks', async t => {
  const p = await page(t, offlineFiles(offlineChoice));
  window.location = new URL('mnplay://book/index.html');
  await p.advance();
  const ui = JSON.stringify(p.h.tree);
  assert.match(ui, /离线游玩/);
  assert.doesNotMatch(ui, /API 密钥|测试连接|分支调试|提交自由表达|textarea|隐藏/);
  assert.deepEqual(p.choices().map(c => [c.text, c.enabled]), [
    ['禁用', false], ['留下', true], ['离开', true], ['无目标', false],
    ['重复', false], ['坏场景', false], ['换场', true],
  ]);
  const previous = p.choices().find(c => c.text === '离开');
  await p.click('禁用');
  assert.ok(p.h.choice);
  await p.click('留下');
  assert.equal(p.h.stage.showText, '在此等候。');
  previous.click();
  assert.deepEqual(p.h.dialogues, ['在此等候。']);
});

test('no available offline choice offers recovery without disclosing hidden choices or advancing', async t => {
  const p = await page(t, offlineFiles('choose:(trust>1)->秘密:stay|[trust>1]->禁用:leave'));
  window.location = new URL('mnplay://book/index.html');
  await p.advance();
  assert.doesNotMatch(JSON.stringify(p.h.tree), /秘密|API 密钥/);
  await p.click('打开读档菜单');
  assert.equal(p.h.storeState.GUI.showMenuPanel, true);
  assert.ok(p.h.choice);
  assert.deepEqual(p.h.dialogues, []);
});
for (const content of ['', 'none', '没有目标', '未完成:']) {
  test('missing offline destinations cannot advance or strand the player: ' + JSON.stringify(content), async t => {
    const p = await page(t, offlineFiles('choose:' + content));
    window.location = new URL('mnplay://book/index.html');
    await p.advance();
    assert.match(JSON.stringify(p.h.tree), /当前没有可用的剧情选项/);
    await p.click('打开读档菜单');
    assert.equal(p.h.storeState.GUI.showMenuPanel, true);
    assert.deepEqual(p.h.dialogues, []);
  });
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

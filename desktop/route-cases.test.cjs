'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const RouteCases = require('./route-cases.js');

const workspace = 'a'.repeat(64), other = 'b'.repeat(64), game = '渡口';
const start = 'game/scene/start.txt', end = 'game/scene/结尾.txt';
function storageFixture() {
  const data = new Map();
  return { data, get length() { return data.size; }, key: i => [...data.keys()][i] ?? null, getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value), removeItem: key => data.delete(key) };
}
const open = (storage, id = workspace, name = game) => RouteCases.create(storage, id, name);
test('long dialogue shows the differing words even after a shared paragraph', () => {
  const before = report(), after = report();
  const opening = '潮水落下又涨起。'.repeat(35);
  before.dialogues.at(-1).text = opening + '等到清晨。';
  after.dialogues.at(-1).text = opening + '等到黄昏。';
  const expected = open(storageFixture()).save('潮汐', before).expected;
  const notes = RouteCases.compare(expected, after);
  assert.equal(notes.length, 1);
  assert.match(notes[0], /清晨.*黄昏/);
});
function report(workspaceId = workspace, gameName = game) {
  return { schemaVersion: 1, executed: true, workspaceId, gameName, status: 'completed-with-omissions', reason: 'end',
    input: { gameName, entryPath: start, initialVariables: { player: '夏', trust: 3 }, initialGlobals: { unlocked: false },
      choices: [2], maxSteps: 55, presentation: 'record-and-skip', seed: 17 },
    choices: [{ step: 4, path: start, nodeId: 'fork', line: 15, selectedIndex: 2,
      options: [{ index: 1, text: '回家', enabled: false }, { index: 2, text: '登船', enabled: true }] }],
    dialogues: [{ step: 5, path: end, nodeId: 'ending', line: 6, text: '船来啦！', speaker: '摆渡人' }],
    trace: [{ command: 'choose', path: start, line: 15 }, { command: 'end', path: end, line: 8 }], pendingChoice: null,
    omissions: [{ path: start, line: 1, command: 'bgm' }],
    finalState: { path: end, variables: { trust: 5, player: '夏' }, globals: { unlocked: true }, locals: {}, callerFrames: [], sentenceId: 5 } };
}
function pending() {
  const r = report();
  r.status = r.reason = 'choice-required';
  r.pendingChoice = { path: end, line: 50, nodeId: 'last-choice', sequenceIndex: 2,
    options: [{ index: 1, text: '等', enabled: true }, { index: 2, text: '回', enabled: false }] };
  r.choices.push({ ...r.pendingChoice, selectedIndex: null });
  return r;
}

test('save persists the full normalized input and a compact independent baseline, isolated by library and work', () => {
  const storage = storageFixture();
  const store = open(storage);
  const r = report();
  const item = store.save('  港口线  ', r);
  assert.deepEqual(Object.keys(item).sort(), ['expected', 'id', 'input', 'name']);
  assert.equal(item.name, '港口线');
  assert.deepEqual(item.input, r.input);
  assert.equal(item.expected.choices[0].text, '登船');
  assert.ok(!Object.hasOwn(item.expected, 'trace'));
  assert.match(RouteCases.describe(item.expected), /已省略演出.*结尾\.txt.*1 次选择.*船来啦/);
  r.dialogues[0].text = '编辑后的报告';
  r.input.choices.push(1);
  assert.equal(item.expected.lastDialogue.text, '船来啦！');
  assert.deepEqual(item.input.choices, [2]);
  assert.deepEqual(open(storage).list(), [item]);
  assert.deepEqual(open(storage, other).list(), []);
  assert.deepEqual(open(storage, workspace, '副本').list(), []);
  assert.throws(() => store.save('港口线', report()), /同名/);
  assert.throws(() => store.save('意外覆盖', report(other)), /其他资料库/);
  open(storage, other).save('港口线', report(other));
  open(storage, workspace, '副本').save('港口线', report(workspace, '副本'));
  assert.equal(storage.length, 3);
});

test('different cases have separate records; stale updates and deletion do not erase changes or recreate a removed case', () => {
  const storage = storageFixture();
  const first = open(storage), second = open(storage), foreign = open(storage, other);
  const item = first.save('旧船', report());
  const sibling = second.save('新船', report());
  second.list();
  const changed = report();
  changed.dialogues[0].text = '船已靠岸。';
  const accepted = first.update(item.id, changed);
  assert.equal(accepted.id, item.id);
  assert.equal(accepted.expected.lastDialogue.text, '船已靠岸。');
  assert.throws(() => second.update(item.id, report()), /已变更/);
  assert.throws(() => second.remove(item.id), /已变更/);
  assert.throws(() => foreign.update(item.id, changed), /已变更/);
  assert.throws(() => first.update(item.id, report(other)), /其他资料库/);
  changed.input.initialVariables = { trust: 20, player: '夏' };
  assert.throws(() => first.update(item.id, changed), /运行输入已改变/);
  assert.equal(first.remove(item.id), true);
  const replacement = first.save('旧船', report());
  assert.notEqual(replacement.id, item.id);
  assert.throws(() => second.remove(item.id), /已变更/);
  assert.deepEqual(new Set(second.list().map(entry => entry.id)), new Set([sibling.id, replacement.id]));
});

test('a previously saved case with only disabled options remains readable but fails its next replay', () => {
  const storage = storageFixture(), store = open(storage);
  const oldReport = pending();
  store.save('旧的待选路线', oldReport);
  const [key, raw] = storage.data.entries().next().value, record = JSON.parse(raw);
  for (const option of record.item.expected.pending.options) option.enabled = false;
  storage.setItem(key, JSON.stringify(record));
  for (const option of oldReport.pendingChoice.options) option.enabled = false;

  const reopened = open(storage).list()[0];
  assert.equal(reopened.name, '旧的待选路线');
  assert.equal(RouteCases.canSave(oldReport), false);
  assert.throws(() => store.save('新用例', oldReport), /没有可选项/);
  const blocked = { ...oldReport, status: 'blocked', reason: 'all-choices-disabled', pendingChoice: null };
  assert.deepEqual(RouteCases.compare(reopened.expected, blocked), ['复跑未到达预期终点：执行受阻（当前可见选项全部被禁用）。']);
});

test('equivalent behavior survives a new revision, moved physical lines and reordered variable keys', () => {
  const original = report();
  const expected = open(storageFixture()).save('行为', original).expected;
  const replay = report();
  replay.choices[0].line += 20; replay.choices[0].step += 7;
  replay.dialogues[0].line += 10;
  replay.trace.unshift({ path: start, line: 2, command: 'comment' });
  replay.finalState.sentenceId += 10; replay.finalState.variables = { player: '夏', trust: 5 };
  assert.deepEqual(RouteCases.compare(expected, replay), []);
  replay.choices[0].options[1].text = '留在岸上';
  replay.status = 'completed'; replay.reason = 'scene-exhausted';
  replay.finalState.path = start;
  replay.dialogues[0].speaker = '岸上的人';
  replay.finalState.variables = { trust: '5' };
  replay.finalState.globals = { different: true };
  const differences = RouteCases.compare(expected, replay);
  for (const field of ['执行状态', '停止原因', '终点场景', '第 1 次选择', '最后对白', '剧情变量 player', '剧情变量 trust', '全局变量 unlocked', '全局变量 different']) {
    assert.ok(differences.some(line => line.startsWith(field)), field);
  }
  assert.ok(differences.some(line => line.includes('留在岸上')));
});

test('a detour to another chapter differs at its first changed scene even after rejoining the same dialogue and ending', () => {
  const original = report();
  original.trace.splice(1, 0, { path: 'game/scene/码头.txt' }, { path: 'game/scene/码头.txt' }, { path: start });
  const expected = open(storageFixture()).save('巡航', original).expected;
  assert.deepEqual(expected.visitedScenes, [start, 'game/scene/码头.txt', start, end]);
  const changed = structuredClone(original);
  changed.trace[1].path = changed.trace[2].path = 'game/scene/堤坝.txt';
  const differences = RouteCases.compare(expected, changed);
  assert.equal(differences.length, 1);
  assert.match(differences[0], /第 2 站.*码头\.txt.*堤坝\.txt/);
});

test('a choice checkpoint records visible option order, text, enabled state and location separately from earlier selections', () => {
  const baseline = pending();
  const expected = open(storageFixture()).save('下一次决定', baseline).expected;
  assert.equal(expected.choices.length, 1);
  assert.equal(expected.pending.options.length, 2);
  const changed = pending();
  changed.pendingChoice.line++;
  assert.deepEqual(RouteCases.compare(expected, changed), []);
  changed.pendingChoice.options[1].enabled = true;
  changed.pendingChoice.options.push({ index: 3, text: '追', enabled: true });
  changed.pendingChoice.nodeId = 'other-choice';
  const diffs = RouteCases.compare(expected, changed);
  assert.ok(diffs.some(line => line.startsWith('待选位置')));
  assert.ok(diffs.some(line => line.includes('（禁用）') && line.includes('（可选）')));
  assert.ok(diffs.some(line => line.includes('待选项 3')));
  assert.ok(RouteCases.compare(expected, report()).some(line => line.startsWith('执行状态')));
});

test('malformed reports, invalid inputs and unsuccessful executions cannot establish a passing baseline', () => {
  const store = open(storageFixture());
  const expected = store.save('正常', report()).expected;
  for (const patch of [
    { executed: false }, { status: 'blocked', reason: 'missing-scene' }, { status: 'limit-reached', reason: 'step-limit' },
    { reason: 'runtime-error' }, { status: 'choice-required', reason: 'choice-required' }, { input: {} },
    { finalState: {} }, { choices: [{ path: start, selectedIndex: 2, options: [] }] },
  ]) {
    const invalid = { ...report(), ...patch };
    assert.equal(RouteCases.canSave(invalid), false);
    assert.throws(() => store.save('错误', invalid));
    assert.ok(RouteCases.compare(expected, invalid).length);
  }
  assert.deepEqual(store.list().map(item => item.name), ['正常']);
  assert.match(RouteCases.compare(expected, report(other))[0], /不同的资料库/);
  assert.equal(RouteCases.canSave(report()), true);
  assert.equal(RouteCases.canSave(pending()), true);
});

test('storage failures, unknown records and size limits are reported while existing cases stay intact', () => {
  const storage = storageFixture(), store = open(storage);
  const item = store.save('第一个', report());
  const key = storage.key(0), previous = storage.getItem(key);
  storage.setItem(key, '{"version":100}');
  assert.throws(() => store.list(), /读取本机路线用例失败/);
  assert.equal(storage.getItem(key), '{"version":100}');
  storage.setItem(key, previous);
  const large = report();
  large.dialogues[0].text = '长'.repeat(262145);
  assert.throws(() => store.update(item.id, large), /超过/);
  assert.equal(storage.getItem(key), previous);
  storage.setItem = () => { throw new Error('QuotaExceededError'); };
  assert.throws(() => store.save('新用例', report()), /保存本机路线用例失败/);
  storage.removeItem = () => { throw new Error('disabled'); };
  assert.throws(() => store.remove(item.id), /删除本机路线用例失败/);
  assert.deepEqual(store.list(), [item]);
});

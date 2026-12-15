import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { diagnoseScene } from '../author-tools/author-tools.mjs';
import { runSnapshots } from './run-route.mjs';
import { normalizeRunInput } from './contract.mjs';
import RouteCases from '../../desktop/route-cases.js';

async function snapshots(files) {
  return Promise.all(Object.entries(files).map(async ([relative, text]) => ({ path: 'game/scene/' + relative, text,
    revision: createHash('sha256').update(text).digest('hex'), ...(await diagnoseScene(text)) })));
}
async function run(files, options = {}) {
  return runSnapshots({ input: normalizeRunInput({ gameName: 'route-test', ...options }), scenes: await snapshots(files) });
}

test('production say interpolation, speaker inheritance and explicit initial variable scopes are returned without storage', async () => {
  const result = await run({ 'start.txt': 'say:初始{trust}/{shared} -speaker=林;\nsetVar:trust=trust+2;\nsay:随后{trust};\nend;' },
    { initialVariables: { trust: 3 }, initialGlobals: { shared: '月台' } });
  assert.equal(result.status, 'completed'); assert.equal(result.reason, 'end');
  assert.deepEqual(result.dialogues.map(item => [item.text, item.speaker]), [['初始3/月台', '林'], ['随后5', '林']]);
  assert.equal(result.finalState.variables.trust, 5); assert.equal(result.finalState.globals.shared, '月台');
  assert.equal(result.dialogues[1].line, 3); assert.equal(result.summary.steps, 4);
});

test('BOM, comments, empty lines and native source identities never become invented dialogue', async () => {
  const result = await run({ 'start.txt': '\uFEFF; comment kept\r\n\r\nsay:唯一对白; @makenovel-node actual.line\r\n; another comment\r\nend;\r\n' });
  assert.equal(result.status, 'completed'); assert.equal(result.dialogues.length, 1);
  assert.equal(result.dialogues[0].text, '唯一对白'); assert.equal(result.dialogues[0].nodeId, 'actual.line'); assert.equal(result.dialogues[0].line, 3);
});

test('real conditional choose rendering hides, disables and requests a visible one-based choice, with fresh rerun continuation', async () => {
  const files = { 'start.txt': 'choose:(trust>=5)->记忆:memory|[trust>=5]->同行:together|告别:merge;\nlabel:memory;\nsay:记忆;\njumpLabel:merge;\nlabel:together;\nsay:同行;\nlabel:merge;\nsay:汇合;\nend;' };
  const waiting = await run(files, { initialVariables: { trust: 1 } });
  assert.equal(waiting.status, 'choice-required');
  assert.deepEqual(waiting.pendingChoice.options, [{ index: 1, text: '同行', enabled: false }, { index: 2, text: '告别', enabled: true }]);
  const disabled = await run(files, { initialVariables: { trust: 1 }, choices: [1] });
  assert.equal(disabled.status, 'blocked'); assert.equal(disabled.reason, 'invalid-choice'); assert.equal(disabled.dialogues.length, 0);
  assert.equal(disabled.stop.line, 1);
  const fallback = await run(files, { initialVariables: { trust: 1 }, choices: [2] });
  assert.equal(fallback.status, 'completed'); assert.deepEqual(fallback.dialogues.map(item => item.text), ['汇合']);
  assert.equal(fallback.summary.choicesUsed, 1); assert.equal(fallback.input.choices[0], 2);
});

test('a saved route detects a changed local at the same choice before the dialogue uses it', async () => {
  const workspaceId = 'a'.repeat(64), gameName = 'route-test';
  const files = price => ({ 'start.txt': 'setVar:ticket=' + price + ' -local;\nchoose:继续:finish;\nlabel:finish;\nsay:票价{ticket};\nend;' });
  const before = { ...await run(files(1)), workspaceId, gameName };
  const after = { ...await run(files(99)), workspaceId, gameName };
  assert.equal(before.status, 'choice-required');
  assert.deepEqual(after.pendingChoice, before.pendingChoice);
  const library = RouteCases.create({ length: 0, setItem() {} }, workspaceId, gameName);
  const baseline = library.save('车票', before).expected;
  assert.deepEqual(RouteCases.compare(baseline, before), []);
  assert.deepEqual(RouteCases.compare(baseline, after), ['局部变量 ticket：预期「1」，实际「99」。']);
  assert.equal((await run(files(99), { choices: [1] })).dialogues.at(-1).text, '票价99');
});

test('a route blocks at a branch with no visible or enabled choice', async () => {
  for (const [condition, reason, options] of [
    ['(trust>=5)', 'no-visible-choice', []],
    ['[trust>=5]', 'all-choices-disabled', [{ index: 1, text: '同行', enabled: false }, { index: 2, text: '留下', enabled: false }]],
  ]) {
    const result = await run({ 'start.txt': 'choose:' + condition + '->同行:join|' + condition
      + '->留下:join;\nlabel:join;\nsay:汇合;\nend;' }, { initialVariables: { trust: 1 } });
    assert.equal(result.status, 'blocked');
    assert.equal(result.reason, reason);
    assert.equal(result.pendingChoice, null);
    assert.equal(result.stop.path, 'game/scene/start.txt');
    assert.equal(result.stop.line, 1);
    assert.deepEqual(result.stop.options, options);
    assert.deepEqual(result.choices[0].options, options);
    assert.equal(result.choices[0].selectedIndex, null);
    assert.equal(result.summary.choicesUsed, 0);
    assert.equal(result.dialogues.length, 0);
    assert.equal(RouteCases.canSave({ ...result, workspaceId: 'a'.repeat(64), gameName: result.input.gameName }), false);
  }
});

test('a choice in a nested scene retains the caller locals and return binding in a saved route', async () => {
  const workspaceId = 'a'.repeat(64), gameName = 'route-test';
  const files = (price, target = 'answer') => ({
    'start.txt': `setVar:ticket=${price} -local;\ncallScene:counter.txt -writeReturnTo=${target};\nsay:票价{ticket};\nend;`,
    'counter.txt': 'callScene:confirm.txt;\nreturn:ticket;',
    'confirm.txt': 'choose:结账:pay;\nlabel:pay;\nreturn;',
  });
  const atChoice = async (price, target) => ({ ...await run(files(price, target)), workspaceId, gameName });
  const before = await atChoice(1), changed = await atChoice(99, 'receipt');
  assert.equal(before.status, 'choice-required');
  assert.deepEqual(before.finalState.locals, {});
  assert.deepEqual(before.finalState.callerFrames.map(frame => frame.path), ['game/scene/start.txt', 'game/scene/counter.txt']);
  const store = RouteCases.create({ length: 0, setItem() {} }, workspaceId, gameName);
  const expected = store.save('售票', before).expected;
  assert.deepEqual(RouteCases.compare(expected, before), []);
  const diffs = RouteCases.compare(expected, changed);
  assert.ok(diffs.some(line => /start\.txt.*局部变量 ticket.*1.*99/.test(line)));
  assert.ok(diffs.some(line => /start\.txt.*返回变量.*answer.*receipt/.test(line)));
  assert.equal((await run(files(99), { choices: [1] })).dialogues.at(-1).text, '票价99');
});

test('production two-level call parameters, locals and return values resume the correct parent merge', async () => {
  const result = await run({
    'start.txt': 'setVar:trust=6;\ncallScene:章节/child.txt -seed={trust} -writeReturnTo=answer;\nsay:汇合{answer}/{trust};\nend;',
    '章节/child.txt': 'setVar:token=seed+10 -local;\ncallScene:echo.txt -seed={token} -writeReturnTo=echoResult;\nsay:子{token}/{echoResult};\nreturn:token;',
    'echo.txt': 'setVar:echo=seed+100 -local;\nsay:内{echo};\nreturn:echo;',
  });
  assert.equal(result.status, 'completed');
  assert.deepEqual(result.dialogues.map(item => item.text), ['内116', '子16/116', '汇合16/6']);
  assert.equal(result.summary.maxDepth, 2); assert.equal(result.finalState.stackDepth, 0); assert.deepEqual(result.finalState.locals, {});
  assert.equal(result.finalState.variables.answer, 16);
});

test('production choose-to-scene switches exact Chinese paths and does not fall through the old scene', async () => {
  const result = await run({ 'start.txt': 'choose:寄出:结局/明天.txt|留灯:结局/灯.txt;\nsay:不应执行;\nend;',
    '结局/明天.txt': 'say:寄出的明天;\nend;', '结局/灯.txt': 'say:留下的灯;\nend;' }, { choices: [2] });
  assert.equal(result.status, 'completed'); assert.deepEqual(result.dialogues.map(item => item.text), ['留下的灯']);
  assert.equal(result.finalState.path, 'game/scene/结局/灯.txt');
});

test('native relative scene URLs normalize within checked snapshots while external and escaping targets remain blocked', async () => {
  const files = { 'start.txt': 'callScene:./child.txt;\nchangeScene:章节/../结局/终.txt;\nsay:不应执行;', 'child.txt': 'say:子场景;\nreturn;', '结局/终.txt': 'say:结束;\nend;' };
  const result = await run(files);
  assert.equal(result.status, 'completed'); assert.deepEqual(result.dialogues.map(item => item.path), ['game/scene/child.txt', 'game/scene/结局/终.txt']);
  assert.equal(result.finalState.path, 'game/scene/结局/终.txt');
  for (const target of ['../outside.txt', 'https://example.invalid/story.txt']) {
    const blocked = await run({ 'start.txt': `callScene:${target};\nend;` });
    assert.equal(blocked.status, 'blocked'); assert.equal(blocked.reason, 'missing-scene');
  }
});

test('presentation defaults to stopping and explicit omission cannot be reported as complete execution', async () => {
  const files = { 'start.txt': 'changeBg:day.svg;\nsay:没有验证画面;\nend;' };
  const stopped = await run(files); assert.equal(stopped.status, 'blocked'); assert.equal(stopped.reason, 'unsupported-presentation');
  assert.equal(stopped.dialogues.length, 0);
  const skipped = await run(files, { presentation: 'record-and-skip' });
  assert.equal(skipped.status, 'completed-with-omissions'); assert.equal(skipped.omissions.length, 1);
  assert.equal(skipped.omissions[0].command, 'changeBg'); assert.equal(skipped.dialogues[0].text, '没有验证画面');
  const conditional = await run({ 'start.txt': 'changeBg:day.svg -when=trust>5;\nsay:路径;\nend;' }, { initialVariables: { trust: 1 } });
  assert.equal(conditional.status, 'completed'); assert.equal(conditional.omissions.length, 0);
});

test('unknown and non-presentation commands remain blocked even when presentation omission is enabled', async () => {
  const result = await run({ 'start.txt': 'getUserInput:name;\nsay:不能猜输入;\nend;' }, { presentation: 'record-and-skip' });
  assert.equal(result.status, 'blocked'); assert.ok(['unknown-statement', 'unsupported-command'].includes(result.reason));
  assert.equal(result.dialogues.length, 0);
});

test('direct and interpolated expressions cannot read fabricated stage or player-profile state', async () => {
  for (const [text, initialVariables] of [
    ['setVar:copy=$userData.optionData.voiceInterruption;\nend;', {}],
    ['setVar:copy={ref};\nend;', { ref: '$userData.optionData.voiceInterruption' }],
    ['say:profile-branch -when={condition};\nend;', { condition: '$userData.optionData.voiceInterruption==0' }],
    ['say:{ref};\nend;', { ref: 'literal $stage text' }],
  ]) {
    const result = await run({ 'start.txt': text }, { initialVariables });
    if (initialVariables.ref === 'literal $stage text') { assert.equal(result.status, 'completed'); assert.equal(result.dialogues[0].text, initialVariables.ref); }
    else { assert.equal(result.status, 'blocked'); assert.equal(result.reason, 'unsupported-state-access'); assert.equal(result.dialogues.length, 0); }
  }
});

test('jump loops terminate at the declared step limit without hanging the worker', async () => {
  const result = await run({ 'start.txt': 'label:again;\njumpLabel:again;' }, { maxSteps: 17 });
  assert.equal(result.status, 'limit-reached'); assert.equal(result.reason, 'step-limit'); assert.equal(result.summary.steps, 17);
  assert.equal(result.trace.at(-1).line, 1);
});

test('missing call scene and missing chosen label are explicit blocks, never successful fallthrough', async () => {
  const missingScene = await run({ 'start.txt': 'callScene:absent.txt;\nsay:假成功;\nend;' });
  assert.equal(missingScene.status, 'blocked'); assert.equal(missingScene.reason, 'missing-scene'); assert.equal(missingScene.dialogues.length, 0);
  const missingLabel = await run({ 'start.txt': 'choose:不存在:absent;\nsay:假成功;\nend;' }, { choices: [1] });
  assert.equal(missingLabel.status, 'blocked'); assert.equal(missingLabel.reason, 'missing-label'); assert.equal(missingLabel.dialogues.length, 0);
});

test('seeded production random expressions are repeatable and separate workers do not share variables', async () => {
  const files = { 'start.txt': 'setVar:draw=random(1,100000);\nsetVar:trust=trust+1;\nsay:{trust}/{draw};\nend;' };
  const [first, second, other] = await Promise.all([run(files, { seed: 42, initialVariables: { trust: 1 } }), run(files, { seed: 42, initialVariables: { trust: 1 } }), run(files, { seed: 42, initialVariables: { trust: 8 } })]);
  assert.equal(first.status, 'completed'); assert.deepEqual(first.finalState, second.finalState);
  assert.equal(first.finalState.variables.trust, 2); assert.equal(other.finalState.variables.trust, 9);
});

test('invalid initial state, sparse choices and unbounded limits are refused before worker execution', () => {
  for (const bad of [{ maxSteps: 0 }, { maxSteps: 1001 }, { choices: [0] }, { choices: Array(2) }, { seed: -1 },
    { initialVariables: { nested: {} } }, { initialVariables: JSON.parse('{"__proto__":1}') }, { arbitrary: true }])
    assert.throws(() => normalizeRunInput({ gameName: 'test', ...bad }), { code: 'INVALID_RUN_INPUT' });
});

test('an aborted run has a structured cancellation result and cannot retain a continuation worker', async () => {
  const controller = new AbortController();
  const pending = runSnapshots({ input: normalizeRunInput({ gameName: 'test' }), scenes: await snapshots({ 'start.txt': 'say:hello;\nend;' }) }, { signal: controller.signal });
  const reason = Object.assign(new Error('cancelled by test caller'), { code: 'RUN_CANCELLED' }); controller.abort(reason);
  await assert.rejects(pending, { code: 'RUN_CANCELLED' });
});

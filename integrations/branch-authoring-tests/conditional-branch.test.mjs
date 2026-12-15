import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const load = name => import(pathToFileURL(path.join(process.env.BRANCH_AUTHORING_BUNDLE, `${name}.mjs`)));
const { createBranchSession, commitBranchSession, validateBranchInput, validateBranchScenePath, validateBranchSceneReferences } = await load('branch');
const { nativeRanges } = await load('native');
const { inspectSceneIdentity } = await load('identity');
const { SceneDocument } = await load('document');
const input = () => ({ options: [
  { text: '去月台', dialogues: [{ speaker: '林', dialogue: '我想去月台看看。' }] },
  { text: '留在站厅', dialogues: [{ speaker: '', dialogue: '站厅的钟还在走。' }] },
], mergeDialogues: [{ speaker: '羽', dialogue: '我们终于又见面了。' }] });
const condition = (overrides = {}) => ({ variable: 'trust', operator: '>=', value: 5, mode: 'hide', ...overrides });
function commit(data, source = '') {
  let id = 0;
  return commitBranchSession(source, 0, createBranchSession(source, 0), data, () => `conditional_node_${++id}`, () => 'conditional_route');
}

test('legacy branch emits the same unconditional native choice and merge statements', () => {
  const result = commit(input());
  assert.equal(result.statements[0], 'choose:去月台:conditional_route_1|留在站厅:conditional_route_2;');
  assert.equal(result.statements.filter(line => line === 'jumpLabel:conditional_route_merge;').length, 2);
  assert.equal(result.statements.at(-1), 'end;');
  assert.deepEqual(validateBranchInput(input()).options.map(option => option.destination), [{ mode: 'merge' }, { mode: 'merge' }]);
});

test('hide and disable conditions survive the native parser as condition-prefixed option text', () => {
  for (const mode of ['hide', 'disable']) {
    const data = input(); data.options[0].condition = condition({ mode });
    const result = commit(data);
    const choose = nativeRanges(result.source).find(line => line.commandRaw === 'choose');
    assert.equal(choose.content, `${mode === 'hide' ? '(trust>=5)' : '[trust>=5]'}->去月台:conditional_route_1|留在站厅:conditional_route_2`);
    assert.deepEqual(choose.args, []);
    assert.deepEqual(nativeRanges(result.source).filter(line => line.commandRaw === 'say').map(line => line.content), [
      '我想去月台看看。', '站厅的钟还在走。', '我们终于又见面了。',
    ]);
  }
});

test('all six numeric comparisons and negative decimal literals generate only the declared comparison', () => {
  for (const operator of ['==', '!=', '>', '>=', '<', '<=']) {
    const data = input(); data.options[0].condition = condition({ operator, value: -2.5 });
    assert.ok(commit(data).statements[0].startsWith(`choose:(trust${operator}-2.5)->去月台:`));
  }
});

test('exponent-form JS numbers become plain numeric literals for native whenChecker', () => {
  for (const [value, literal] of [[1e21, '1000000000000000000000'], [1e-7, '0.0000001'], [-1.25e-8, '-0.0000000125'], [-0, '0']]) {
    const data = input(); data.options[0].condition = condition({ value });
    assert.ok(commit(data).statements[0].startsWith(`choose:(trust>=${literal})->`));
  }
});

test('finite numeric extremes preserve their values through the native parser without exponent tokens', () => {
  for (const value of [Number.MIN_VALUE, -Number.MIN_VALUE, Number.MAX_VALUE, -Number.MAX_VALUE, Number.EPSILON, Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER]) {
    const data = input(); data.options[0].condition = condition({ value });
    const result = commit(data);
    const choose = nativeRanges(result.source).find(line => line.commandRaw === 'choose');
    const literal = choose.content.match(/^\(trust>=(-?[0-9.]+)\)->/u)?.[1];
    assert.ok(literal, `native choice did not preserve a plain numeric token for ${value}`);
    assert.equal(Number(literal), value);
    assert.deepEqual(choose.args, []);
  }
});

test('invalid and injected condition fields are rejected before source generation', () => {
  for (const variable of ['', ' trust', 'trust ', '1trust', '信任', '_1', '_', 'true', 'false', 'null', 'undefined', '__proto__', 'constructor', 'prototype', '$stage', 'trust.foo', 'trust>=0)|另一路', 'trust -next', 'a'.repeat(65)]) {
    const data = input(); data.options[0].condition = condition({ variable });
    assert.throws(() => commit(data), /条件变量/);
  }
  for (const invalid of [null, {}, condition({ operator: '===' }), condition({ operator: '>=0)||true' }), condition({ mode: 'visible' }), condition({ value: '5' }), condition({ value: NaN }), condition({ value: Infinity }), condition({ value: -Infinity })]) {
    const data = input(); data.options[0].condition = invalid;
    assert.throws(() => commit(data), /条件|比较/);
  }
});

test('fallback is required even if all configured conditions currently appear true', () => {
  const data = input();
  data.options[0].condition = condition();
  data.options[1].condition = condition({ operator: '<', mode: 'disable' });
  assert.throws(() => commit(data), /至少保留一个.*无条件/);
  delete data.options[1].condition;
  assert.doesNotThrow(() => commit(data));
});

test('changeScene route includes a merge fallback that only the unchanged caller can reach', () => {
  const data = input(); data.options[0].destination = { mode: 'changeScene', scene: '第二章/月台 结局.txt' };
  const statements = commit(data).statements;
  const begin = statements.indexOf('label:conditional_route_1;');
  const end = statements.indexOf('label:conditional_route_2;');
  assert.deepEqual(statements.slice(begin, end), [
    'label:conditional_route_1;', 'say:我想去月台看看。 -speaker=林;', 'changeScene:第二章/月台 结局.txt;', 'jumpLabel:conditional_route_merge;',
  ]);
  assert.ok(statements.slice(end).includes('jumpLabel:conditional_route_merge;'));
});

test('callScene route returns to an explicit merge jump after its local dialogue', () => {
  const data = input(); data.options[0].destination = { mode: 'callScene', scene: 'memories/雨夜.txt' };
  data.options[0].condition = condition({ mode: 'disable' });
  const result = commit(data);
  const start = result.statements.indexOf('label:conditional_route_1;');
  const end = result.statements.indexOf('label:conditional_route_2;');
  assert.deepEqual(result.statements.slice(start, end), [
    'label:conditional_route_1;', 'say:我想去月台看看。 -speaker=林;', 'callScene:memories/雨夜.txt;', 'jumpLabel:conditional_route_merge;',
  ]);
  const call = nativeRanges(result.source).find(line => line.commandRaw === 'callScene');
  assert.equal(call.content, 'memories/雨夜.txt');
  assert.deepEqual(call.args, []);
});

test('both outgoing routes can change scene and retain unreachable existing source unchanged', () => {
  const data = input();
  data.options[0].destination = { mode: 'changeScene', scene: 'moon.txt' };
  data.options[1].destination = { mode: 'changeScene', scene: 'rain.txt' };
  const source = '\uFEFF; 原注释\r\nend; 原结束说明\r\n';
  const result = commit(data, source);
  assert.equal(result.statements.filter(line => line.startsWith('changeScene:')).length, 2);
  assert.equal(result.statements.filter(line => line === 'jumpLabel:conditional_route_merge;').length, 2);
  assert.ok(result.source.startsWith('\uFEFF; 原注释\r\n'));
  assert.ok(result.source.endsWith('end; 原结束说明\r\n'));
  assert.doesNotMatch(result.source.replace(/\r\n/g, ''), /\n/);
});

test('scene paths reject traversal links interpolation unsafe native syntax and unsupported suffixes', () => {
  for (const scene of ['', '../other.txt', './other.txt', '/other.txt', 'a//b.txt', 'a/../b.txt', 'a\\b.txt', 'C:/b.txt', 'https://host/b.txt', 'x%2e%2e.txt', 'a.txt#x', 'a.txt?q=1', '{next}.txt', 'a|b.txt', 'a;b.txt', 'a -next.txt', 'a->b.txt', 'a\nb.txt', 'a\u0000b.txt', 'a.TXT', 'a.json', ' dir/a.txt', 'dir /a.txt', 'a.txt ', 'con.txt', 'dir/NUL.txt', 'dir./a.txt']) {
    assert.throws(() => validateBranchScenePath(scene), /场景|路径/, scene);
  }
  for (const scene of ['other.txt', '第二章/窗边 结局.txt', 'story-2/ending_1.txt']) {
    assert.equal(validateBranchScenePath(scene), scene);
  }
});

test('destination mode or missing file cannot silently fall back to a local merge', () => {
  for (const destination of [null, {}, { mode: 'jump' }, { mode: 'callScene' }, { mode: 'changeScene', scene: 'bad;end.txt' }]) {
    const data = input(); data.options[0].destination = destination;
    assert.throws(() => commit(data), /去向|场景|路径/);
  }
});

test('fresh scene catalog validates exact nested targets and rejects removed or differently cased files', () => {
  const data = input(); data.options[0].destination = { mode: 'callScene', scene: 'chapter/Ending.txt' };
  assert.doesNotThrow(() => validateBranchSceneReferences(data, ['start.txt', 'chapter/Ending.txt']));
  for (const files of [[], ['chapter/ending.txt'], ['Ending.txt']]) {
    assert.throws(() => validateBranchSceneReferences(data, files), /目标场景不存在或已移动/);
  }
  assert.throws(() => validateBranchSceneReferences(data, null), /场景列表/);
  assert.doesNotThrow(() => validateBranchSceneReferences(input(), []));
});

test('normalization copies conditions and destinations without mutating the caller or sharing nested values', () => {
  const data = input(); data.options[0].condition = condition();
  data.options[0].destination = { mode: 'callScene', scene: 'echo.txt' };
  const before = JSON.stringify(data);
  const normalized = validateBranchInput(data);
  normalized.options[0].condition.value = 99;
  normalized.options[0].destination.scene = 'changed.txt';
  assert.equal(JSON.stringify(data), before);
  assert.ok(commit(data).statements[0].includes('(trust>=5)'));
});

test('conditional cross-scene insertion preserves old identities, rejects stale snapshots and undoes in one step', async () => {
  const original = '\uFEFF; 保留原注释\r\nsay:原对白 -clear; @makenovel-node original\r\nend; @makenovel-node old-end\r\n';
  for (const mode of ['callScene', 'changeScene']) {
    let saves = 0;
    const document = new SceneDocument({ read: async () => ({ text: original, revision: 'a'.repeat(64) }), save: async text => { saves++; return { text, revision: 'b'.repeat(64) }; } }, { read: () => null, write: () => {}, clear: () => {} });
    await document.load();
    const data = input(); data.options[0].condition = condition();
    data.options[0].destination = { mode, scene: 'echo.txt' };
    const state = document.getSnapshot();
    const session = createBranchSession(state.text, state.historyVersion);
    let id = 0;
    const result = commitBranchSession(state.text, state.historyVersion, session, data, () => `extra_${++id}`, () => 'outgoing');
    document.edit(result.source, { resyncControls: true });
    const identities = inspectSceneIdentity(result.source, nativeRanges(result.source));
    assert.equal(identities.diagnostics.length, 0);
    assert.equal(result.nodeIds.length, result.statements.length);
    assert.equal(new Set(result.nodeIds).size, result.nodeIds.length);
    assert.equal(result.statements.filter(line => line === 'jumpLabel:outgoing_merge;').length, 2);
    assert.deepEqual(identities.nodes.filter(node => ['original', 'old-end'].includes(node.nodeId)).map(node => node.nodeId), ['original', 'old-end']);
    assert.equal(saves, 0);
    assert.throws(() => commitBranchSession(document.getSnapshot().text, document.getSnapshot().historyVersion, session, data), /改变/);
    assert.equal(document.undo(), true); assert.equal(document.getSnapshot().text, original);
    assert.equal(document.redo(), true); assert.equal(document.getSnapshot().text, result.source);
    await document.save(); assert.equal(saves, 1);
  }
});

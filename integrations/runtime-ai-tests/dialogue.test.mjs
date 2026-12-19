import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const { build } = createRequire(new URL('../../vendor/WebGAL/package.json', import.meta.url))('esbuild');
const path = new URL('../../vendor/WebGAL/packages/webgal/src/Core/gameScripts/choose/dialogue.ts', import.meta.url);
const bundle = await build({ entryPoints: [fileURLToPath(path)], format: 'esm', platform: 'node', bundle: true, write: false });
const { resolveDialogue, acceptTopic, validDialogueProgress } = await import(
  `data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString('base64')}`
);

const choices = [
  { text: '话题一', jump: 'left' }, { text: '话题二', jump: 'right' }, { text: '告别', jump: 'exit' },
];
const config = {
  routes: [
    { id: 'first', target: 'left', intent: '了解计划' },
    { id: 'second', target: 'right', intent: '查看记录' },
  ],
};
const scene = './game/scene/start.txt';
const turn = (round, progress, options = choices, source = scene) =>
  resolveDialogue(`v1:visit:${round}:3:exit`, config, options, source, progress);

test('dialogue commits only stable topic IDs, preserves order and starts over on round one', () => {
  const first = turn(1);
  assert.equal(first.exitIndex, 2);
  assert.equal(first.dynamic, false);
  assert.deepEqual(first.history, []);
  assert.equal(acceptTopic(first, 2, false), undefined);
  const fixed = acceptTopic(first, 1, false);
  assert.deepEqual(fixed, { id: 'visit', scene, limit: 3, exit: 'exit', mode: 'fixed', topics: ['second'] });
  const second = turn(2, structuredClone(fixed), [choices[2], choices[0], choices[1]]);
  assert.deepEqual(second.history, [{ id: 'second', intent: '查看记录' }]);
  assert.equal(second.exitIndex, 0);
  const dynamic = acceptTopic(second, 1, true);
  assert.deepEqual(dynamic, { ...fixed, mode: 'dynamic', topics: ['second','first'] });
  assert.deepEqual(fixed.topics, ['second']);
  assert.equal(validDialogueProgress(dynamic), true);
  const third = turn(3, dynamic);
  assert.equal(third.dynamic, true);
  assert.deepEqual(third.history.map(item => item.id), ['second','first']);
  assert.deepEqual(acceptTopic(third, 1, true).topics, ['second','first','second']);
  assert.equal(acceptTopic(third, 2, false), undefined);
  assert.deepEqual(turn(1, dynamic).history, []);
  assert.equal(turn(1, dynamic).dynamic, false);
});

test('dialogue input never enables a malformed, ambiguous or gated exit', () => {
  const parse = (raw, options = choices, author = config) => resolveDialogue(raw, author, options, scene);
  const raw = 'v1:visit:1:3:exit';
  for (const value of [null, 1, '', 'v2:visit:1:3:exit', 'v1:visit:4:3:exit', 'v1:visit:1:8:exit',
    'v1:visit:0:2:exit', 'v1:visit:1:2:left', 'v1:visit:1:2:no', raw + ':extra', raw + '\n']) {
    assert.equal(parse(value), null);
  }
  for (const extra of [{text:''},{enableCondition:'false'},{showCondition:'a>0'},{jump:'left'}, {text:'话题一'}]) {
    assert.equal(parse(raw, [choices[0], choices[1], { ...choices[2], ...extra }]), null);
  }
  assert.equal(parse(raw, choices, null), null);
  assert.equal(parse(raw, [...choices, choices[1]]), null);
  assert.equal(parse(raw, choices.slice(0,2)), null);
  assert.equal(parse(raw, choices, { routes: [...config.routes, { id:'x', target:'exit', intent:'退出' }] }), null);
});

test('old or unrelated progress cannot enter an online turn or be sent as context', () => {
  const live = acceptTopic(turn(1), 1, true);
  assert.equal(turn(2), null);
  assert.equal(turn(3, live), null);
  assert.equal(turn(2, live, choices, './game/scene/other.txt'), null);
  for (const extra of [{ id:'different' }, { limit:4 }, { topics:['private'] }]) assert.equal(turn(2, { ...live, ...extra }), null);
  for (const value of [null, {}, [], { ...live, raw:'player text' }, { ...live, mode:'online' },
    { ...live, id:'a:1:2' }, { ...live, scene:'' }, { ...live, limit:2.5 }, { ...live, topics:new Array(1) },
    { ...live, topics:['bad id'] }, { ...live, topics:[] }, { ...live, topics:Array(4).fill('first') }]) {
    assert.equal(validDialogueProgress(value), false);
    assert.equal(turn(2, value), null);
  }
});

'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { previewKey, createRoutePlan, allowedRequest } = require('./route-preview.cjs');

function fixture() {
  const path = 'game/scene/start.txt';
  const gameName = '项目';
  const state = { variables: { x: 6 }, globals: { y: 2 }, locals: { seed: 3 } };
  const trace = ['choose', 'label', 'say', 'choose'].map((command, i) => ({ step: i + 1, path, line: i + 1, command, content: String(i), ran: true }));
  const report = { gameName, workspaceId: '4'.repeat(64), sources: [{ path, revision: '7'.repeat(64) }],
    input: { gameName, entryPath: path, initialVariables: { x: 5 }, initialGlobals: { y: 2 }, choices: [2] },
    trace, choices: [{ ...trace[0], selectedIndex: 2, options: [
      { index: 1, text: 'A', enabled: false }, { index: 2, text: 'A', enabled: true },
    ] }, { ...trace[3], selectedIndex: null, options: [] }],
    dialogues: [{ step: 3, path, line: 3, text: '3', speaker: '' }],
    checkpointTrace: { events: [{ kind: 'dialogue', step: 3, path, line: 3, state: 0, depth: 1, visit: 2 }],
      states: [state], picks: [{ step: 1, rawIndex: 3, target: 'selected' }],
      draws: [{ step: 2, args: '[]', value: 0.5 }, { step: 4, args: '[1,9]', value: 3 }] } };
  return { report, request: { gameName, step: 3, previewKey: previewKey(report) } };
}

test('the main process derives only the prefix to the requested occurrence, never a renderer supplied script', () => {
  const { report, request } = fixture();
  const plan = createRoutePlan(report, { ...request, steps: [{ command: 'untrusted' }] });
  assert.equal(plan.steps.length, 3);
  assert.deepEqual(plan.steps[0].choice, { rawIndex: 3, target: 'selected', selectedIndex: 2, options: report.choices[0].options });
  assert.equal(plan.target.visit, 2);
  assert.deepEqual(plan.target.locals, { seed: 3 });
  assert.deepEqual(plan.draws, [report.checkpointTrace.draws[0]]);
  assert.deepEqual(plan.initialVariables, { x: 5 });
  assert.deepEqual(plan.initialGlobals, { y: 2 });
  assert.equal(plan.workspaceId, undefined);
  assert.equal(plan.input, undefined);
});
test('changed files, workspace, control flow, initial state or destination cannot silently reuse a route', () => {
  for (const mutate of [
    r => r.sources.push({ path: 'game/scene/new.txt', revision: 'b'.repeat(64) }),
    r => { r.workspaceId = 'f'.repeat(64); },
    r => { r.input.initialGlobals.y = 5; },
    r => { r.trace[2].ran = false; },
    r => { r.checkpointTrace.picks[0].target = 'other'; },
    r => { r.choices[0].selectedIndex = 1; },
    r => { r.dialogues[0].text = 'x'; },
  ]) {
    const { report, request } = fixture();
    mutate(report);
    assert.throws(() => createRoutePlan(report, request), { code: 'ROUTE_STALE' });
  }
});
test('rehearsal rejects a non-dialogue, missing state or unconfirmed original option', () => {
  const { report, request } = fixture();
  for (const step of [0, -1, 1, 2, 4, '3', null, 1001]) {
    assert.throws(() => createRoutePlan(report, { ...request, step }), { code: 'ROUTE_UNAVAILABLE' });
  }
  report.checkpointTrace.picks = [];
  assert.throws(() => createRoutePlan(report, { ...request, previewKey: previewKey(report) }), /选项目标/);
  report.checkpointTrace.events[0].state = null;
  assert.throws(() => createRoutePlan(report, { ...request, previewKey: previewKey(report) }), /状态数据/);
});
test('route windows only need read access to the selected local game and in-memory assets', () => {
  const base = new URL('http://127.0.0.1:4981/games/测试/');
  const allow = (url, method = 'GET') => allowedRequest({ url: new URL(url, base).href, method }, base);
  assert.equal(allow('game/scene/子场景.txt'), true);
  assert.equal(allow('assets/module.js', 'HEAD'), true);
  assert.equal(allow('blob:http://127.0.0.1:4981/id'), true);
  assert.equal(allow('data:image/png;base64,QQ=='), true);
  for (const url of ['../other/file', '../测试二/file', '/api/write', '//example.invalid/a', 'ws://127.0.0.1:4981/', 'file:///x', 'blob:https://example.invalid/id']) {
    assert.equal(allow(url), false, url);
  }
  assert.equal(allow('game/config.txt', 'POST'), false);
});

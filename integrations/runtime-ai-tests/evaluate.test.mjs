import test from 'node:test';
import assert from 'node:assert/strict';
import { startMockProvider, MOCK_MODEL, MOCK_KEY } from '../runtime-ai-demo/mock-provider.mjs';
import { evaluate, score } from './evaluate.mjs';
import { cases } from './ferry-cases.mjs';
import { cases as orbit } from './orbit-cases.mjs';
import { cases as theatre } from './theatre-cases.mjs';
import { serve } from './local-model.mjs';

test('the optional local model adapter admits only authenticated loopback work within the budget', async t => {
  const seen = [];
  const engine = { async respond(messages) { seen.push(messages); return { ok: true }; } };
  await assert.rejects(serve(engine, 58), /budget/);
  const adapter = await serve(engine, 2);
  t.after(() => adapter.close());
  const post = async (task, options = {}) => (await fetch(adapter.endpoint, {
    method: 'POST', headers: { authorization: 'Bearer ' + adapter.apiKey, ...options },
    body: JSON.stringify({ model: adapter.model, messages: [
      { role:'system', content:'test' }, { role:'user', content:JSON.stringify({ task }) },
    ] }),
  })).status;
  assert.equal(await post('review', { authorization: '' }), 403);
  assert.equal(await post('route', { origin: 'https://not-local.invalid' }), 403);
  assert.equal(await post('other'), 400);
  const codes = await Promise.all(['connection', 'review', 'route'].map(task => post(task)));
  assert.deepEqual(codes.sort(), [200, 200, 429]);
  assert.equal(seen.length, 2);
  assert.equal(Object.values((await adapter.counts()).counts).reduce((n, x) => n + x), 2);
});

test('scoring includes failures in the denominator and distinguishes false rejections from wrong choices', () => {
  const rows = [
    ['a', 'accept', 'decline'], ['a', 'accept', 'timeout'], ['b', 'decline', 'ambiguous'],
    ['c', 'ambiguous', 'ambiguous'], ['d', 'unmatched', 'reject'], ['e', 'reject', 'reject'],
    ['f', 'accept', 'accept'], ['g', 'decline', 'invalid-response'],
  ].map(([id, expected, actual], n) => ({ id, expected: [expected], actual, steps: [{}], durationMs: n + 1 }));
  const result = score(rows);
  assert.deepEqual(result.clear, [1, 5]);
  assert.deepEqual(result.wrongMatch, [1, 8]);
  assert.deepEqual(result.falseReject, [1, 7]);
  assert.deepEqual(result.rejected, [1, 1]);
  assert.deepEqual(result.ambiguous, [1, 1]);
  assert.deepEqual(result.invalid, [1, 8]);
  assert.deepEqual(result.timeout, [1, 8]);
  assert.deepEqual(result.inconsistent, [1, 7]);
  assert.deepEqual(result.requestsPerCorrect, [8, 3]);
  assert.equal(result.p50, 4);
  assert.equal(result.p95, 8);
});

test('the local evaluator reserves two calls before each input and omits messages and credentials', async t => {
  const provider = await startMockProvider();
  t.after(() => new Promise(resolve => provider.server.close(resolve)));
  const settings = { port: Number(new URL(provider.origin).port), model: MOCK_MODEL, apiKey: MOCK_KEY, runs: 1, set: 'base' };
  await assert.rejects(evaluate({ ...settings, port: -1, budget: 2 }), /Specify/);
  const skipped = await evaluate({ ...settings, budget: 1 });
  assert.equal(skipped.summary.requests, 0);
  const report = await evaluate({ ...settings, budget: 2 });
  assert.equal(report.rows.length, 1);
  assert.equal(report.skipped.length, 13);
  assert.equal(report.version.cases, 'e52d2a0d45d578fe5931ed9137471986388c77e99aaf738b9807ffe2ccb035f1');
  assert.equal(report.version.scene, 'a9f06bbef8031c6ba00745fbd24fb0d66c354052926cb4652888769ae91355a4');
  assert.equal(report.summary.requests, (await (await fetch(provider.origin + '/events')).json()).events.length);
  const text = JSON.stringify(report);
  for (const value of [MOCK_KEY, provider.origin, 'messages', ...cases.map(c => c.input)]) assert(!text.includes(value));
  assert.equal(globalThis.window, undefined);
});

for (const [set, items, expectedContext, foreign] of [
  ['orbit', orbit, '观测站', /小剧场|麦克风/],
  ['theatre', theatre, '小剧场', /观测站|望远镜/],
]) {
  test(`${set} uses each turn’s available topics and confirmed IDs without prior input or the fixed exit`, async t => {
    const seen = [];
    const adapter = await serve({
      async respond(messages) {
        const payload = JSON.parse(messages[1].content);
        seen.push(payload);
        const content = payload.task === 'review' ? { decision: 'allow' } : { decision: 'match', id: 'topic_a' };
        return { choices: [{ message: { content: JSON.stringify(content) }, finish_reason: 'stop' }] };
      },
    }, 28);
    t.after(() => adapter.close());
    const result = await evaluate({ ...adapter, set, budget: 28, runs: 1 });
    assert.deepEqual(result.skipped, []);
    assert.equal(result.rows.length, 14);
    assert.equal(seen.length, 28);
    assert.equal(new Set(items.map(c => c.id)).size, 14);
    assert.deepEqual(result.summary.correct, [4, 14]);
    assert.deepEqual(result.summary.clear, [4, 8]);
    assert.deepEqual(result.summary.wrongMatch, [10, 14]);
    for (const [i, { previous, input }] of items.entries()) {
      const [review, route] = seen.slice(i * 2, i * 2 + 2);
      assert.equal(review.task, 'review');
      assert.equal(route.task, 'route');
      assert.equal(route.input, input);
      assert.equal(route.context.includes(expectedContext), true);
      assert.doesNotMatch(JSON.stringify([review, route]), foreign);
      assert.deepEqual(review.previousTopics, route.previousTopics);
      assert.deepEqual(route.previousTopics.map(t => t.id), previous);
      for (const topic of route.previousTopics) assert.deepEqual(Object.keys(topic).sort(), ['id', 'intent']);
      assert.deepEqual(route.candidates.map(t => t.id), ['topic_a', 'topic_b']);
      assert.doesNotMatch(JSON.stringify([review, route]), /阿棠|档案室|渡口|结束值班|结束询问|expected/);
    }
    const text = JSON.stringify(result);
    for (const value of [adapter.apiKey, adapter.endpoint, ...items.map(c => c.input)]) assert(!text.includes(value));
    assert.equal(globalThis.window, undefined);
  });
}

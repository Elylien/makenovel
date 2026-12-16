import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { after, before, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { MOCK_CASES, MOCK_KEY, MOCK_MODEL, startMockProvider } from '../runtime-ai-demo/mock-provider.mjs';

const require = createRequire(new URL('../../vendor/WebGAL/package.json', import.meta.url));
const { build } = require('esbuild');
const entry = new URL('../../vendor/WebGAL/packages/webgal/src/Core/gameScripts/choose/aiBranchProtocol.ts', import.meta.url);
const bundle = await build({ entryPoints: [fileURLToPath(entry)], format: 'esm', platform: 'node', bundle: true, write: false });
const compiled = Buffer.from(bundle.outputFiles[0].contents).toString('base64');
const { canRequestRuntimeAi, parseAiBranch, parseAiConnection, testAiConnection, runAiBranch } = await import(`data:text/javascript;base64,${compiled}`);

const author = {
  scope: '只回应渡口的邀请。',
  context: '玩家尚未持有档案室钥匙。',
  clarify: '你愿意留下挂灯吗？',
  routes: [
    { id: 'accept', target: 'branch_accept', intent: '帮忙挂灯' },
    { id: 'decline', target: 'branch_decline', intent: '先回家' },
    { id: 'locked', target: 'branch_locked', intent: '持钥匙去档案室' },
  ],
};
const targets = [...author.routes.map(route => route.target), 'branch_exit'];
const config = parseAiBranch(JSON.stringify(author), targets);
const candidates = config.routes.slice(0, 2).map(({ id, intent }) => ({ id, intent, text: intent }));
let fixture;
let connection;

before(async () => {
  globalThis.window = { location: { protocol: 'file:' } };
  fixture = await startMockProvider({ delayMs: 3000 });
  connection = { endpoint: fixture.endpoint, apiKey: MOCK_KEY, model: MOCK_MODEL };
});
after(async () => {
  delete globalThis.window;
  if (fixture) await new Promise((resolve, reject) => fixture.server.close(error => error ? reject(error) : resolve()));
});

const eventLog = async () => (await fetch(`${fixture.origin}/events`)).json();

test('offline host overrides network availability, including connection tests and model dispatch', async () => {
  const normal = globalThis.window;
  const before = await eventLog();
  try {
    for (const host of [
      { location: { protocol: 'mnplay:' } },
      { location: { protocol: 'mnplay:' }, __makenovelCapabilities: { runtimeAI: true } },
      { location: { protocol: 'file:' }, __makenovelCapabilities: { runtimeAI: false } },
      { location: { protocol: 'unknown:' } },
    ]) {
      globalThis.window = host;
      assert.equal(canRequestRuntimeAi(), false);
      const { signal } = new AbortController();
      await assert.rejects(testAiConnection(connection, signal), /离线固定选项/);
      await assert.rejects(runAiBranch(MOCK_CASES.accept, config, candidates, connection, signal, () => {}), /离线固定选项/);
    }
    for (const protocol of ['file:', 'http:', 'https:']) {
      globalThis.window = { location: { protocol } };
      assert.equal(canRequestRuntimeAi(), true);
    }
  } finally { globalThis.window = normal; }
  assert.deepEqual((await eventLog()).events, before.events);
});

test('author policy is attached to exact, unique native labels and allows a fixed-only exit', () => {
  assert.deepEqual(config, author);
  const parse = (routes, allowed = targets) => parseAiBranch(JSON.stringify({ ...author, routes }), allowed);
  assert.equal(parse([...author.routes, author.routes[0]]), null);
  assert.equal(parse([author.routes[0], { ...author.routes[1], target: '../foreign.txt' }]), null);
  assert.equal(parse(author.routes, [...targets, targets[0]]), null);
  assert.equal(parse([{ ...author.routes[0], script: 'end' }, ...author.routes.slice(1)]), null);
  assert.equal(parseAiBranch(JSON.stringify({ ...author, endpoint: 'https://example.org' }), targets), null);
});

test('player connection has a separate protected endpoint and validated header value', () => {
  assert.deepEqual(parseAiConnection(connection), connection);
  for (const endpoint of ['file:///v1/chat/completions', 'http://example.org/v1/chat/completions',
    'http://127.1/v1/chat/completions', 'https://a@b.example/v1/chat/completions',
    'https://example.org/v1/chat/completions?secret=x', 'https://example.org/v1/models']) {
    assert.throws(() => parseAiConnection({ ...connection, endpoint }), /接口地址/);
  }
  assert.throws(() => parseAiConnection({ ...connection, apiKey: 'key\r\nbroken' }), /密钥/);
});

test('live connection test performs just the structured handshake', async () => {
  const previous = await eventLog();
  await testAiConnection(connection, new AbortController().signal);
  const current = await eventLog();
  assert.deepEqual(current.events.slice(previous.events.length).map(({ phase }) => phase), ['connection']);
});

test('review precedes route, only open options are sent, and traces omit the credential', async () => {
  const trace = [];
  const previous = await eventLog();
  const outcome = await runAiBranch(MOCK_CASES.accept, { ...config, context: `${config.context} ${MOCK_KEY}` },
    candidates, connection, new AbortController().signal, step => trace.push(step));
  assert.deepEqual(outcome, { kind: 'matched', id: 'accept' });
  const current = await eventLog();
  assert.deepEqual(current.events.slice(previous.events.length).map(({ phase }) => phase), ['review', 'route']);
  assert.deepEqual(current.events.at(-1).candidateIds, ['accept', 'decline']);
  assert.deepEqual(trace.map(({ outcome }) => outcome), ['allow', 'matched:accept']);
  const traceText = JSON.stringify(trace);
  assert.ok(!traceText.includes(MOCK_KEY));
  assert.ok(!traceText.includes('branch_locked'));
});

test('a rejected review does not start the route request', async () => {
  const previous = await eventLog();
  const result = await runAiBranch(MOCK_CASES.rejected, config, candidates, connection, new AbortController().signal, () => {});
  assert.deepEqual(result, { kind: 'rejected' });
  const current = await eventLog();
  assert.deepEqual(current.events.slice(previous.events.length).map(({ phase }) => phase), ['review']);
});

for (const [scenario, expected] of [['ambiguous', 'ambiguous'], ['unmatched', 'unmatched']]) {
  test(`${scenario} result leaves route unset`, async () => {
    const result = await runAiBranch(MOCK_CASES[scenario], config, candidates, connection, new AbortController().signal, () => {});
    assert.deepEqual(result, { kind: expected });
  });
}

for (const scenario of ['locked', 'invalid', 'malformed', 'transport']) {
  test(`${scenario} reply cannot resolve to a route`, async () => {
    await assert.rejects(runAiBranch(MOCK_CASES[scenario], config, candidates, connection, new AbortController().signal, () => {}),
      scenario === 'transport' ? /HTTP 503/ : /分支协议/);
  });
}

test('empty, oversized and pre-cancelled submissions send no request', async () => {
  const previous = await eventLog();
  const controller = new AbortController();
  await assert.rejects(runAiBranch('   ', config, candidates, connection, controller.signal, () => {}), /字符/);
  await assert.rejects(runAiBranch('🏮'.repeat(241), config, candidates, connection, controller.signal, () => {}), /字符/);
  controller.abort();
  await assert.rejects(runAiBranch(MOCK_CASES.accept, config, candidates, connection, controller.signal, () => {}), /取消/);
  assert.deepEqual((await eventLog()).counts, previous.counts);
});

test('cancel during matching aborts the request and leaves no successful trace', async () => {
  const controller = new AbortController();
  const traces = [];
  const result = runAiBranch(MOCK_CASES.delayed, config, candidates, connection, controller.signal, step => traces.push(step));
  const rejected = assert.rejects(result, /取消/);
  try {
    let matching = false;
    for (let attempt = 0; attempt < 100 && !matching; attempt++) {
      matching = (await eventLog()).events.some(event => event.phase === 'route' && event.scenario === 'delayed');
      if (!matching) await delay(15);
    }
    assert.ok(matching);
  } finally {
    controller.abort();
  }
  await rejected;
  assert.deepEqual(traces.map(({ outcome }) => outcome), ['allow', 'cancelled']);
});

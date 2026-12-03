import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createClient, runStory } from './author-tools.mjs';

const hash = text => createHash('sha256').update(text).digest('hex');
const gameName = 'execution-fixture', workspaceId = hash('execution-workspace');
function fixture(options = {}) {
  const calls = [], reads = new Map(); let catalogs = 0;
  const sources = { 'start.txt': 'choose:(trust>=5)->回忆:recall|等候:done;\nlabel:recall;\ncallScene:child.txt;\nlabel:done;\nsay:汇合{trust}; @makenovel-node final-line\nend;', 'child.txt': 'say:子场景;\nreturn;' };
  const client = createClient({ fetchImpl: async (url, init) => {
    calls.push({ url, method: init.method, body: init.body });
    let value;
    if (url.includes('/readGameAssets/')) {
      catalogs++; value = { dirInfo: Object.keys(sources).map(name => ({ name, isDir: false })) };
      if (options.catalogChange && catalogs > 1) value.dirInfo.push({ name: 'late.txt', isDir: false });
    } else {
      assert.ok(url.endsWith('/textSnapshot'), 'route execution must never invoke a write endpoint');
      const { path, gameName: actualGame } = JSON.parse(init.body); assert.equal(actualGame, gameName);
      const count = (reads.get(path) || 0) + 1; reads.set(path, count);
      const text = sources[path.replace('game/scene/', '')] + (options.sourceChange && count > 1 ? '\n; changed' : '');
      value = { text, revision: hash(text), workspaceId: options.workspaceChange && count > 1 ? hash('changed-workspace') : workspaceId };
      if (options.badHash) value.revision = '0'.repeat(64);
    }
    return new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } });
  } });
  return { client, calls, reads, sources };
}

test('runStory uses saved revisions and production execution, then rechecks every scene without writes', async () => {
  const f = fixture();
  const result = await runStory(f.client, { gameName, initialVariables: { trust: 6 }, choices: [1] });
  assert.equal(result.status, 'completed'); assert.equal(result.workspaceId, workspaceId);
  assert.equal(result.consistency, 'rechecked-snapshots-and-catalog-not-atomic');
  assert.deepEqual(result.dialogues.map(item => item.text), ['子场景', '汇合6']);
  assert.equal(result.dialogues[1].nodeId, 'final-line'); assert.equal(result.dialogues[1].line, 5);
  assert.deepEqual([...f.reads.values()], [2, 2]);
  assert.ok(f.calls.every(call => call.method === 'GET' || call.url.endsWith('/textSnapshot')));
});

test('choice-required is rerun from the declared initial state and does not resume a hidden worker session', async () => {
  const f = fixture(), input = { gameName, initialVariables: { trust: 1 } };
  const waiting = await runStory(f.client, input); assert.equal(waiting.status, 'choice-required');
  assert.deepEqual(waiting.pendingChoice.options.map(item => item.text), ['等候']);
  const done = await runStory(f.client, { ...input, choices: [1] });
  assert.equal(done.status, 'completed'); assert.deepEqual(done.dialogues.map(item => item.text), ['汇合1']);
  assert.equal(done.summary.choicesUsed, 1); assert.ok([...f.reads.values()].every(count => count === 4));
});

test('source, workspace and catalog races reject a route result after execution instead of presenting mixed sources', async () => {
  for (const [options, code] of [[{ sourceChange: true }, 'SCENE_CHANGED'], [{ workspaceChange: true }, 'WORKSPACE_CHANGED'], [{ catalogChange: true }, 'SCENE_CATALOG_CHANGED']]) {
    const f = fixture(options);
    await assert.rejects(runStory(f.client, { gameName, choices: [1], initialVariables: { trust: 1 } }), { code });
    assert.ok(f.calls.every(call => call.method === 'GET' || call.url.endsWith('/textSnapshot')));
  }
});

test('invalid source hashes and invalid plans fail structurally before execution or source mutation', async () => {
  const bad = fixture({ badHash: true });
  await assert.rejects(runStory(bad.client, { gameName }), { code: 'INVALID_SERVER_RESPONSE' });
  const f = fixture();
  for (const value of [{ gameName, maxSteps: 1001 }, { gameName, choices: ['1'] }, { gameName, initialVariables: { x: [] } }, { gameName, entryPath: '../outside.txt' }])
    await assert.rejects(runStory(f.client, value));
  assert.equal(f.calls.length, 0);
});

test('the overall route deadline refuses a transport that never settles instead of hanging the caller', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let transportSignal;
  const client = createClient({ timeoutMs: 60000, fetchImpl: (_url, options) => { transportSignal = options.signal; return new Promise(() => {}); } });
  const pending = runStory(client, { gameName });
  const rejected = assert.rejects(pending, { code: 'RUN_TIMEOUT' });
  t.mock.timers.tick(30001); await rejected;
  assert.equal(transportSignal.aborted, true, 'overall cancellation reaches recursive catalog transport');
});

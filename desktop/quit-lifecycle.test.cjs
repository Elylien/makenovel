'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { setImmediate: nextTurn } = require('node:timers/promises');
const { createQuitLifecycle } = require('./quit-lifecycle.cjs');

function event() { return { prevented: false, preventDefault() { this.prevented = true; } }; }
async function microtasks() { for (let n = 0; n < 8; n++) await Promise.resolve(); }

test('an absent backend still resumes quit in a later event-loop turn', async () => {
  const calls = [];
  const lifecycle = createQuitLifecycle({ stopBackend: () => undefined, releaseProfileLock: () => calls.push('release'), quit: () => calls.push('quit') });
  const first = event(); lifecycle.handleWillQuit(first);
  assert.equal(first.prevented, true);
  await microtasks(); assert.deepEqual(calls, ['release']);
  await nextTurn(); assert.deepEqual(calls, ['release', 'quit']);
  const final = event(); lifecycle.handleWillQuit(final);
  assert.equal(final.prevented, false);
});

test('repeated quits cannot skip a pending backend stop or release its profile twice', async () => {
  let resolveStop, stops = 0, releases = 0, quits = 0;
  const stopping = new Promise(resolve => { resolveStop = resolve; });
  const lifecycle = createQuitLifecycle({ stopBackend: () => { stops++; return stopping; }, releaseProfileLock: () => releases++, quit: () => quits++ });
  for (let i = 0; i < 3; i++) { const attempt = event(); lifecycle.handleWillQuit(attempt); assert.equal(attempt.prevented, true); }
  await nextTurn(); assert.equal(stops, 1); assert.equal(releases, 0); assert.equal(quits, 0);
  resolveStop(); await microtasks();
  const duringDeferral = event(); lifecycle.handleWillQuit(duringDeferral); assert.equal(duringDeferral.prevented, true);
  await nextTurn(); assert.equal(releases, 1); assert.equal(quits, 1);
  assert.equal(lifecycle.finishing, true);
});

for (const failure of ['sync-stop', 'async-stop', 'release']) test(`${failure} diagnostics cannot strand a windowless desktop`, async () => {
  const errors = []; let releases = 0, quits = 0;
  const lifecycle = createQuitLifecycle({
    stopBackend: () => { if (failure === 'sync-stop') throw new Error(failure); return failure === 'async-stop' ? Promise.reject(new Error(failure)) : undefined; },
    releaseProfileLock: () => { releases++; if (failure === 'release') throw new Error(failure); },
    quit: () => quits++, onError: error => errors.push(error.message),
  });
  lifecycle.handleWillQuit(event());
  await microtasks(); assert.equal(quits, 0);
  await nextTurn(); assert.equal(quits, 1); assert.equal(releases, 1); assert.deepEqual(errors, [failure]);
});

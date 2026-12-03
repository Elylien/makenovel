'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createNavigationGuard } = require('./navigation.cjs');
const origin = 'http://127.0.0.1:3011';

function harness(kind = 'editor') {
  const result = { prevented: false, opened: [], notices: 0 };
  const event = { preventDefault() { result.prevented = true; } };
  const guard = createNavigationGuard({ origin, kind,
    openGameWindow(url) { result.opened.push(url); },
    showBlockedLink() { result.notices++; },
  });
  return { result, event, guard };
}

test('legacy iframe trailing-slash redirect continues inside the editor preview', () => {
  const { result, event, guard } = harness();
  guard(event, origin + '/games/round19/', false, false, 42, 7);
  assert.deepEqual(result, { prevented: false, opened: [], notices: 0 });
});

test('Electron event fields preserve embedded game and template redirects without popups', () => {
  for (const pathname of ['/games/round19/?preview=1', '/template-preview/template/', '/monaco-iframe/monaco.html']) {
    const { result, event, guard } = harness();
    guard({ ...event, url: origin + pathname, isMainFrame: false });
    assert.deepEqual(result, { prevented: false, opened: [], notices: 0 });
  }
});

test('top-level game navigation still opens a separate native player', () => {
  const { result, event, guard } = harness();
  guard({ ...event, url: origin + '/games/round19/', isMainFrame: true });
  assert.deepEqual(result, { prevented: true, opened: [origin + '/games/round19/'], notices: 0 });
});

test('player main-frame redirect remains inside its existing player window', () => {
  const { result, event, guard } = harness('game');
  guard(event, origin + '/games/round19/', false, true);
  assert.deepEqual(result, { prevented: false, opened: [], notices: 0 });
});

test('external iframe redirects are denied without opening a window or modal', () => {
  for (const url of ['https://example.com/', 'http://127.0.0.1:3012/games/test/', 'file:///C:/secret.txt']) {
    const { result, event, guard } = harness();
    guard({ ...event, url, isMainFrame: false });
    assert.deepEqual(result, { prevented: true, opened: [], notices: 0 });
  }
});

test('current event fields take precedence over deprecated positional fields', () => {
  const { result, event, guard } = harness();
  guard({ ...event, url: origin + '/games/round19/', isMainFrame: false }, 'https://example.com/', false, true);
  assert.deepEqual(result, { prevented: false, opened: [], notices: 0 });
});

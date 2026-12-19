import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
const require = createRequire(import.meta.url);
const load = name => require(path.join(process.env.TEMPLATE_PREVIEW_TEST_BUNDLE, `${name}.cjs`));
const { createTemplatePreviewSession, templatePreviewUrl } = load('session');
const { getTemplatePreviewSessionId } = load('mode');
const A = '00000000-0000-4000-8000-000000000001';
const B = '00000000-0000-4000-8000-000000000002';
function fixture(sessionId = A) {
  const sent = [], states = [];
  let options, open = false, closed = false, id = 0;
  const session = createTemplatePreviewSession({ sessionId, wsUrl: 'ws://127.0.0.1:3011/api/webgalsync',
    createId: () => `request-${++id}`, onState: state => states.push(state),
    createTransport: value => { options = value; return {
      connect: () => options.onConnecting(), ensureConnected: () => {},
      send: envelope => { if (!open || closed) return false; sent.push(envelope); return true; },
      dispose: () => { closed = true; open = false; },
    }; },
  });
  const receive = message => options.onMessage(JSON.stringify(message));
  const ready = value => receive({ kind: 'event', type: 'preview.ready.updated', payload: { ready: value } });
  const openSocket = () => { open = true; options.onOpen(); };
  const closeSocket = () => { open = false; options.onClose(); };
  return { session, sent, states, receive, ready, openSocket, closeSocket, options: () => options,
    commands: () => sent.filter(item => item.type.startsWith('preview.command.')),
    selections: () => sent.filter(item => ['preview.command.run-scene-content', 'preview.command.set-component-visibility'].includes(item.type)),
  };
}

test('first click is retained through connecting and runtime loading, without sending to an unready player', () => {
  const f = fixture(); f.session.connect(); f.session.runSceneContent('say:first;');
  assert.equal(f.sent.length, 0);
  f.openSocket(); assert.equal(f.commands().length, 0);
  const query = f.sent.at(-1);
  f.receive({ kind: 'error', type: query.type, requestId: query.requestId, error: { code: 'unsupported-request-type' } });
  assert.equal(f.commands().length, 0);
  f.ready(true); assert.deepEqual(f.selections().map(x => x.payload.sceneContent), ['say:first;']);
  assert.equal(f.states.at(-1), 'ready'); f.session.dispose();
});

test('several choices during loading replay only the latest component once', () => {
  const f = fixture(); f.session.runSceneContent('say:old;'); f.session.setComponentVisibility({ showTitle: true });
  f.session.runSceneContent('choose:latest:;'); f.openSocket(); f.ready(true); f.ready(true);
  assert.deepEqual(f.selections().map(x => x.payload.sceneContent), ['choose:latest:;']); f.session.dispose();
});

test('a reconnect uses the query handshake when the runtime ready event already happened', () => {
  const f = fixture(); f.openSocket(); f.ready(true); f.session.runSceneContent('say:before;');
  f.closeSocket(); f.session.runSceneContent('say:after;'); f.openSocket();
  const query = f.sent.at(-1);
  f.receive({ kind: 'response', type: query.type, requestId: query.requestId, payload: { baseTransform: {} } });
  assert.deepEqual(f.selections().map(x => x.payload.sceneContent), ['say:before;', 'say:after;']); f.session.dispose();
});

test('iframe reload and runtime disconnect keep current choice and do not resurrect older requests', () => {
  const f = fixture(); f.openSocket(); const oldQuery = f.sent.at(-1);
  f.ready(true); f.session.runSceneContent('say:before;'); f.ready(false);
  f.session.runSceneContent('say:during reload;');
  f.receive({ kind: 'response', type: oldQuery.type, requestId: oldQuery.requestId, payload: { baseTransform: {} } });
  assert.equal(f.selections().length, 1);
  f.session.frameLoading(); f.session.checkReady(); f.ready(true);
  assert.deepEqual(f.selections().map(x => x.payload.sceneContent), ['say:before;', 'say:during reload;']); f.session.dispose();
});

test('read mode and saved styles are sent before the selected sample on initial readiness', () => {
  const f = fixture(); f.session.setTextReadMode(true); f.session.reloadTemplates(); f.session.runSceneContent('say:sample;');
  f.openSocket(); f.ready(true);
  assert.deepEqual(f.commands().map(x => x.type), ['preview.command.set-text-read-mode', 'preview.command.reload-templates', 'preview.command.run-scene-content']);
  assert.equal(f.commands()[0].payload.isRead, true); f.session.dispose();
});

test('disposed owners reject late messages and callbacks while a replacement session remains independent', () => {
  const a = fixture(A), b = fixture(B);
  a.session.runSceneContent('say:old template;'); a.openSocket(); a.session.dispose();
  a.ready(true); a.session.runSceneContent('say:late save;'); a.session.reloadTemplates();
  b.session.runSceneContent('say:new template;'); b.openSocket(); b.ready(true);
  assert.equal(a.commands().length, 0); assert.deepEqual(b.selections().map(x => x.payload.sceneContent), ['say:new template;']);
  assert.equal(new URL(a.options().url).searchParams.get('makenovelPreviewSession'), A);
  assert.equal(new URL(b.options().url).searchParams.get('makenovelPreviewSession'), B); b.session.dispose();
});

test('runtime readiness ignores unrelated and malformed envelopes', () => {
  const f = fixture(); f.session.runSceneContent('say:one;'); f.openSocket();
  f.receive({ kind: 'response', type: 'preview.query.base-transform', requestId: 'other', payload: { baseTransform: {} } });
  f.options().onMessage('not-json'); f.receive({ kind: 'event', type: 'unrecognized', payload: { ready: true } });
  assert.equal(f.commands().length, 0); f.ready(true); assert.equal(f.selections().length, 1); f.session.dispose();
});

test('Chinese template URLs preserve both explicit mode and unique routing scope', () => {
  const url = new URL(templatePreviewUrl('样例 #甲', A), 'http://localhost:3011');
  assert.equal(decodeURIComponent(url.pathname), '/template-preview/样例 #甲/');
  assert.equal(getTemplatePreviewSessionId(url.href), A);
});

test('a published site cannot enter an editor or template session through its URL', t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'document', previous);
    else delete globalThis.document;
  });
  const dataset = { makenovelHost: 'static' };
  Object.defineProperty(globalThis, 'document', { value: { documentElement: { dataset } }, configurable: true });
  const url = new URL(templatePreviewUrl('样例 #甲', A), 'http://localhost:3011');
  assert.equal(getTemplatePreviewSessionId(url.href), undefined);
  assert.equal(load('host').isStudioPreviewSession(url.search), false);
  dataset.makenovelHost = 'runtime';
  assert.equal(getTemplatePreviewSessionId(url.href), A);
  assert.equal(load('host').isStudioPreviewSession(url.search), true);
});

test('template mode cannot be enabled for an ordinary player, file export or malformed route', () => {
  const params = `?makenovelTemplatePreview=1&makenovelPreviewSession=${A}`;
  for (const href of [
    `http://localhost/games/test/${params}`, `file:///template-preview/test/${params}`,
    'http://localhost/template-preview/test/', `http://localhost/template-preview/test/${params}&makenovelTemplatePreview=1`,
    `http://localhost/template-preview/test/${params}&makenovelPreviewSession=${B}`,
    `http://localhost/template-preview/a%2fb/${params}`, `http://localhost/template-preview/a%5cb/${params}`,
    `http://localhost/template-preview/test/game/config.txt${params}`, `http://localhost/template-preview/test/${params.replace(A, 'invalid')}`,
  ]) assert.equal(getTemplatePreviewSessionId(href), undefined, href);
});

test('template storage latch never enables saves, never acquires a player scope and survives preview commands', () => {
  const c = load('compatibility');
  const key = c.initializeTemplatePreviewSession(A);
  assert.equal(key, `makenovel-template-preview:${A}`);
  assert.equal(c.getSaveStatus().templatePreview, true); assert.equal(c.getSaveStatus().scope, undefined);
  c.setSaveStorageEnabled(true); assert.equal(c.isSaveStorageEnabled(), false);
  c.markPreviewSession(); assert.equal(c.isSaveStorageEnabled(), false); assert.equal(c.getSaveStatus().scope, undefined);
  assert.match(c.getSaveUnavailableMessage('fallback'), /模板样例/);
  assert.equal(c.captureSaveCompatibility(), undefined);
});

function languageFixture(href, storedLanguage = null, defaultLanguage = '') {
  const ctx = { shown: false, effects: [], reads: [], languageCalls: [],
    state: { userData: { globalGameVar: { Default_Language: defaultLanguage } } } };
  globalThis.__templateLanguageTest = ctx;
  globalThis.window = { location: { href }, localStorage: {
    getItem: key => { ctx.reads.push(key); return storedLanguage; },
    setItem: () => { throw new Error('Translation must delegate normal language persistence to useLanguage'); },
  } };
  const Translation = load('translation').default;
  const render = () => { ctx.effects = []; const tree = Translation(); return tree; };
  const flush = () => { for (const effect of ctx.effects) effect(); };
  return { ctx, render, flush };
}

test('first template render and repeated effects never open language onboarding or touch shared language storage', () => {
  const f = languageFixture(`http://localhost:3011/template-preview/new/?makenovelTemplatePreview=1&makenovelPreviewSession=${A}`);
  Object.defineProperty(window, 'localStorage', { get() { throw new Error('Template must not access player language storage'); } });
  assert.equal(f.render().props.children, false);
  f.flush(); f.flush(); // StrictMode-style repeated startup effects remain side-effect free.
  f.ctx.state.userData.globalGameVar.Default_Language = 'en';
  f.render(); f.flush();
  assert.equal(f.ctx.shown, false); assert.deepEqual(f.ctx.languageCalls, []);
  assert.equal(f.render().props.children, false);
});

test('ordinary game, file export and invalid template marker still show first-run language selection', () => {
  const params = `?makenovelTemplatePreview=1&makenovelPreviewSession=${A}`;
  for (const href of [`http://localhost/games/work/${params}`, `file:///template-preview/work/${params}`,
    `http://localhost/template-preview/work/${params.replace(A, 'invalid')}`, 'http://localhost/template-preview/work/']) {
    const f = languageFixture(href);
    f.render(); f.flush();
    assert.equal(f.ctx.shown, true, href); assert.deepEqual(f.ctx.reads, ['lang'], href);
    assert.deepEqual(f.ctx.languageCalls, [], href);
    assert.notEqual(f.render().props.children, false, href);
  }
});

test('ordinary players continue restoring saved language and applying configured first-run language', () => {
  const saved = languageFixture('http://localhost/games/work/', '1');
  saved.render(); saved.flush();
  assert.equal(saved.ctx.shown, false); assert.deepEqual(saved.ctx.languageCalls, [[1, false]]);
  const configured = languageFixture('file:///game/index.html', null, 'zh_TW');
  configured.render(); configured.flush();
  assert.equal(configured.ctx.shown, false); assert.deepEqual(configured.ctx.languageCalls, [[5]]);
});

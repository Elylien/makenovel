import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { EventEmitter } from 'node:events';
import path from 'node:path';
const require = createRequire(import.meta.url);
const { WebGalWebSocketGateway } = require(path.join(process.env.PREVIEW_SESSION_BUNDLE, 'gateway.cjs'));
const { withPreviewSession, openDesktopPage } = require(path.join(process.env.PREVIEW_SESSION_BUNDLE, 'bridge.cjs'));
const { withRuntimePreviewSession } = require(path.join(process.env.PREVIEW_SESSION_BUNDLE, 'runtime.cjs'));
const protocol = require('../../vendor/WebGAL_Terre/packages/editor-preview-protocol/dist/cjs/index.js');
const A = '00000000-0000-4000-8000-000000000001';
const B = '00000000-0000-4000-8000-000000000002';
class Socket extends EventEmitter {
  constructor() { super(); this.sent = []; this.closed = []; this.protocol = protocol.EDITOR_PREVIEW_PROTOCOL_V1_SUBPROTOCOL; }
  send(value) { this.sent.push(JSON.parse(value)); }
  close(code, reason) { this.closed.push({ code, reason }); }
}
function connect(gateway, id, legacy = false, suffix = '') {
  const socket = new Socket();
  const query = id === undefined ? '' : '?makenovelPreviewSession=' + encodeURIComponent(id) + suffix;
  gateway.handleConnection(socket, { url: '/api/webgalsync' + query,
    headers: legacy ? {} : { 'sec-websocket-protocol': socket.protocol } });
  return socket;
}
const send = (socket, type, id, payload) => socket.emit('message', Buffer.from(JSON.stringify(protocol.createRequestEnvelope(type, id, payload))));
function register(socket, embedded) {
  send(socket, 'session.register-preview', 'register', { gameId: 'same-game-for-isolation', ...(embedded ? { embeddedLaunchId: embedded } : {}) });
}
test('same-service editors isolate command fanout, replies and unscoped legacy clients', () => {
  const gateway = new WebGalWebSocketGateway();
  const ea = connect(gateway, A), eb = connect(gateway, B), pa = connect(gateway, A), pb = connect(gateway, B);
  const xa = connect(gateway, A), xb = connect(gateway, B), legacy = connect(gateway, undefined, true);
  register(pa, 'launch-a'); register(pb, 'launch-b'); register(xa); register(xb);
  for (const socket of [ea, eb, pa, pb, xa, xb, legacy]) socket.sent = [];
  send(ea, 'preview.command.sync-scene', 'sync-a', { sceneName: 'scene/start.txt', sentenceId: 4 });
  assert.equal(pa.sent.filter(x => x.requestId === 'sync-a').length, 1);
  assert.equal(xa.sent.filter(x => x.requestId === 'sync-a').length, 1);
  assert.equal(ea.sent.filter(x => x.requestId === 'sync-a' && x.kind === 'response').length, 1);
  for (const socket of [eb, pb, xb, legacy]) assert.equal(socket.sent.length, 0);
  for (const socket of [ea, eb, pa, pb, xa, xb, legacy]) gateway.handleDisconnect(socket);
});
test('queries and same request IDs cannot cross owning windows', () => {
  const gateway = new WebGalWebSocketGateway();
  const ea = connect(gateway, A), eb = connect(gateway, B), pa = connect(gateway, A), pb = connect(gateway, B);
  register(pa, 'launch-a'); register(pb, 'launch-b');
  for (const socket of [ea, eb, pa, pb]) socket.sent = [];
  send(ea, 'preview.query.base-transform', 'same-query', {});
  send(eb, 'preview.query.base-transform', 'same-query', {});
  assert.equal(pa.sent.length, 1); assert.equal(pb.sent.length, 1);
  pb.emit('message', JSON.stringify(protocol.createResponseEnvelope('preview.query.base-transform', 'same-query', { baseTransform: {} })));
  assert.equal(ea.sent.length, 0);
  assert.equal(eb.sent.filter(x => x.requestId === 'same-query' && x.kind === 'response').length, 1);
  // Disconnect A rejects only A's still-pending request.
  gateway.handleDisconnect(pa);
  assert.equal(ea.sent.filter(x => x.requestId === 'same-query' && x.kind === 'error').length, 1);
  assert.equal(eb.sent.length, 1);
  gateway.handleDisconnect(pb);
  gateway.handleDisconnect(ea); gateway.handleDisconnect(eb);
});
test('invalid, duplicate and scoped legacy upgrades fail closed', () => {
  const gateway = new WebGalWebSocketGateway();
  for (const value of ['', 'not-a-session', '../escape']) assert.equal(connect(gateway, value).closed[0].code, 1008);
  assert.equal(connect(gateway, A, false, '&makenovelPreviewSession=' + B).closed[0].code, 1008);
  assert.equal(connect(gateway, A, true).closed[0].code, 1002);
  const legacy = connect(gateway, undefined, true);
  assert.equal(legacy.closed.length, 0); gateway.handleDisconnect(legacy);
});
test('stage events return only to the editor in the owning preview session', () => {
  const gateway = new WebGalWebSocketGateway();
  const ea = connect(gateway, A), eb = connect(gateway, B), pa = connect(gateway, A), pb = connect(gateway, B);
  register(pa, 'launch-a'); register(pb, 'launch-b');
  for (const socket of [ea, eb, pa, pb]) socket.sent = [];
  const event = protocol.createEventEnvelope('stage.snapshot.updated', { sceneName: 'scene/a.txt', sentenceId: 2, stageState: { source: 'A' } });
  pa.emit('message', JSON.stringify(event));
  assert.deepEqual(ea.sent, [event]); assert.deepEqual(eb.sent, []);
  for (const socket of [ea, eb, pa, pb]) gateway.handleDisconnect(socket);
});
test('empty sessions are released, reconnect does not inherit another editor state', () => {
  const gateway = new WebGalWebSocketGateway();
  for (let index = 0; index < 300; index++) {
    const id = '00000000-0000-4000-8000-' + index.toString(16).padStart(12, '0');
    const socket = connect(gateway, id);
    assert.equal(socket.closed.length, 0);
    gateway.handleDisconnect(socket);
  }
});
test('editor, iframe and external runtime use the same scoped URL', () => {
  globalThis.window = { location: { href: 'http://127.0.0.1:3011/?makenovelPreviewSession=' + A + '#/game/a', search: '?makenovelPreviewSession=' + A }, makenovelDesktop: { kind: 'editor', previewSessionId: A } };
  const iframe = withPreviewSession('/games/作品甲');
  const editor = withPreviewSession('ws://127.0.0.1:3011/api/webgalsync');
  const runtime = withRuntimePreviewSession('ws://127.0.0.1:3011/api/webgalsync', new URL(iframe).search);
  assert.equal(editor, runtime);
  assert.equal(new URL(iframe).searchParams.get('makenovelPreviewSession'), A);
  delete globalThis.window;
});
test('library empty scope keeps template editor and runtime on the accepted unscoped host', () => {
  globalThis.window = { location: { href: 'http://127.0.0.1:3011/#/template/custom', search: '?makenovelPreviewSession=' + A },
    makenovelDesktop: { kind: 'library', previewSessionId: '' } };
  try {
    const address = 'ws://127.0.0.1:3011/api/webgalsync';
    const editor = withPreviewSession(address);
    const templatePreview = withPreviewSession('/template-preview/custom');
    const runtime = withRuntimePreviewSession(address, new URL(templatePreview, window.location.href).search);
    assert.equal(editor, address); assert.equal(runtime, address);
    assert.equal(new URL(editor).searchParams.has('makenovelPreviewSession'), false);
    const gateway = new WebGalWebSocketGateway();
    const socket = new Socket();
    gateway.handleConnection(socket, { url: new URL(editor).pathname + new URL(editor).search,
      headers: { 'sec-websocket-protocol': socket.protocol } });
    assert.equal(socket.closed.length, 0);
    gateway.handleDisconnect(socket);
  } finally { delete globalThis.window; }
});
test('an empty editor scope remains invalid instead of silently joining the library host', () => {
  globalThis.window = { location: { href: 'http://127.0.0.1:3011/#/game/a', search: '' },
    makenovelDesktop: { kind: 'editor', previewSessionId: '' } };
  try {
    const address = new URL(withPreviewSession('ws://127.0.0.1:3011/api/webgalsync'));
    assert.equal(address.searchParams.get('makenovelPreviewSession'), '');
    const gateway = new WebGalWebSocketGateway(), socket = new Socket();
    gateway.handleConnection(socket, { url: address.pathname + address.search,
      headers: { 'sec-websocket-protocol': socket.protocol } });
    assert.equal(socket.closed[0].code, 1008);
  } finally { delete globalThis.window; }
});
test('malformed runtime scope is retained for host rejection, browser behavior remains unscoped', () => {
  globalThis.window = { location: { href: 'http://127.0.0.1:3011/#/game/a', search: '' } };
  assert.equal(withPreviewSession('/games/a'), '/games/a');
  assert.equal(withRuntimePreviewSession('ws://127.0.0.1:3011/api/webgalsync', ''), 'ws://127.0.0.1:3011/api/webgalsync');
  assert.equal(new URL(withRuntimePreviewSession('ws://127.0.0.1:3011/api/webgalsync', '?makenovelPreviewSession=')).searchParams.get('makenovelPreviewSession'), '');
  assert.equal(new URL(withRuntimePreviewSession('ws://127.0.0.1:3011/api/webgalsync', '?makenovelPreviewSession=x&makenovelPreviewSession=y')).searchParams.getAll('makenovelPreviewSession').length, 2);
  assert.equal(openDesktopPage('game', 'a'), false);
  delete globalThis.window;
});
test('desktop navigation opens owner windows while browser routing is left available', async () => {
  const calls = [];
  globalThis.window = { makenovelDesktop: { kind: 'editor', openProject: async name => calls.push(name), openLibrary: async () => calls.push('library') } };
  assert.equal(openDesktopPage('game', '作品甲'), true);
  assert.equal(openDesktopPage('dashboard', 'game'), true);
  assert.equal(openDesktopPage('template', 'theme'), false);
  await Promise.resolve(); assert.deepEqual(calls, ['作品甲', 'library']); delete globalThis.window;
});


test('closing a template embedded preview announces not-ready only within its own session', () => {
  const gateway = new WebGalWebSocketGateway();
  const ea = connect(gateway, A), eb = connect(gateway, B), pa = connect(gateway, A), pb = connect(gateway, B);
  register(pa, 'template-a'); register(pb, 'game-b');
  for (const socket of [ea, eb, pa, pb]) socket.sent = [];
  gateway.handleDisconnect(pa);
  assert.deepEqual(ea.sent, [protocol.createEventEnvelope('preview.ready.updated', { ready: false })]);
  assert.equal(eb.sent.length, 0); assert.equal(pb.sent.length, 0);
  gateway.handleDisconnect(pb); gateway.handleDisconnect(ea); gateway.handleDisconnect(eb);
});

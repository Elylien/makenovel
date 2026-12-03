'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const net = require('node:net');
const { ensurePortFree, readProfileStatus, startBackend } = require('./backend-service.cjs');
const { createQuitLifecycle } = require('./quit-lifecycle.cjs');
const { setImmediate: nextTurn } = require('node:timers/promises');

async function freePort() {
  const server = net.createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  await new Promise(resolve => server.close(resolve));
  return port;
}

async function fixture(t, { mismatch = false, fail = false } = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'makenovel-backend-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const port = await freePort();
  const config = {
    nodePath: process.execPath, backendRoot: path.join(root, 'backend'),
    backendEntry: path.join(root, 'backend', 'dist', 'src', 'main.js'),
    editorDist: path.join(root, 'editor'), authorData: path.join(root, 'author'), logRoot: path.join(root, 'logs'),
    bootstrap: path.join(__dirname, 'backend-bootstrap.cjs'), port, origin: `http://127.0.0.1:${port}`,
  };
  const template = path.join(config.backendRoot, 'assets', 'templates', 'WebGAL_Template');
  for (const dir of [path.dirname(config.backendEntry), config.editorDist, template]) await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(config.editorDist, 'index.html'), '<html>editor</html>');
  await fs.writeFile(path.join(template, 'index.html'), '<html>runtime</html>');
  await fs.writeFile(config.backendEntry, `
// LocalWsAdapter; makenovel-backend-ready
const http = require('node:http');
const path = require('node:path');
${fail ? 'throw new Error("fixture startup failure");' : ''}
const port = Number(process.env.WEBGAL_PORT) + 1;
const server = http.createServer((request, response) => {
  if (request.headers.origin !== 'http://127.0.0.1:' + port) { response.writeHead(403).end(); return; }
  response.setHeader('Content-Type', 'application/json');
  response.end(JSON.stringify({ configRoot: process.env.WEBGAL_USER_DATA_ROOT,
    activeUserDataRoot: ${mismatch ? 'path.join(process.env.WEBGAL_USER_DATA_ROOT, "wrong")' : 'process.env.WEBGAL_USER_DATA_ROOT'},
    isPortable: false, openBrowser: process.env.WEBGAL_OPEN_BROWSER,
    desktopMode: process.env.WEBGAL_DESKTOP_MODE, manifest: process.env.WEBGAL_MANIFEST_CLI,
    nodeOptions: process.env.NODE_OPTIONS }));
});
process.on('SIGTERM', () => server.close(() => process.exit(0)));
process.on('message', message => {
  if (message?.type === 'fixture-exit') server.close(() => process.exit(23));
});
server.listen(port, '127.0.0.1', () => process.send({ type: 'makenovel-backend-ready', origin: 'http://127.0.0.1:' + port }));
`);
  return config;
}

test('desktop owns a loopback backend and stops that exact child on close', async t => {
  const config = await fixture(t);
  const service = await startBackend(config, { manifestCli: path.join(config.backendRoot, 'manifest-cli.mjs') });
  t.after(() => service.stop());
  const status = await readProfileStatus(config.origin);
  assert.equal(status.activeUserDataRoot, config.authorData);
  assert.equal(status.openBrowser, '0');
  assert.equal(status.desktopMode, '1');
  assert.equal(status.nodeOptions, undefined);
  assert.equal(status.manifest, path.join(config.backendRoot, 'manifest-cli.mjs'));
  await service.stop();
  await ensurePortFree(config.port);
});

test('occupied port is refused without connecting to or killing its owner', async t => {
  const config = await fixture(t);
  const server = net.createServer();
  await new Promise(resolve => server.listen(config.port, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  await assert.rejects(startBackend(config), /已被占用/);
  assert.equal(server.listening, true);
});

test('profile mismatch stops the newly launched backend instead of using wrong files', async t => {
  const config = await fixture(t, { mismatch: true });
  await assert.rejects(startBackend(config), /数据目录/);
  await ensurePortFree(config.port);
});

test('backend startup failure returns a bounded diagnostic and leaves no listener', async t => {
  const config = await fixture(t, { fail: true });
  await assert.rejects(startBackend(config), /启动失败/);
  await ensurePortFree(config.port);
});

test('a lost desktop IPC channel also closes the child listener', async t => {
  const config = await fixture(t);
  const service = await startBackend(config);
  t.after(() => service.stop());
  const closed = new Promise(resolve => service.child.once('exit', resolve));
  service.child.disconnect();
  await closed;
  await ensurePortFree(config.port);
});

test('a backend that already exited still releases the profile and resumes desktop quit on the next turn', async t => {
  const config = await fixture(t);
  const exits = [];
  const service = await startBackend(config, { onExit: result => exits.push(result) });
  t.after(() => service.stop());
  const closed = new Promise(resolve => service.child.once('exit', resolve));
  service.child.send({ type: 'fixture-exit' });
  assert.equal(await closed, 23);
  assert.equal(exits.length, 1);
  await ensurePortFree(config.port);

  let releases = 0, quits = 0;
  const lifecycle = createQuitLifecycle({ stopBackend: () => service.stop(), releaseProfileLock: () => releases++, quit: () => quits++ });
  const first = { prevented: false, preventDefault() { this.prevented = true; } };
  lifecycle.handleWillQuit(first);
  assert.equal(first.prevented, true);
  for (let i = 0; i < 8; i++) await Promise.resolve();
  assert.equal(releases, 1);
  assert.equal(quits, 0, 'do not reenter Electron Browser::Quit from the already-settled stop microtask');
  await nextTurn();
  assert.equal(quits, 1);
  const final = { preventDefault() { assert.fail('final native quit must be allowed'); } };
  lifecycle.handleWillQuit(final);
  assert.equal(releases, 1);
  assert.equal(exits.length, 1);
});

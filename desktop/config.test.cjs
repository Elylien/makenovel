'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { resolveConfig, classifyNavigation, libraryHelpTopic, currentGameUrl } = require('./config.cjs');
const root = path.resolve(__dirname, '..');
const defaults = { resourcesPath: path.join(root, 'resources'), appData: path.join(root, '.scratch', 'appdata'), appPath: __dirname };

test('library help follows the trusted dashboard or template route without relying on rendered tabs', () => {
  const origin = 'http://127.0.0.1:3011';
  for (const route of ['/#/dashboard/template', '/index.html#/template/%E7%A9%BA%20%23%25', '/#/template/game'])
    assert.equal(libraryHelpTopic(origin + route, origin), 'templates');
  for (const url of [origin + '/#/dashboard/game', origin + '/#/game/template', origin + '/#/template/',
    origin + '/games/test/#/dashboard/template', origin + '/#/dashboard/templates',
    'http://user@127.0.0.1:3011/#/dashboard/template', 'https://example.org/#/dashboard/template', 'about:blank', ''])
    assert.equal(libraryHelpTopic(url, origin), 'library');
});

test('packaged configuration uses bundled services and writable per-user author data', () => {
  const config = resolveConfig({ ...defaults, env: {} });
  assert.equal(config.port, 3011);
  assert.equal(config.origin, 'http://127.0.0.1:3011');
  assert.equal(config.backendRoot, path.join(defaults.resourcesPath, 'services', 'terre'));
  assert.equal(config.nodePath, path.join(defaults.resourcesPath, 'node', process.platform === 'win32' ? 'node.exe' : 'node'));
  assert.equal(config.authorData, path.join(defaults.appData, 'MakeNovel Studio', 'author'));
  assert.notEqual(config.authorData, config.backendRoot);
  assert.deepEqual(resolveConfig({ ...defaults, env: {} }), config);
});

test('development uses existing author profile and distinct desktop browser storage', () => {
  const config = resolveConfig({ ...defaults, env: { MAKENOVEL_REPO_ROOT: root, MAKENOVEL_NODE_PATH: process.execPath } });
  assert.equal(config.authorData, path.join(root, '.local', 'editor-profile'));
  assert.equal(config.browserData, path.join(root, '.local', 'desktop-profile', 'browser'));
  assert.equal(config.nodePath, process.execPath);
});

test('overrides are explicit absolute paths with a valid stable port', () => {
  for (const port of ['0', '1023', '65536', '-1', '1e4', '3011.5', 'x']) {
    assert.throws(() => resolveConfig({ ...defaults, env: { MAKENOVEL_DESKTOP_PORT: port } }), /1024/);
  }
  for (const name of ['MAKENOVEL_REPO_ROOT', 'MAKENOVEL_AUTHOR_DATA', 'MAKENOVEL_DESKTOP_DATA', 'MAKENOVEL_NODE_PATH']) {
    assert.throws(() => resolveConfig({ ...defaults, env: { [name]: 'relative/path' } }), /绝对/);
  }
});

test('navigation separates editor, player, and template windows', () => {
  const origin = 'http://127.0.0.1:3011';
  assert.equal(classifyNavigation(`${origin}/#/game/test`, origin), 'editor');
  assert.equal(classifyNavigation(`${origin}/games/test`, origin), 'game');
  assert.equal(classifyNavigation(`${origin}/games/test/?preview=1`, origin), 'game');
  assert.equal(classifyNavigation(`${origin}/template-preview/test/`, origin), 'preview');
  for (const url of ['https://example.com/', 'file:///C:/secret.txt', 'javascript:alert(1)', 'data:text/html,x',
    'http://127.0.0.1:3012/games/test/', `${origin}/api/userData/status`, `${origin}/games/`, `${origin}/games/test/../../api/`, 'http://user@127.0.0.1:3011/']) {
    assert.equal(classifyNavigation(url, origin), 'blocked', url);
  }
});

test('current project preview preserves Unicode names and refuses encoded path traversal', () => {
  const origin = 'http://127.0.0.1:3011';
  assert.equal(currentGameUrl(`${origin}/#/game/${encodeURIComponent('雨 夜')}`, origin), `${origin}/games/${encodeURIComponent('雨 夜')}/`);
  for (const hash of ['#/game/..', '#/game/a%2Fb', '#/game/a%5Cb', '#/game/%ZZ', '#/dashboard']) {
    assert.equal(currentGameUrl(origin + '/' + hash, origin), null);
  }
});

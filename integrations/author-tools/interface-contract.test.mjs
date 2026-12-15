import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import * as author from './author-tools.mjs';
import { COMMANDS } from './interface-contract.mjs';

const hash = value => createHash('sha256').update(value).digest('hex');
const text = 'say:只读连接检查 -speaker=林; @makenovel-node check\nend:; @makenovel-node end\n';
const profile = { configRoot: 'E:/isolated/config', activeUserDataRoot: 'E:/isolated/author', isPortable: false };
const workspaceId = hash('isolated-doctor-workspace');
const json = value => new Response(JSON.stringify(value), { status: 200, headers: { 'Content-Type': 'application/json' } });
function transport(replace) {
  const requests = [];
  let profiles = 0;
  const client = author.createClient({ origin: 'http://127.0.0.1:38383', fetchImpl: async (url, init) => {
    const request = { path: new URL(url).pathname, method: init.method, body: init.body && JSON.parse(init.body) };
    requests.push(request);
    if (replace) { const response = replace(request, requests.length); if (response) return response; }
    if (request.path === '/api/userData/status') { profiles++; return json(profile); }
    if (request.path === '/api/manageGame/gameList') return json([{ name: '隔离作品', dir: 'fixture' }]);
    if (request.path === '/api/manageGame/textSnapshot') return json({ text, revision: hash(text), workspaceId });
    throw new Error('Unexpected endpoint: ' + request.path);
  } });
  return { client, requests, profiles: () => profiles };
}

test('offline discovery connects every advertised command to a real API with explicit effect and option rules', () => {
  const manifest = author.getDiscovery();
  assert.equal(Object.keys(manifest.commands).length, 28);
  for (const [name, info] of Object.entries(manifest.commands)) {
    assert.equal(typeof author[info.api], 'function', `${name} API exists`);
    assert.equal(author.getCliHelp(name).effect, info.effect);
    assert.ok(info.example.startsWith(name));
  }
  assert.equal(manifest.commands.commit.options['review-hash'].required, true);
  assert.equal(manifest.commands.propose.effect, 'local-artifact-write');
  assert.equal(manifest.commands.commit.effect, 'author-source-write');
  assert.equal(manifest.commands['run-story'].effect, 'service-read');
  assert.equal(manifest.commands['asset-references'].effect, 'service-read');
  assert.equal(manifest.commands['search-story'].effect, 'service-read');
  assert.ok(author.getCapabilities().readOperations.includes('searchStory'));
  assert.deepEqual(manifest.commands['asset-change'].apiByMode, { preview: 'previewAssetChange', commit: 'commitAssetChange' });
  assert.equal(manifest.commands['asset-change'].effect, 'author-asset-preview-or-write');
  assert.equal(typeof author.commitAssetChange, 'function');
  assert.equal(manifest.connection.defaultOrigin, 'http://127.0.0.1:3001');
  assert.equal(manifest.connection.automaticDiscovery, false);
  manifest.commands.commit.options['review-hash'].required = false;
  assert.equal(author.getDiscovery().commands.commit.options['review-hash'].required, true);
  assert.throws(() => { COMMANDS.commit.options['review-hash'].required = false; }, TypeError);
});

test('schemas distinguish caller operations from generated proposals and preserve route defaults', () => {
  assert.deepEqual(author.getSchema().schemas.sort(), ['asset-change', 'asset-import', 'config-changes', 'operations', 'performance-preset', 'project-creation', 'proposal', 'route-plan', 'scene-creation']);
  assert.deepEqual([...COMMANDS.schema.options.name.enum].sort(), author.getSchema().schemas.sort());
  const input = author.getSchema('operations');
  const artifact = author.getSchema('proposal');
  const route = author.getSchema('route-plan');
  assert.ok(!input.items.oneOf[2].properties.newNodeId);
  assert.ok(artifact.properties.operations.items.oneOf[2].required.includes('newNodeId'));
  assert.ok(artifact.required.includes('workspaceId') && artifact.required.includes('proposalHash'));
  assert.equal(route.additionalProperties, false);
  assert.equal(route.properties.presentation.default, 'stop');
  assert.equal(route.properties.maxSteps.maximum, 1000);
  route.properties.maxSteps.maximum = 99999;
  assert.equal(author.getSchema('route-plan').properties.maxSteps.maximum, 1000);
  assert.throws(() => author.getSchema('__proto__'), { code: 'INVALID_ARGUMENT' });
  assert.throws(() => author.getCliHelp('constructor'), { code: 'INVALID_ARGUMENT' });
});

test('doctor verifies the selected profile catalog and exact source snapshot without a write endpoint', async () => {
  const f = transport();
  const result = await author.checkConnection(f.client, { gameName: 'fixture' });
  assert.equal(result.connected, true);
  assert.equal(result.readOnly, true);
  assert.equal(result.projectCount, 1);
  assert.equal(result.source.revision, hash(text));
  assert.equal(result.source.workspaceId, workspaceId);
  assert.ok(result.verified.includes('source-revision-and-workspace'));
  assert.ok(result.unverified.includes('guarded-write'));
  assert.deepEqual(f.requests.map(x => [x.method, x.path]), [
    ['GET', '/api/userData/status'], ['GET', '/api/manageGame/gameList'],
    ['POST', '/api/manageGame/textSnapshot'], ['GET', '/api/userData/status'],
  ]);
});

test('doctor without a game never fabricates a verified workspace identity or checks author writes', async () => {
  const f = transport();
  const result = await author.checkConnection(f.client);
  assert.equal(result.source, undefined);
  assert.deepEqual(result.verified, ['profile-status', 'project-catalog']);
  assert.ok(f.requests.every(x => x.method === 'GET'));
});

test('doctor refuses malformed service identity and a profile race rather than claiming readiness', async () => {
  const malformed = transport(request => request.path === '/api/userData/status' ? json({ ...profile, activeUserDataRoot: '' }) : undefined);
  await assert.rejects(author.checkConnection(malformed.client), { code: 'INVALID_SERVER_RESPONSE' });
  assert.equal(malformed.requests.length, 1);
  const racing = transport((request, count) => request.path === '/api/userData/status' && count > 1 ? json({ ...profile, activeUserDataRoot: 'E:/other-workspace' }) : undefined);
  await assert.rejects(author.checkConnection(racing.client), { code: 'WORKSPACE_CHANGED' });
});

test('doctor refuses false source revisions and unsafe targets before accepting source coverage', async () => {
  const f = transport(request => request.path === '/api/manageGame/textSnapshot' ? json({ text, revision: hash('wrong'), workspaceId }) : undefined);
  await assert.rejects(author.checkConnection(f.client, { gameName: 'fixture' }), { code: 'INVALID_SERVER_RESPONSE' });
  const before = f.requests.length;
  await assert.rejects(author.checkConnection(f.client, { gameName: '../escape' }), { code: 'INVALID_PATH' });
  await assert.rejects(author.checkConnection(f.client, { path: 'game/scene/start.txt' }), { code: 'INVALID_ARGUMENT' });
  assert.equal(f.requests.length, before);
});

test('doctor connection failure names the explicit origin and never probes the desktop fallback', async () => {
  const visited = [];
  const client = author.createClient({ fetchImpl: async url => { visited.push(url); throw new Error('refused'); } });
  await assert.rejects(author.checkConnection(client), error => {
    assert.equal(error.code, 'HTTP_REQUEST_FAILED');
    assert.equal(error.details.origin, 'http://127.0.0.1:3001');
    assert.ok(error.details.hints.some(x => x.includes('3011')));
    return true;
  });
  assert.deepEqual(visited, ['http://127.0.0.1:3001/api/userData/status']);
});

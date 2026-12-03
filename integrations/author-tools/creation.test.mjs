import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createClient, getWorkspace, createProject, createScene, getDiscovery, getSchema } from './author-tools.mjs';

const workspace = '1'.repeat(64);
const text = '\uFEFF; 原文\r\nsay:新场景 -speaker=林; @makenovel-node new-scene\r\nend; @makenovel-node ending\r\n';
const hash = x => createHash('sha256').update(x).digest('hex');
const gameKey = 'makenovel-12345678-1234-1234-1234-123456789abc';
const fixture = override => {
  const requests = [];
  const client = createClient({ origin: 'http://127.0.0.1:38383', fetchImpl: async (url, init) => {
    const path = new URL(url).pathname, body = init.body && JSON.parse(init.body);
    requests.push({ path, body, method: init.method });
    const value = override?.(path, body) ?? (path.endsWith('/authorWorkspace')
      ? { schemaVersion: 1, workspaceId: workspace, creation: { project: true, scene: true }, policy: 'creation-only-no-overwrite' }
      : path.endsWith('/createAuthorProject') ? { schemaVersion: 1, created: true, gameName: body.gameName, title: body.title, gameKey,
          workspaceId: workspace, template: 'installed-WebGAL-game-template', starter: { path: 'game/scene/start.txt', revision: hash(text) } }
      : { schemaVersion: 1, created: true, gameName: body.gameName, path: body.path, text: body.text, revision: hash(body.text), workspaceId: workspace });
    return new Response(JSON.stringify(value), { status: 200, headers: { 'Content-Type': 'application/json' } });
  } });
  return { client, requests };
};
const project = { gameName: '新作品', title: '海边来信', expectedWorkspaceId: workspace };
const scene = { gameName: '新作品', path: 'game/scene/第一章/重逢.txt', text, expectedWorkspaceId: workspace };

test('creation discovery states writes, workspace requirements and unsupported replacement', () => {
  const manifest = getDiscovery();
  assert.equal(manifest.commands.workspace.effect, 'service-read');
  for (const name of ['create-project', 'create-scene']) assert.equal(manifest.commands[name].options.workspace.required, true);
  assert.equal(getSchema('project-creation').additionalProperties, false);
  assert.equal(getSchema('scene-creation').additionalProperties, false);
});

test('workspace reads exactly one selected endpoint and validates identity', async () => {
  const f = fixture(); const result = await getWorkspace(f.client);
  assert.equal(result.workspaceId, workspace); assert.equal(result.readOnly, true);
  assert.equal(f.requests.length, 1); assert.equal(f.requests[0].method, 'GET');
  await assert.rejects(getWorkspace(fixture(() => ({ workspaceId: 'bad' })).client), { code: 'INVALID_SERVER_RESPONSE' });
});

test('project creation uses an explicit observed workspace and validates returned new identity', async () => {
  const f = fixture(); const result = await createProject(f.client, project);
  assert.equal(result.created, true); assert.equal(result.gameKey, gameKey);
  assert.deepEqual(f.requests[0].body, project);
  assert.equal(f.requests[0].path, '/api/manageGame/createAuthorProject');
  await assert.rejects(createProject(fixture(() => ({ created: true })).client, project), { code: 'INVALID_SERVER_RESPONSE' });
});

test('project path title and workspace errors reject before network access', async () => {
  const f = fixture();
  for (const gameName of ['..', '../escape', '%2e%2e', '.hidden', 'COM1', 'bad.']) await assert.rejects(createProject(f.client, { ...project, gameName }), { code: 'INVALID_PATH' });
  for (const title of ['', ' ', 'Title;Game_key:x;', 'two\nlines', '\ud800']) await assert.rejects(createProject(f.client, { ...project, title }), { code: 'INVALID_ARGUMENT' });
  await assert.rejects(createProject(f.client, { ...project, expectedWorkspaceId: undefined }), { code: 'INVALID_ARGUMENT' });
  assert.equal(f.requests.length, 0);
});

test('scene creation transmits original BOM CRLF and explicit absent revision', async () => {
  const f = fixture(); const result = await createScene(f.client, scene);
  assert.equal(result.text, text); assert.equal(result.revision, hash(text)); assert.equal(result.created, true);
  assert.deepEqual(f.requests[0].body, { ...scene, expectedRevision: null });
  assert.equal(f.requests[0].path, '/api/manageGame/createAuthorScene');
});

test('scene validation rejects malformed unknown source and unsafe paths before writes', async () => {
  const f = fixture();
  await assert.rejects(createScene(f.client, { ...scene, text: 'choose:;' }), { code: 'SCENE_VALIDATION_FAILED' });
  await assert.rejects(createScene(f.client, { ...scene, text: 'unknownCommand:value;' }), { code: 'ADVANCED_CODE_REQUIRES_REVIEW' });
  for (const path of [undefined, 'game/scene/../config.txt', 'game/scene/.hidden.txt', 'game/scene/%41.txt']) await assert.rejects(createScene(f.client, { ...scene, path }), { code: 'INVALID_PATH' });
  assert.equal(f.requests.length, 0);
});

test('scene replies with different content revision or workspace are ambiguous and refused', async () => {
  for (const replacement of [{ text: 'different', revision: hash('different') }, { revision: '0'.repeat(64) }, { workspaceId: '2'.repeat(64) }]) {
    const f = fixture((_path, body) => ({ ...body, created: true, workspaceId: workspace, revision: hash(body.text), ...replacement }));
    await assert.rejects(createScene(f.client, scene), { code: 'INVALID_SERVER_RESPONSE' });
    assert.equal(f.requests.length, 1);
  }
});

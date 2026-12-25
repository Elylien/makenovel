import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';

const require = createRequire(import.meta.url);
const bundle = path.join(process.env.SCENE_DOCUMENT_TEST_BUNDLE, 'json.cjs');
const name = '作品 #1 %20';
const file = 'game/animation/分组/位移 #1 %20.json';
const url = 'games/' + name + '/' + file;
const original = '\uFEFF[\r\n  {"duration": 100}\r\n]\r\n';
const revision = text => createHash('sha256').update(text).digest('hex');

class Storage extends Map {
  key(i) { return [...this.keys()][i] ?? null; }
  get length() { return this.size; }
  getItem(k) { return this.get(k) ?? null; }
  setItem(k, v) { this.set(k, v); }
  removeItem(k) { this.delete(k); }
}

beforeEach(() => { globalThis.window = { localStorage: new Storage(), sessionStorage: new Storage() }; });
afterEach(() => { delete globalThis.window; });

function setup(source = original, owner = '资料库一') {
  delete require.cache[bundle];
  const api = require(bundle);
  const calls = [];
  const disk = { source, workspaceId: revision(owner) };
  api.axios.post = async (endpoint, input) => {
    calls.push({ endpoint, input });
    if (endpoint === '/api/manageGame/saveTextSnapshot') {
      if (disk.delay) await disk.delay;
      const code = input.expectedWorkspaceId !== disk.workspaceId ? 'WORKSPACE_CHANGED' :
        input.expectedRevision !== revision(disk.source) ? 'REVISION_CONFLICT' : null;
      if (code) throw Object.assign(new Error(), { isAxiosError: true, response: { data: { code } } });
      disk.source = input.text;
    } else assert.equal(endpoint, '/api/manageGame/textSnapshot');
    return { data: { text: disk.source, revision: revision(disk.source), workspaceId: disk.workspaceId } };
  };
  const editor = api.getJsonFile(url);
  return {
    ...api, editor, disk, calls,
    state: editor.document.getSnapshot,
    copies: () => api.listRecoveryDrafts(editor.document),
    saves: () => calls.filter(c => c.endpoint.endsWith('/saveTextSnapshot')).map(c => c.input),
  };
}

test('asset entries are literal and only identical project paths reuse a file', () => {
  const { jsonAddress, getJsonFile, jsonTabFile, editor } = setup();
  assert.deepEqual(jsonAddress('/' + url), { gameName: name, path: file });
  assert.equal(getJsonFile('/' + url), editor);
  assert.equal(jsonTabFile(name, file.slice(5)), editor);
  assert.equal(jsonTabFile(name, url), editor);
  assert.notEqual(getJsonFile(url.replaceAll('%20', ' ')), editor);
  assert.equal(jsonTabFile(name, 'scene/start.txt'), undefined);
  assert.equal(jsonTabFile(name, '../other.json'), undefined);
  for (const wrong of ['games/a/b.json', 'games/a/game//b.json', 'games/a/game/../b.json',
    'games/a/game/dir\\b.json', 'https://elsewhere/games/a/game/test.json', url + '?v=3']) {
    assert.throws(() => jsonAddress(wrong), /无法识别/);
  }
});

test('invalid or incomplete animations never leave the editor, retry preserves original bytes', async () => {
  const { editor, state, calls, disk, saves, flushJsonFiles, copies, pendingJsonPaths } = setup();
  await Promise.all([editor.open(), editor.open()]);
  assert.deepEqual(calls.map(c => c.input), [{ gameName: name, path: file }]);
  assert.equal(state().text, original);
  for (const invalid of ['[\n @', '{}', '[null]', '[[]]', '[1]']) {
    editor.edit(invalid, true);
    assert.deepEqual(await flushJsonFiles(name), [url]);
    assert.deepEqual(pendingJsonPaths('其他作品'), []);
    assert.equal(state().status, 'error');
    assert.match(state().message, /JSON 格式无效|关键帧对象/);
    // The current window lists other owners and archives only.
    assert.equal(JSON.parse([...window.localStorage.values()][0]).draft.text, invalid);
    assert.equal(disk.source, original);
  }
  assert.deepEqual(saves(), []);
  const changed = original.replace('100', '200');
  editor.edit(changed);
  assert.equal(await editor.flush(true), true);
  assert.deepEqual(saves(), [{ gameName: name, path: file, expectedRevision: revision(original),
    text: changed, expectedWorkspaceId: disk.workspaceId }]);
  assert.deepEqual(pendingJsonPaths(), []);
  assert.deepEqual(copies(), []);
  assert.equal(window.localStorage.size, 0);
  assert.equal(disk.source, changed);
});

test('a forced flush waits for composition and includes edits made during a slow save', async () => {
  const { editor, disk, saves, state, flushJsonFiles } = setup();
  await editor.open();
  editor.setComposing(true);
  editor.edit('[{"name":"初"}]', true);
  assert.equal(await editor.flush(true), false);
  assert.deepEqual(saves(), []);
  editor.setComposing(false);
  const delayed = Promise.withResolvers();
  disk.delay = delayed.promise;
  const write = editor.flush(true);
  assert.equal(state().status, 'saving');
  editor.edit('[{"name":"新"}]', true);
  const publishing = flushJsonFiles(name);
  delayed.resolve();
  assert.equal(await write, true);
  assert.deepEqual(await publishing, []);
  assert.equal(disk.source, '[{"name":"新"}]');
  assert.deepEqual(saves().map(s => s.expectedRevision), [revision(original), revision('[{"name":"初"}]')]);
  assert.equal(state().status, 'saved');
  editor.history('undo');
  assert.equal(await editor.flush(true), true);
  assert.equal(disk.source, '[{"name":"初"}]');
  editor.history('redo');
  assert.equal(await editor.flush(), true);
  assert.equal(disk.source, '[{"name":"新"}]');
});

test('stale comparisons cannot discard newer disk content, both decisions make recoverable copies', async () => {
  const { editor, disk, state, copies } = setup();
  await editor.open();
  editor.edit('[]');
  disk.source = '[{"other":1}]';
  assert.equal(await editor.flush(), false);
  assert.equal(state().status, 'conflict');
  const outdated = await editor.document.compareDisk();
  assert.equal(outdated.local, '[]');
  disk.source = '[{"other":2}]';
  assert.equal(await editor.document.resolveComparison(outdated, 'disk'), false);
  assert.equal(state().text, '[]');
  assert.equal(await editor.document.resolveComparison(await editor.document.compareDisk(), 'draft'), true);
  assert.equal(await editor.flush(), false);
  assert.equal(disk.source, '[{"other":2}]');
  assert.ok(copies().some(c => c.reason === 'disk' && c.text === disk.source));
  assert.equal(await editor.flush(true), true);
  assert.equal(disk.source, '[]');
  editor.edit('[{"local":3}]');
  disk.source = '[{"other":4}]';
  assert.equal(await editor.flush(), false);
  assert.equal(await editor.document.resolveComparison(await editor.document.compareDisk(), 'disk'), true);
  assert.equal(state().text, disk.source);
  assert.equal(editor.needsAttention(), false);
  assert.ok(copies().some(c => c.reason === 'draft' && c.text === '[{"local":3}]'));
});

test('reopening restores the matching local draft but never publishes it automatically or to another library', async () => {
  const first = setup();
  await first.editor.open();
  first.editor.edit('[{"draft":1}]');
  first.disk.workspaceId = revision('资料库二');
  assert.equal(await first.editor.flush(), false);
  assert.match(first.state().message, /资料库已切换/);
  assert.equal(await first.editor.document.compareDisk(), null);
  const second = setup(original, '资料库二');
  await second.editor.open();
  assert.equal(second.state().text, original);
  assert.deepEqual(second.copies(), []);
  const recovered = setup();
  await recovered.editor.open();
  assert.equal(recovered.state().text, '[{"draft":1}]');
  assert.deepEqual(await recovered.flushJsonFiles(name), [url]);
  assert.equal(recovered.disk.source, original);
  assert.deepEqual(recovered.saves(), []);
  assert.equal(await recovered.editor.flush(true), true);
  assert.equal(recovered.disk.source, '[{"draft":1}]');
  assert.ok(recovered.copies().some(c => c.text === '[{"draft":1}]'));
});

test('generated files and managed resources remain read-only even if a write is requested directly', async () => {
  const { getJsonFile, saves } = setup();
  for (const part of ['animation/animationTable.json', 'flowchart.json', 'makenovel-manifest.json',
    'figure/avatar.model3.json', 'scene/data.json']) {
    const item = getJsonFile('games/' + name + '/game/' + part);
    assert.ok(item.readOnlyReason);
    await item.open();
    assert.equal(item.document.getSnapshot().text, original);
    item.edit('[]');
    assert.equal(await item.flush(true), false);
    assert.equal(item.document.getSnapshot().message, item.readOnlyReason);
  }
  assert.deepEqual(saves(), []);
  assert.equal(window.localStorage.length, 0);
});

test('custom JSON does not require animation frames and never rewrites significant digits', async () => {
  const { getJsonFile, disk } = setup('{}');
  const custom = getJsonFile('games/' + name + '/game/custom/数值.JSON');
  const changed = '{ "id" : 9999999999999999999, "label":"独立" }\r\n';
  await custom.open();
  custom.edit(changed);
  assert.equal(await custom.flush(), true);
  assert.equal(disk.source, changed);
});

test('an unreachable file can be set aside only after verifying a durable copy of the unsaved text', async () => {
  const { editor, axios, state, copies, pendingJsonPaths, saves } = setup();
  await editor.open();
  const post = axios.post;
  const draft = '[{"duration":350}]';
  axios.post = async () => {
    throw Object.assign(new Error(), { isAxiosError: true, response: { data: { code: 'TEXT_FILE_MISSING' } } });
  };
  editor.edit(draft);
  assert.equal(await editor.flush(), false);
  assert.match(state().message, /找不到该文件/);
  assert.equal(await editor.document.compareDisk(), null);
  const write = window.localStorage.setItem;
  window.localStorage.setItem = () => { throw new Error('quota'); };
  assert.equal(editor.document.archiveDraft(), false);
  assert.deepEqual(pendingJsonPaths(), [url]);
  assert.equal(state().text, draft);
  assert.equal(JSON.parse([...window.sessionStorage.values()][0]).text, draft);
  window.localStorage.setItem = write;
  assert.equal(editor.document.archiveDraft(), true);
  assert.equal(state().revision, null);
  assert.equal(window.sessionStorage.size, 0);
  await editor.document.load();
  assert.equal(state().status, 'error');
  assert.deepEqual(pendingJsonPaths(), []);
  assert.equal(copies()[0].text, draft);
  assert.equal(copies()[0].reason, 'draft');
  axios.post = post;
  await editor.open();
  assert.deepEqual(saves(), []);
  assert.equal(state().text, original);
  assert.equal(copies()[0].text, draft);
});

test('an in-flight save or composition cannot be set aside', async () => {
  const { editor, disk, state, copies } = setup();
  await editor.open();
  editor.edit('[1]');
  assert.equal(await editor.flush(), false);
  editor.setComposing(true);
  assert.equal(editor.document.archiveDraft(), false);
  editor.setComposing(false);
  const delay = Promise.withResolvers();
  disk.delay = delay.promise;
  editor.edit('[]');
  const save = editor.flush();
  assert.equal(state().status, 'saving');
  assert.equal(editor.document.archiveDraft(), false);
  delay.resolve();
  assert.equal(await save, true);
  assert.equal(editor.document.archiveDraft(), false);
  assert.deepEqual(copies(), []);
});

test('a malformed response never confirms a save or removes recovery data', async () => {
  const { axios, editor, state } = setup();
  await editor.open();
  editor.edit('[]');
  axios.post = async () => ({ data: { revision: 'stale', text: '[]' } });
  assert.equal(await editor.flush(true), false);
  assert.equal(state().status, 'error');
  assert.match(state().message, /核对/);
  assert.equal(JSON.parse([...window.localStorage.values()][0]).draft.text, '[]');
});

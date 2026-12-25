import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';

const require = createRequire(import.meta.url);
const bundle = path.join(process.env.SCENE_DOCUMENT_TEST_BUNDLE, 'json.cjs');
const { editChart, readCharts, visibleCharts, nextLabel } = require(bundle);
const empty = '{\n  "flowcharts": []\n}\n';
const raw = '\uFEFF{\r\n  "author":9223372036854775807, "flowcharts":[{"name":"主线", "id":"main", "extra":1e-10,\r\n' +
  '  "nodes":[{"id":"root","position":{"x":0,"y":12.0000,"z":7},"data":{"label":"入口","sceneName":"start.txt",' +
  '"isRoot":true,"meta":"\\u0041"},"type":"custom","custom":12345678901234567890}], "edges":[]}]\r\n}\r\n';
const first = { type: 'add', root: true, id: 'start' };
const edit = (text, action) => editChart(text, 'main', action);
const rev = value => createHash('sha256').update(value ?? '\0missing:game/flowchart.json').digest('hex');
const name = '作品 #1 %20';
const url = 'games/' + name + '/game/flowchart.json';

test('browsing and non-edits preserve the empty file and all source bytes', () => {
  assert.deepEqual(readCharts(empty), []);
  assert.equal(visibleCharts(empty)[0].id, 'main');
  assert.equal(edit(empty, { type: 'rename', name: '主线' }), empty);
  assert.equal(edit(raw, { type: 'move', positions: [{ id: 'root', x: 0, y: 12 }] }), raw);
  assert.equal(edit(raw, { type: 'label', id: 'root', value: '章一' }), raw.replace('入口', '章一'));
  assert.equal(edit(raw, { type: 'sceneName', id: 'root', value: '分支/开始.txt' }),
    raw.replace('start.txt', '分支/开始.txt'));
  assert.equal(edit(raw, { type: 'move', positions: [{ id: 'root', x: -10.5, y: 12 }] }),
    raw.replace('"x":0', '"x":-10.5'));
  assert.deepEqual(readCharts(edit(empty, first))[0].nodes[0].data, { label: '开始', isRoot: true, sceneName: '' });
  assert.equal(nextLabel(['支线 1', '支线 3'], '支线 '), '支线 2');
});

test('editing chart structure preserves unknown fields, precision and non-edited branches', () => {
  const create = edit(raw, { type: 'create', id: 'another', name: '另一条线' });
  const original = editChart(create, 'another', first);
  const base = edit(original, { type: 'add', id: 'a', root: false });
  const fork = edit(base, { type: 'add', id: 'b', root: false, after: 'root' });
  const [graph, other] = readCharts(fork);
  assert.deepEqual(other, readCharts(original)[1]);
  assert.deepEqual(graph.edges.map(e => [e.source, e.target]), [['root', 'a'], ['root', 'b']]);
  assert.notDeepEqual(graph.nodes[1].position, graph.nodes[2].position);
  assert.equal(edit(fork, { type: 'connect', source: 'root', target: 'b' }), fork);
  const linked = edit(fork, { type: 'connect', source: 'b', target: 'a' });
  assert.throws(() => edit(linked, { type: 'connect', source: 'a', target: 'b' }), /循环/);
  assert.throws(() => edit(fork, { type: 'connect', source: 'b', target: 'root' }), /根节点/);
  assert.throws(() => edit(fork, first), /根节点/);
  const removed = edit(linked, { type: 'delete', nodes: ['a', 'b'], edges: [graph.edges[0].id] });
  assert.deepEqual(readCharts(removed), readCharts(original));
  for (const fragment of ['\uFEFF{\r\n', '9223372036854775807', '"extra":1e-10', '12.0000',
    '"meta":"\\u0041"', '12345678901234567890', '\r\n}\r\n']) assert(removed.includes(fragment), fragment);
  assert.deepEqual(readCharts(editChart(removed, 'another', { type: 'remove' })), readCharts(raw));
  assert.throws(() => edit(removed, { type: 'remove' }), /主线/);
});

test('unreadable graphs cannot fall back to a blank document or silently repair identifiers', () => {
  for (const invalid of ['{', '{}', 'null', '{"flowcharts":[null]}', raw.replace('"x":0', '"x":null'),
    raw.replace('"x":0,"y":12.0000', '"x":1e308,"y":1e308'),
    raw.replace('"id":"root"', '"id":"root","id":"other"'), raw.replace('"edges":[]', '"edges":[{"id":"e","source":"root","target":"?"}]')]) {
    assert.throws(() => visibleCharts(invalid));
    assert.throws(() => edit(invalid, first));
  }
  assert.throws(() => edit(raw, { type: 'add', id: 'root', root: false }), /标识/);
  const main = raw.replace('"id":"root"', '"id":"a-b"');
  const other = edit(main, { type: 'create', id: 'main-a', name: '另一条线' });
  assert.throws(() => editChart(other, 'main-a', { ...first, id: 'b' }), /存档标识重复/);
});

class Storage extends Map {
  key(i) { return [...this.keys()][i] ?? null; }
  get length() { return this.size; }
  getItem(k) { return this.get(k) ?? null; }
  setItem(k, v) { this.set(k, v); }
  removeItem(k) { this.delete(k); }
}
beforeEach(() => { globalThis.window = { localStorage: new Storage(), sessionStorage: new Storage() }; });
afterEach(() => { delete globalThis.window; });

function open(disk) {
  delete require.cache[bundle];
  const api = require(bundle);
  api.axios.post = async (endpoint, input) => {
    assert.equal(input.path, 'game/flowchart.json');
    const workspace = rev(disk.owner || '资料库');
    if (endpoint === '/api/manageGame/saveFlowchartSnapshot') {
      assert.equal(input.expectedWorkspaceId, workspace);
      if (input.expectedRevision !== rev(disk.text)) {
        throw Object.assign(new Error(), { isAxiosError: true, response: { data: { code: 'REVISION_CONFLICT' } } });
      }
      disk.text = input.text;
    } else assert.equal(endpoint, '/api/manageGame/flowchartSnapshot');
    return { data: { text: disk.text ?? empty, revision: rev(disk.text), workspaceId: workspace, missing: !disk.text } };
  };
  const file = api.getFlowchartFile(name);
  return { ...api, file, state: file.document.getSnapshot };
}

test('the manual document survives unmount, blocks publish and avoids implicit writes on tab close', async () => {
  const disk = {};
  const { file, state, getFlowchartFile, getJsonFile, flushJsonFiles, pendingJsonPaths } = open(disk);
  await file.open();
  assert.equal(file.missing, true);
  assert.match(getJsonFile(url).readOnlyReason, /流程图/);
  const draft = edit(empty, first);
  file.edit(draft);
  assert.equal(await file.flush(), false);
  assert.deepEqual(await flushJsonFiles(name), [url]);
  assert.deepEqual(pendingJsonPaths('另一个作品'), []);
  assert.equal(getFlowchartFile(name), file);
  await file.open();
  assert.equal(state().text, draft);
  file.history('undo');
  assert.equal(state().text, empty);
  file.history('redo');
  assert.equal(state().text, draft);
  assert.equal(disk.text, undefined);
  assert.equal(await file.flush(true), true);
  assert.deepEqual(pendingJsonPaths(), []);
  assert.equal(disk.text, draft);
  assert.equal(file.missing, false);
});

test('conflicts retain both graphs and a recovered document waits for confirmation', async () => {
  const disk = { text: raw };
  const { file, state, listRecoveryDrafts } = open(disk);
  await file.open();
  file.setAutoSave(true);
  const draft = edit(raw, { type: 'rename', name: '草稿' });
  file.edit(draft);
  disk.text = raw.replace('主线', '外部版本');
  assert.equal(await file.flush(), false);
  assert.equal(state().status, 'conflict');
  assert.equal(state().text, draft);
  const review = await file.document.compareDisk();
  assert.equal(await file.document.resolveComparison(review, 'draft'), true);
  assert(listRecoveryDrafts(file.document).some(c => c.text === disk.text && c.reason === 'disk'));
  await file.flush();
  assert.match(disk.text, /外部版本/);
  const fresh = open(disk);
  fresh.file.setAutoSave(true);
  await fresh.file.open();
  assert.equal(fresh.state().text, draft);
  assert.equal(await fresh.file.flush(), false);
  assert.match(disk.text, /外部版本/);
  assert.equal(await fresh.file.flush(true), true);
  assert.equal(disk.text, draft);
});

test('turning off autosave cancels the timer, and composing text never commits', async () => {
  const disk = {};
  const { file } = open(disk);
  await file.open();
  const firstEdit = edit(empty, first);
  file.setAutoSave(true);
  file.edit(firstEdit);
  file.setAutoSave(false);
  assert.equal(await file.flush(), false);
  file.setAutoSave(true);
  assert.equal(await file.flush(), false);
  file.setComposing(true);
  const next = edit(firstEdit, { type: 'label', id: 'start', value: '第一节' });
  file.edit(next);
  assert.equal(await file.flush(true), false);
  assert.equal(disk.text, undefined);
  file.setComposing(false);
  assert.equal(await file.flush(), true);
  assert.equal(disk.text, next);
});

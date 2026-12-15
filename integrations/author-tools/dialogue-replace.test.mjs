import test from 'node:test';
import assert from 'node:assert/strict';
import { createClient, sha256, previewDialogueReplace, prepareDialogueReplace, writeDialogueScene } from './author-tools.mjs';

const gameName = '批量改稿', workspaceId = sha256('dialogue-replace-fixture');
const start = 'game/scene/start.txt', other = 'game/scene/after.txt';
const rejectCode = code => error => error?.code === code;
const reply = (value, status = 200) => new Response(JSON.stringify(value), { status });

function fixture(initial) {
  const files = new Map(Object.entries(initial));
  const state = { workspaceId, writes: [], reads: [], echo: null };
  const client = createClient({ fetchImpl: async (url, init) => {
    if (url.includes('/readGameAssets/')) {
      return reply({ dirInfo: [...files.keys()].map(path => ({ name: path.split('/').at(-1), isDir: false })) });
    }
    if (url.endsWith('/authorWorkspace')) {
      return reply({ schemaVersion: 1, policy: 'creation-only-no-overwrite', creation: { project: true, scene: true }, workspaceId: state.workspaceId });
    }
    const body = JSON.parse(init.body);
    assert.equal(body.gameName, gameName);
    assert.ok(files.has(body.path));
    const text = files.get(body.path);
    if (url.endsWith('/textSnapshot')) {
      state.reads.push(body.path);
      return reply({ text, workspaceId: state.workspaceId, revision: sha256(text) });
    }
    assert.ok(url.endsWith('/saveTextSnapshot'));
    if (state.workspaceId !== body.expectedWorkspaceId) return reply({ code: 'WORKSPACE_CHANGED' }, 409);
    if (sha256(text) !== body.expectedRevision) return reply({ code: 'REVISION_CONFLICT' }, 409);
    state.writes.push(body);
    files.set(body.path, body.text);
    const echoed = state.echo ?? body.text;
    return reply({ text: echoed, workspaceId: state.workspaceId, revision: sha256(echoed) });
  } });
  return { files, state, client };
}

const preview = (f, query = '雾', replacement = '晴', options) =>
  previewDialogueReplace(f.client, { gameName, expectedWorkspaceId: workspaceId, query, replacement, ...options });
const prepare = (f, matches) => prepareDialogueReplace(f.client, { gameName, workspaceId, matches });
const write = (f, { path, baseRevision, after }) =>
  writeDialogueScene(f.client, { gameName, workspaceId, path, expectedRevision: baseRevision, text: after });

test('preview distinguishes editable bodies from comments, names, arguments, ambiguous commands and unregistered or folded dialogue', async () => {
  const source = '\uFEFFsay:  雾；雾  -speaker=雾子; 注释雾 ; @makenovel-node first\r\n'
    + '; @makenovel-node implicit\r\n等雾回来; 留雾\r\nsay:普通文字 -speaker=雾; 注释里有雾\r\n'
    + 'futurePlugin:雾未知 -arg=雾;\r\n角色名:雾旧式;\r\nsay:雾未登记;\r\nsay:雾多行\r\n  -speaker=林; @makenovel-node folded\r\n';
  const tail = 'say:雾散; @makenovel-node first';
  const f = fixture({ [start]: source, [other]: tail });
  const result = await preview(f);
  assert.equal(result.workspaceId, workspaceId);
  assert.equal(result.scannedScenes, 2);
  assert.deepEqual(result.matches.map(row => [row.path, row.line, row.nodeId, row.speaker, row.before, row.after, row.count]), [
    [other, 1, 'first', '', '雾散', '晴散', 1],
    [start, 1, 'first', '雾子', '雾；雾', '晴；晴', 2],
    [start, 3, 'implicit', '', '等雾回来', '等晴回来', 1],
  ]);
  assert.deepEqual(result.skipped.map(row => row.line), [5, 6, 7, 8]);
  assert.match(result.skipped[0].reason, /高级指令/);
  assert.match(result.skipped[2].reason, /身份/);
  assert.match(result.skipped[3].reason, /多行/);
  assert.deepEqual(result.matches.map(row => row.revision), [sha256(tail), sha256(source), sha256(source)]);
  const { scenes } = await prepare(f, [...result.matches].reverse());
  assert.deepEqual(scenes, [
    { path: other, before: tail, after: tail.replace('雾散', '晴散'), baseRevision: sha256(tail), proposedRevision: sha256(tail.replace('雾散', '晴散')) },
    { path: start, before: source, after: source.replace('雾；雾', '晴；晴').replace('等雾回来', '等晴回来'),
      baseRevision: sha256(source), proposedRevision: sha256(source.replace('雾；雾', '晴；晴').replace('等雾回来', '等晴回来')) },
  ]);
  assert.equal(f.state.writes.length, 0);
  assert.deepEqual(await write(f, scenes[1]), { revision: scenes[1].proposedRevision });
  assert.equal(f.files.get(start), scenes[1].after);
  assert.equal(f.files.get(other), tail);
  assert.equal(f.state.writes[0].expectedWorkspaceId, workspaceId);
});

test('selected replacements can write a scene with a literal percent name', async () => {
  const path = 'game/scene/100% 完成.txt';
  const text = '\uFEFFsay:雾散; @makenovel-node first\r\nend;';
  const f = fixture({ [start]: 'say:还有雾; @makenovel-node start', [path]: text });
  const result = await preview(f);
  assert.equal(result.matches.length, 2);
  const { scenes } = await prepare(f, result.matches.filter(row => row.path === path));
  assert.deepEqual(scenes.map(scene => scene.path), [path]);
  await write(f, scenes[0]);
  assert.equal(f.files.get(path), text.replace('雾散', '晴散'));
  assert.match(f.files.get(start), /还有雾/);
});

test('literal Unicode matching keeps dollar interpolation, native semicolon escapes and commas literal', async () => {
  const text = 'say:点[.*]𐐀、[.*]𐐨\\;好; 批注 ; @makenovel-node row';
  const f = fixture({ [start]: text });
  const result = await preview(f, '[.*]𐐨', '$&;');
  assert.deepEqual(result.matches.map(row => [row.before, row.after, row.count]), [['点[.*]𐐀、[.*]𐐨;好', '点$&;、$&;;好', 2]]);
  assert.equal((await prepare(f, result.matches)).scenes[0].after, 'say:点$&\\;、$&\\;\\;好; 批注 ; @makenovel-node row');
  assert.equal((await preview(f, '[.*]𐐨', '$&;', { caseSensitive: true })).matches[0].count, 1);
});

test('native semantic changes are explained per sentence while ordinary occurrences can still be selected', async () => {
  const f = fixture({ [start]: 'say:雾; @makenovel-node explicit\n等雾回来; @makenovel-node implicit\nsay:等待{雾}; @makenovel-node variable\n' });
  const colon = await preview(f, '雾', 'X:Y');
  assert.deepEqual(colon.matches.map(row => row.nodeId), ['explicit']);
  assert.deepEqual(colon.skipped.map(row => row.nodeId), ['implicit', 'variable']);
  assert.match(colon.skipped[1].reason, /占位符/);
  const deletion = await preview(f, '雾', '');
  assert.deepEqual(deletion.matches.map(row => row.nodeId), ['implicit']);
  assert.equal(deletion.matches[0].after, '等回来');
  assert.equal((await preview(f, '雾', ' -next')).matches.length, 0);
  assert.equal((await preview(f, '雾', '雾')).matches.length, 0);
  await assert.rejects(preview(f, '雾', '\r\n'), rejectCode('INVALID_ARGUMENT'));
});

test('preparation reads only selected files and rejects a changed revision, workspace, body, identity, line or repeated node', async () => {
  const source = 'say:雾; @makenovel-node only';
  const f = fixture({ [start]: source, [other]: source });
  const row = (await preview(f)).matches.find(item => item.path === start);
  f.state.reads.length = 0;
  f.files.set(other, '改动其他文件;');
  assert.equal((await prepare(f, [row])).scenes.length, 1);
  assert.deepEqual(f.state.reads, [start]);
  await assert.rejects(prepare(f, [row, row]), rejectCode('INVALID_ARGUMENT'));
  for (const edited of [{ line: 2 }, { nodeId: 'missing' }, { before: '另一句' }, { after: '换行\nend' }]) {
    await assert.rejects(prepare(f, [{ ...row, ...edited }]), rejectCode('DIALOGUE_CHANGED'));
  }
  f.files.set(start, '; 另一个编辑器的修改\n' + source);
  await assert.rejects(prepare(f, [row]), rejectCode('REVISION_CONFLICT'));
  f.state.workspaceId = sha256('another workspace');
  await assert.rejects(prepare(f, [row]), rejectCode('WORKSPACE_CHANGED'));
  await assert.rejects(preview(f), rejectCode('WORKSPACE_CHANGED'));
  assert.equal(f.state.writes.length, 0);
});

test('CAS writes surface workspace and revision conflicts and distinguish mismatched server receipts', async () => {
  const f = fixture({ [start]: 'say:雾; @makenovel-node first' });
  const [scene] = (await prepare(f, (await preview(f)).matches)).scenes;
  f.files.set(start, 'end;');
  await assert.rejects(write(f, scene), rejectCode('REVISION_CONFLICT'));
  f.files.set(start, scene.before);
  f.state.workspaceId = sha256('another workspace');
  await assert.rejects(write(f, scene), rejectCode('WORKSPACE_CHANGED'));
  assert.equal(f.state.writes.length, 0);
  f.state.workspaceId = workspaceId;
  f.state.echo = 'end;';
  await assert.rejects(write(f, scene), rejectCode('COMMIT_UNCONFIRMED'));
  assert.equal(f.files.get(start), scene.after);
});

test('empty projects keep their observed workspace identity', async () => {
  const f = fixture({});
  assert.deepEqual((await preview(f)).matches, []);
  f.state.workspaceId = sha256('empty project in another library');
  await assert.rejects(preview(f), rejectCode('WORKSPACE_CHANGED'));
});

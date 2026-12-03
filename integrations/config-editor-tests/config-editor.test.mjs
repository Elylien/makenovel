import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
const { patchConfigField, createConfigEditSession } = await import(pathToFileURL(process.env.CONFIG_EDITOR_TEST_BUNDLE).href);
const hash = value => createHash('sha256').update(value).digest('hex');
const initial = '\uFEFF; author comment\r\nGame_name:旧名; keep trailing comment\r\nGame_key:identity;\r\nFuture: opaque | fields -keep=true;\r\n';
const workspaceId = hash('workspace');
function fixture() {
  let text = initial;
  const saved = [], state = { override: null };
  const read = async () => ({ text, revision: hash(text), workspaceId });
  const session = createConfigEditSession({ read, save: async input => {
    saved.push(input);
    if (state.override) return state.override(input);
    if (input.expectedRevision !== hash(text) || input.expectedWorkspaceId !== workspaceId) throw { response: { data: { code: 'REVISION_CONFLICT' } } };
    text = input.text; return read();
  } });
  return { session, saved, state, get text() { return text; }, external: value => { text = value; }, read };
}
test('ordinary GUI name changes preserve BOM CRLF comments unknown fields and identity bytes', () => {
  assert.equal(patchConfigField(initial, 'Game_name', ['新名🌧️']), initial.replace('Game_name:旧名;', 'Game_name:新名🌧️;'));
  assert.equal(patchConfigField(initial, 'Description', ['简介']), initial + 'Description:简介;\r\n');
});
test('GUI span edits refuse native separator injection and ambiguous target forms', () => {
  for (const value of ['x;y', 'x|y', 'x\ny', 'x -flag=true', '\ud800']) assert.throws(() => patchConfigField(initial, 'Game_name', [value]));
  assert.throws(() => patchConfigField(initial + 'Game_name:other;\r\n', 'Game_name', ['new']));
  assert.throws(() => patchConfigField(initial.replace('Game_name:旧名;', 'Game_name:旧名 -keep=1;'), 'Game_name', ['new']));
});
test('GUI submits exact observed config revision and workspace through the common transaction', async () => {
  const f = fixture(); await f.session.load();
  assert.equal(await f.session.setField('Game_name', ['GUI新名']), true);
  assert.deepEqual(f.saved[0], { text: initial.replace('Game_name:旧名;', 'Game_name:GUI新名;'), expectedRevision: hash(initial), expectedWorkspaceId: workspaceId });
  assert.equal(f.session.state.pendingText, null); assert.equal(f.session.state.snapshot.text, f.text);
});
test('external AI change is not overwritten by stale GUI; local proposed text remains copyable', async () => {
  const f = fixture(); await f.session.load(); const ai = initial.replace('旧名', 'AI新名'); f.external(ai);
  assert.equal(await f.session.setField('Game_name', ['尚未保存的GUI名']), false);
  assert.equal(f.text, ai); assert.ok(f.session.state.pendingText.includes('尚未保存的GUI名'));
  assert.match(f.session.state.error, /未覆盖磁盘/); assert.equal(f.session.state.snapshot.revision, hash(initial));
});
test('reload cannot silently consume a rejected draft; explicit discard fetches current saved config', async () => {
  const f = fixture(); await f.session.load(); f.external(initial.replace('旧名', 'external'));
  await f.session.setField('Game_name', ['my draft']); const draft = f.session.state.pendingText;
  assert.equal(await f.session.load(), false); assert.equal(f.session.state.pendingText, draft);
  assert.equal(await f.session.load(true), true); assert.equal(f.session.state.pendingText, null);
  assert.ok(f.session.state.snapshot.text.includes('external'));
});
test('a failed reload keeps both the baseline and rejected draft for manual recovery', async () => {
  let reads = 0;
  const session = createConfigEditSession({ read: async () => { if (reads++) throw new Error('offline'); return { text: initial, revision: hash(initial), workspaceId }; },
    save: async () => { throw new Error('offline'); } });
  await session.load(); await session.setField('Description', ['my draft']); const before = session.state;
  assert.equal(await session.load(true), false); assert.equal(session.state.pendingText, before.pendingText); assert.deepEqual(session.state.snapshot, before.snapshot);
});
test('ambiguous save response does not clear the local source proposal or adopt another workspace', async () => {
  const f = fixture(); await f.session.load(); f.state.override = async input => ({ text: input.text, revision: hash(input.text), workspaceId: hash('other') });
  assert.equal(await f.session.setField('Description', ['proposal']), false);
  assert.ok(f.session.state.pendingText.includes('proposal')); assert.equal(f.session.state.snapshot.workspaceId, workspaceId);
});
test('in-flight writes serialize GUI actions and retain the exact original submitted draft', async () => {
  const f = fixture(); await f.session.load(); let complete;
  f.state.override = input => new Promise(resolve => { complete = () => resolve({ text: input.text, revision: hash(input.text), workspaceId }); });
  const pending = f.session.setField('Description', ['first']);
  assert.equal(f.session.state.busy, true); assert.equal(await f.session.setField('Game_name', ['second']), false);
  assert.equal(f.saved.length, 1); complete(); await pending;
  assert.ok(f.session.state.snapshot.text.includes('Description:first;')); assert.ok(f.session.state.snapshot.text.includes('Game_name:旧名;'));
});
test('subsequent failed edits extend the retained draft without weakening the original version check', async () => {
  const f = fixture(); await f.session.load(); f.external(initial + 'external:new;\r\n');
  await f.session.setField('Game_name', ['my name']); await f.session.setField('Description', ['my description']);
  assert.ok(f.session.state.pendingText.includes('Game_name:my name;')); assert.ok(f.session.state.pendingText.includes('Description:my description;'));
  assert.ok(f.saved.every(input => input.expectedRevision === hash(initial)));
  assert.ok(f.text.includes('external:new;'));
});
test('shared quick/full observers retain a rejected draft across unsubscribe and reopen', async () => {
  const f = fixture(); await f.session.load();
  const quick = [], full = [];
  const stopQuick = f.session.subscribe(state => quick.push(state));
  const stopFull = f.session.subscribe(state => full.push(state));
  f.external(initial.replace('旧名', 'external'));
  await f.session.setField('Game_name', ['retained dialog draft']); stopFull();
  const reopened = []; const stopReopened = f.session.subscribe(state => reopened.push(state));
  assert.equal(await f.session.load(), false);
  assert.ok(reopened[0].pendingText.includes('retained dialog draft'));
  assert.ok(quick.at(-1).pendingText.includes('retained dialog draft'));
  stopQuick(); stopReopened();
});

test('raw input survives validation, unrelated saves and reopen until a disk read succeeds', async () => {
  const f = fixture();
  await f.session.load();
  f.session.editField('Game_name', '无效;原稿');
  assert.equal(await f.session.setField('Game_name', ['无效;原稿']), false);
  assert.equal(await f.session.setField('Description', ['已保存的简介']), true);
  assert.equal(await f.session.load(), false);
  let reopened;
  const stop = f.session.subscribe(state => { reopened = state; });
  assert.equal(reopened.fieldDrafts.Game_name, '无效;原稿');
  assert.equal(reopened.pendingText, null);
  assert.equal(await f.session.load(true), true);
  assert.deepEqual(reopened.fieldDrafts, {});
  assert.equal(f.saved.length, 1);
  assert.ok(reopened.snapshot.text.includes('Game_name:旧名;'));
  stop();
});

test('quick and full views keep empty input and a conflicting proposal through a failed explicit read', async () => {
  const f = fixture();
  let offline = false;
  const session = createConfigEditSession({
    read: () => { if (offline) throw new Error('offline'); return f.read(); },
    save: () => { throw { response: { data: { code: 'REVISION_CONFLICT' } } }; },
  });
  await session.load();
  let quick, full;
  const stopQuick = session.subscribe(state => { quick = state; });
  const stopFull = session.subscribe(state => { full = state; });
  f.external(initial.replace('旧名', '磁盘名称'));
  session.editField('Description', '');
  session.editField('Game_name', '本地修改');
  await session.setField('Game_name', ['本地修改']);
  offline = true;
  assert.equal(await session.load(true), false);
  assert.equal(quick, full);
  assert.deepEqual(quick.fieldDrafts, { Description: '' });
  assert.ok(quick.pendingText.includes('Game_name:本地修改;'));
  offline = false;
  assert.equal(await session.load(true), true);
  assert.equal(quick, full);
  assert.deepEqual(quick.fieldDrafts, {});
  assert.equal(quick.pendingText, null);
  assert.equal(quick.snapshot.text, f.text);
  stopQuick();
  stopFull();
});

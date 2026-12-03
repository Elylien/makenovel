import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
const { patchConfigField, createConfigEditSession, createConfigDraftStore, describeConfigDraft, copyableConfigDraft } =
  await import(pathToFileURL(process.env.CONFIG_EDITOR_TEST_BUNDLE).href);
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

function recoveryFixture() {
  const entries = new Map(), writes = [];
  const storage = { get length() { return entries.size; }, key: i => [...entries.keys()][i] ?? null,
    getItem: key => entries.get(key) ?? null, setItem: (key, value) => entries.set(key, value), removeItem: key => entries.delete(key) };
  const disk = { text: initial, workspaceId, offline: false, failSave: false };
  const read = async () => {
    if (disk.offline) throw new Error('offline');
    return { text: disk.text, workspaceId: disk.workspaceId, revision: hash(disk.text) };
  };
  const reopen = async (game = '雨后') => {
    const session = createConfigEditSession({ read, save: async input => {
      writes.push(input);
      if (disk.failSave || disk.workspaceId !== input.expectedWorkspaceId || hash(disk.text) !== input.expectedRevision)
        throw { response: { data: { code: 'REVISION_CONFLICT' } } };
      disk.text = input.text; return read();
    } }, createConfigDraftStore(game, () => storage));
    await session.load();
    return session;
  };
  return { disk, storage, entries, writes, reopen };
}

test('raw text survives an abrupt session loss and remains isolated by project and workspace', async () => {
  const f = recoveryFixture(), a = await f.reopen();
  a.editField('Description', '原文;无效'); a.editField('Game_name', '');
  assert.deepEqual((await f.reopen('另一部作品')).state.fieldDrafts, {});
  f.disk.workspaceId = hash('different library'); assert.deepEqual((await f.reopen()).state.fieldDrafts, {});
  f.disk.workspaceId = workspaceId;
  const again = await f.reopen();
  assert.equal(again.state.recovered, true);
  assert.deepEqual(again.state.fieldDrafts, { Description: '原文;无效', Game_name: '' });
  assert.equal(await again.saveRecovered(), false); assert.equal(f.writes.length, 0);
  again.editField('Description', '已经修正'); await again.setField('Description', ['已经修正']);
  assert.equal(f.writes.length, 0, 'finishing a field only stages recovered input');
  await again.saveRecovered(); assert.equal(f.writes.length, 1);
  assert.match(f.disk.text, /Game_name:; keep trailing comment/); assert.match(f.disk.text, /Description:已经修正;/);
  assert.equal(f.entries.size, 0); assert.equal((await f.reopen()).state.recovered, false);
});

test('stale recovery shows raw and legal edits, rebases only changed fields and requires a separate save', async () => {
  const f = recoveryFixture(), a = await f.reopen();
  const advanced = initial.replace('旧名', '磁盘改名') + '; new comment\r\nFromAI:preserve;\r\n';
  f.disk.text = advanced;
  a.editField('Description', '未完成;');
  await a.setField('Game_name', ['作者改名']);
  const b = await f.reopen(), [copy] = b.state.recoveries;
  assert.equal(b.state.recovered, false); assert.equal(b.state.pendingText, null);
  assert.deepEqual(describeConfigDraft(copy, b.state.snapshot).find(row => row.key === 'Game_name'),
    { key: 'Game_name', before: '旧名', current: '磁盘改名', proposed: '作者改名', raw: undefined });
  assert.deepEqual(JSON.parse(copyableConfigDraft(copy)).rawFields, { Description: '未完成;' });
  assert.equal(b.restoreCopy(copy.id), true); assert.equal(f.writes.length, 1); assert.equal(f.disk.text, advanced);
  assert.deepEqual(b.state.fieldDrafts, { Description: '未完成;' });
  assert.equal(b.state.pendingText, advanced.replace('磁盘改名', '作者改名'));
  b.editField('Description', '修正'); await b.saveRecovered();
  assert.equal(f.writes.at(-1).expectedRevision, hash(advanced)); assert.equal(f.writes.length, 2);
  assert.equal(f.disk.text, advanced.replace('磁盘改名', '作者改名') + 'Description:修正;\r\n');
  assert.equal((await f.reopen()).state.recoveries.length, 0);
});

test('concurrent drafts are independently recoverable and removing an older row cannot consume newer edits', async () => {
  const f = recoveryFixture(), a = await f.reopen(), b = await f.reopen();
  a.editField('Game_name', '甲'); b.editField('Game_name', '乙');
  const picker = await f.reopen(), staleA = picker.state.recoveries.find(row => row.fields.Game_name === '甲');
  assert.equal(picker.state.recoveries.length, 2);
  a.editField('Game_name', '甲的新输入'); picker.discardCopy(staleA.id);
  const after = await f.reopen(), candidates = after.state.recoveries;
  assert.deepEqual(candidates.map(row => row.fields.Game_name).sort(), ['乙','甲的新输入'].sort());
  after.restoreCopy(candidates[0].id); await after.load(true);
  const remaining = await f.reopen(); assert.equal(remaining.state.fieldDrafts.Game_name, candidates[1].fields.Game_name);
  assert.equal(f.writes.length, 0);
});

test('comparison and failed explicit discard retain the draft; successful discard persists across reopen', async () => {
  const f = recoveryFixture(), a = await f.reopen();
  f.disk.text = initial + 'AI:external;\r\n'; await a.setField('Description', ['尚未提交']);
  f.disk.offline = true; assert.equal(await a.load(true), false); assert.equal(f.entries.size, 1);
  f.disk.offline = false; assert.equal(await a.compareDisk(), true);
  const [copy] = a.state.recoveries; assert.match(copyableConfigDraft(copy), /尚未提交/);
  assert.equal(a.discardCopy(copy.id), true); assert.equal(f.entries.size, 0);
  assert.equal((await f.reopen()).state.recovered, false); assert.equal(f.disk.text, initial + 'AI:external;\r\n');
});

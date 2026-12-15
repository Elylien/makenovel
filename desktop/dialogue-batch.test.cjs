'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { DialogueBatch } = require('./dialogue-batch.cjs');

const hash = value => createHash('sha256').update(value).digest('hex');
const scope = { gameName: '渡口', workspaceId: hash('本机测试库') };
async function fixture(t) {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'mn-dialogue-batch-'));
  t.after(() => fs.rm(folder, { recursive: true, force: true }));
  const paths = ['game/scene/a.txt', 'game/scene/b.txt'];
  const disk = new Map(paths.map(p => [p, '灯在旧港。' + p]));
  const original = new Map(disk), prepared = [];
  let onWrite = () => {};
  const run = async (action, value) => {
    if (action === 'source') return { ...scope, revision: hash(disk.get(value.path)) };
    if (action === 'replace-preview') return { ...scope, query: '旧港', replacement: '南港', matches: paths.map(p => ({ path: p })) };
    if (action === 'replace-prepare') {
      const scenes = value.matches.map(({path}) => {
        const before = disk.get(path), after = before.replace('旧港', '南港');
        return { path, before, after, baseRevision: hash(before), proposedRevision: hash(after) };
      });
      prepared.push(...value.matches); return { scenes };
    }
    if (action === 'replace-write') {
      await onWrite(value);
      if (hash(disk.get(value.path)) !== value.expectedRevision) throw Object.assign(new Error('场景已变化'), { code: 'REVISION_CONFLICT' });
      disk.set(value.path, value.text);
      return { revision: hash(value.text) };
    }
    throw new Error('未预期操作 ' + action);
  };
  const open = () => new DialogueBatch(run, () => folder);
  const session = open();
  const apply = async (indices, extra) => {
    const {token} = await session.perform('replace-preview', scope);
    return session.perform('replace-apply', {...scope, token, indices, ...extra});
  };
  return { disk, paths, original, open, session, apply, prepared, writeHook(h) { onWrite = h; } };
}
test('reviewed selection alone is written and reopening the workbench can restore the exact source', async t => {
  const f = await fixture(t);
  const result = await f.apply([1], { matches: [{path:'forged'}], before:'forged', text: 'forged' });
  assert.equal(result.applied, 1); assert.equal(result.remaining, 1); assert.deepEqual(f.prepared, [{path:f.paths[1]}]);
  assert.equal(f.disk.get(f.paths[0]), f.original.get(f.paths[0]));
  const fresh = f.open();
  assert.equal((await fresh.perform('replace-history', scope)).batchId, result.batchId);
  const undone = await fresh.perform('replace-undo', {...scope, batchId:result.batchId});
  assert.equal(undone.applied, 1); assert.equal(undone.remaining, 0); assert.deepEqual(f.disk, f.original);
});
test('partial batch records the confirmed edit, preserves a concurrent change and rejects a stale undo identity', async t => {
  const f = await fixture(t);
  f.writeHook(value => { if (value.path === f.paths[1]) f.disk.set(value.path,'外部修改'); });
  const result = await f.apply([0,1]);
  assert.equal(result.applied, 1); assert.equal(result.remaining, 1); assert.match(result.issues[0],/b\.txt/);
  const fresh = f.open();
  await assert.rejects(fresh.perform('replace-undo', {...scope, batchId:'old'}), /已变化/);
  await fresh.perform('replace-undo', {...scope, batchId:result.batchId});
  assert.equal(f.disk.get(f.paths[1]), '外部修改'); assert.equal(f.disk.get(f.paths[0]), f.original.get(f.paths[0]));
});
test('undo restores independent scenes and retains conflicts for retry', async t => {
  const f = await fixture(t);
  const result = await f.apply([0,1]);
  const changed = f.disk.get(f.paths[0]); f.disk.set(f.paths[0], '新的手改');
  const fresh = f.open(); const undo = () => fresh.perform('replace-undo', {...scope,batchId:result.batchId});
  const partial = await undo();
  assert.equal(partial.applied, 1); assert.equal(partial.remaining, 1); assert.deepEqual(f.disk.get(f.paths[0]), '新的手改');
  f.disk.set(f.paths[0], changed); assert.equal((await undo()).remaining, 0); assert.deepEqual(f.disk, f.original);
});
test('write with a lost acknowledgement can be undone after restart', async t => {
  const f = await fixture(t);
  f.writeHook(value => { f.disk.set(value.path,value.text); throw new Error('写入回执中断'); });
  const result = await f.apply([1]); assert.equal(result.applied, 0); assert.equal(result.remaining, 1);
  f.writeHook(() => {}); const undo = await f.open().perform('replace-undo', {...scope,batchId:result.batchId});
  assert.equal(undo.applied, 1); assert.deepEqual(f.disk, f.original);
});
test('earlier batch becomes available after undo, invalid indices and other workspaces cannot apply a preview', async t => {
  const f = await fixture(t);
  await assert.rejects(f.apply([0,0]), /请选择/);
  await assert.rejects(f.apply([0], {workspaceId:hash('其他资料库')}), /重新预览/);
  const a = await f.apply([0]), b = await f.apply([1]);
  assert.notEqual(a.batchId, b.batchId);
  const undo = await f.open().perform('replace-undo', {...scope,batchId:b.batchId});
  assert.equal(undo.batchId, a.batchId);
  assert.equal((await f.open().perform('replace-history', {...scope,workspaceId:hash('其他资料库')})).remaining, 0);
});

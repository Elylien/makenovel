'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Worker } = require('node:worker_threads');
const drafts = require('./workbench-drafts.js');
const context = { workspaceId: 'a'.repeat(64), gameName: 'same', path: 'game/scene/start.txt', nodeId: 'line-1', kind: 'text' };
const revision = 'b'.repeat(64), nextRevision = 'c'.repeat(64);
function memory() { const data = new Map(); return { data, get length() { return data.size; }, key: index => [...data.keys()][index] ?? null, getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value), removeItem: key => data.delete(key) }; }

test('drafts survive a new store and retain an explicit empty string', () => {
  const storage = memory(), first = drafts.create(storage);
  assert.equal(first.put(context, revision, '中文草稿').ok, true);
  assert.equal(drafts.create(storage).read(context, revision).current.text, '中文草稿');
  first.put(context, revision, '');
  assert.equal(drafts.create(storage).read(context, revision).current.text, '');
});
test('workspace, project, scene, node and input kind are independently scoped', () => {
  const store = drafts.create(memory()); store.put(context, revision, 'original');
  for (const other of [{ workspaceId: 'd'.repeat(64) }, { gameName: 'other' }, { path: 'game/scene/other.txt' }, { nodeId: 'line-2' }, { kind: 'statement' }]) {
    assert.equal(store.read({ ...context, ...other }, revision).current, null);
    store.put({ ...context, ...other }, revision, 'other');
  }
  assert.equal(store.read(context, revision).current.text, 'original');
});
test('a new revision exposes old input only as a stale candidate and keeps both versions', () => {
  const store = drafts.create(memory()); store.put(context, revision, '旧稿');
  const changed = store.read(context, nextRevision); assert.equal(changed.current, null); assert.equal(changed.stale[0].text, '旧稿');
  store.put(context, nextRevision, '新稿');
  assert.equal(store.read(context, revision).current.text, '旧稿'); assert.equal(store.read(context, nextRevision).current.text, '新稿');
});
test('each write rereads the storage and keeps additions from another store', () => {
  const storage = memory(), first = drafts.create(storage), second = drafts.create(storage);
  first.read(context, revision); second.put({ ...context, nodeId: 'line-2' }, revision, 'second'); first.put(context, revision, 'first');
  assert.equal(second.read({ ...context, nodeId: 'line-2' }, revision).current.text, 'second'); assert.equal(second.read(context, revision).current.text, 'first');
});
test('consuming a proposal input removes only its exact token, not edits made after proposal creation', () => {
  const store = drafts.create(memory()); const before = store.put(context, revision, 'before').entry;
  store.put(context, revision, 'after'); assert.equal(store.consume([before]).removed, 0);
  const latest = store.read(context, revision).current; assert.equal(latest.text, 'after');
  assert.equal(store.consume([latest]).removed, 1); assert.equal(store.read(context, revision).current, null);
});
test('successful consumption leaves other nodes, kinds and revisions intact', () => {
  const store = drafts.create(memory()); const submitted = store.put(context, revision, 'sent').entry;
  store.put({ ...context, nodeId: 'line-2' }, revision, 'other'); store.put(context, nextRevision, 'newer'); store.put({ ...context, kind: 'statement' }, revision, 'say:保留;');
  store.consume([submitted]); assert.equal(store.read(context, revision).current, null);
  assert.equal(store.read(context, nextRevision).current.text, 'newer'); assert.equal(store.read({ ...context, nodeId: 'line-2' }, revision).current.text, 'other');
  assert.equal(store.read({ ...context, kind: 'statement' }, revision).current.text, 'say:保留;');
});
test('corrupt or unknown-version raw records remain byte-identical while new input remains in memory', () => {
  for (const raw of ['{broken', JSON.stringify({ schemaVersion: 99, entries: [] }), JSON.stringify({ schemaVersion: 1, entries: [{ text: 'missing scope' }] })]) {
    const storage = memory(); storage.setItem(drafts.key, raw); const store = drafts.create(storage);
    const result = store.put(context, revision, '保留当前输入'); assert.equal(result.ok, false); assert.equal(result.error.code, 'DRAFT_STORAGE_CORRUPT');
    assert.equal(storage.getItem(drafts.key), raw); assert.equal(store.read(context, revision).current.text, '保留当前输入');
  }
});
test('quota failures preserve persisted data and keep pending drafts across nodes until a later write succeeds', () => {
  const storage = memory(), store = drafts.create(storage); store.put(context, revision, 'saved');
  const original = storage.getItem(drafts.storageKey(context)), write = storage.setItem; storage.setItem = () => { throw new Error('quota'); };
  const newer = { ...context, nodeId: 'line-2' }; assert.equal(store.put(newer, revision, 'pending').ok, false);
  assert.equal(storage.getItem(drafts.storageKey(context)), original); assert.equal(store.read(newer, revision).current.text, 'pending');
  storage.setItem = write; store.put(context, revision, 'retry'); assert.equal(drafts.create(storage).read(newer, revision).current.text, 'pending');
});
test('capacity limits refuse a write without evicting existing entries or truncating current input', () => {
  const storage = memory(), store = drafts.create(storage, { maxEntries: 1, maxTextChars: 8 }); store.put(context, revision, 'saved');
  const raw = storage.getItem(drafts.storageKey(context)), other = { ...context, nodeId: 'line-2' };
  assert.equal(store.put(other, revision, '123456789').error.code, 'DRAFT_CAPACITY'); assert.equal(storage.getItem(drafts.storageKey(context)), raw);
  assert.equal(store.read(other, revision).current.text, '123456789'); assert.equal(store.read(context, revision).current.text, 'saved');
});
test('failed cleanup does not resurrect a consumed draft in the same window or remove a later edit', () => {
  const storage = memory(), store = drafts.create(storage); const submitted = store.put(context, revision, 'sent').entry;
  const write = storage.setItem; storage.setItem = () => { throw new Error('readonly'); };
  assert.equal(store.consume([submitted]).ok, false); assert.equal(store.read(context, revision).current, null);
  store.put(context, revision, 'later'); assert.equal(store.read(context, revision).current.text, 'later');
  storage.setItem = write; store.put({ ...context, nodeId: 'line-2' }, revision, 'retry'); assert.equal(drafts.create(storage).read(context, revision).current.text, 'later');
});
test('missing workspace identity never reads another scope or persists an unscoped draft', () => {
  const storage = memory(), store = drafts.create(storage); const invalid = { ...context, workspaceId: undefined };
  assert.equal(store.put(invalid, revision, 'not persisted').ok, false); assert.equal(store.read(invalid, revision).current, null);
  assert.equal(storage.data.size, 0);
});

test('interleaved stale reads from different project owners cannot overwrite either successful draft', () => {
  const storage = memory(), first = drafts.create(storage), second = drafts.create(storage);
  const other = { ...context, gameName: 'other' }, read = storage.getItem;
  let interleaved = false;
  storage.getItem = name => {
    const snapshot = read(name);
    if (name === drafts.key && !interleaved) {
      interleaved = true;
      assert.equal(second.put(other, revision, 'second owner').ok, true);
    }
    return snapshot;
  };
  assert.equal(first.put(context, revision, 'first owner').ok, true);
  const reopened = drafts.create(storage);
  assert.equal(reopened.read(context, revision).current.text, 'first owner');
  assert.equal(reopened.read(other, revision).current.text, 'second owner');
  assert.notEqual(drafts.storageKey(context), drafts.storageKey(other));
  assert.equal(storage.getItem(drafts.key), null);
});

function legacyEntry(overrides = {}) {
  return { ...context, revision, text: 'old input', baseSnippet: 'say:old;', updatedAt: 1, token: 'old-token', ...overrides };
}

test('legacy drafts migrate lazily by scene, preserve original bytes and do not resurrect consumed input', () => {
  const storage = memory(), other = { ...context, gameName: 'other' };
  const raw = '  ' + JSON.stringify({ schemaVersion: 1, futureMetadata: { keep: true }, entries: [legacyEntry(), legacyEntry({ ...other, text: 'other old input', token: 'other-token' })] }) + '\n';
  storage.setItem(drafts.key, raw);
  const store = drafts.create(storage);
  assert.equal(store.read(context, revision).current.text, 'old input'); assert.equal(storage.length, 1);
  const old = store.read(context, revision).current;
  assert.equal(store.consume([old]).ok, true);
  assert.deepEqual(JSON.parse(storage.getItem(drafts.storageKey(context))).entries, []);
  const reopened = drafts.create(storage);
  assert.equal(reopened.read(context, revision).current, null);
  assert.equal(reopened.read(other, revision).current.text, 'other old input');
  assert.equal(reopened.put(other, nextRevision, 'other new revision').ok, true);
  assert.equal(reopened.read(other, revision).current.text, 'other old input');
  assert.equal(storage.getItem(drafts.key), raw);
});

test('interleaved migration of different owners never rewrites the shared legacy source', () => {
  const storage = memory(), other = { ...context, gameName: 'other' };
  const raw = JSON.stringify({ schemaVersion: 1, entries: [legacyEntry(), legacyEntry({ ...other, token: 'other-token' })] });
  storage.setItem(drafts.key, raw);
  const first = drafts.create(storage), second = drafts.create(storage), read = storage.getItem;
  let once = false;
  storage.getItem = name => {
    const snapshot = read(name);
    if (name === drafts.key && !once) { once = true; assert.equal(second.put(other, revision, 'other changed').ok, true); }
    return snapshot;
  };
  assert.equal(first.put(context, revision, 'first changed').ok, true);
  assert.equal(drafts.create(storage).read(context, revision).current.text, 'first changed');
  assert.equal(drafts.create(storage).read(other, revision).current.text, 'other changed');
  assert.equal(storage.getItem(drafts.key), raw);
});

test('unknown scoped records remain unchanged and fail closed without persisting new input', () => {
  for (const raw of ['{broken', JSON.stringify({ schemaVersion: 99, scope: [], entries: [] }), JSON.stringify({ schemaVersion: 2, scope: [context.workspaceId, context.gameName, context.path], entries: [], futureField: true })]) {
    const storage = memory(); storage.setItem(drafts.storageKey(context), raw);
    const store = drafts.create(storage), result = store.put(context, revision, 'still here');
    assert.equal(result.ok, false); assert.equal(result.error.code, 'DRAFT_STORAGE_CORRUPT');
    assert.equal(storage.getItem(drafts.storageKey(context)), raw);
    assert.equal(store.read(context, revision).current.text, 'still here');
    assert.equal(store.read(context, revision).localOnly, true);
  }
});

test('entry and character budgets remain global across independent scene keys and legacy records', () => {
  const storage = memory(), other = { ...context, gameName: 'other' };
  storage.setItem(drafts.key, JSON.stringify({ schemaVersion: 1, entries: [legacyEntry()] }));
  const store = drafts.create(storage, { maxEntries: 1 });
  assert.equal(store.put(other, revision, 'new project').error.code, 'DRAFT_CAPACITY');
  assert.equal(storage.getItem(drafts.storageKey(other)), null);
  assert.equal(store.read(context, revision).current.text, 'old input');
  assert.equal(store.read(other, revision).current.text, 'new project');
  const bytes = memory(), bounded = drafts.create(bytes, { maxChars: 900, token: () => 'fixed', clock: () => 1 });
  assert.equal(bounded.put(context, revision, 'a'.repeat(400)).ok, true);
  const before = bytes.getItem(drafts.storageKey(context));
  assert.equal(bounded.put(other, revision, 'b'.repeat(400)).error.code, 'DRAFT_CAPACITY');
  assert.equal(bytes.getItem(drafts.storageKey(context)), before);
  assert.equal(bytes.getItem(drafts.storageKey(other)), null);
});

test('failed legacy migration keeps the exact old source and retries pending input on the next successful write', () => {
  const storage = memory(), raw = JSON.stringify({ schemaVersion: 1, entries: [legacyEntry()] });
  storage.setItem(drafts.key, raw);
  const write = storage.setItem; storage.setItem = () => { throw Error('quota'); };
  const store = drafts.create(storage);
  assert.equal(store.put(context, revision, 'new pending').ok, false);
  assert.equal(store.read(context, revision).current.text, 'new pending');
  assert.equal(storage.getItem(drafts.key), raw);
  storage.setItem = write;
  assert.equal(store.put({ ...context, nodeId: 'second' }, revision, 'second').ok, true);
  assert.equal(drafts.create(storage).read(context, revision).current.text, 'new pending');
  assert.equal(storage.getItem(drafts.key), raw);
});

test('missing storage enumeration reports unavailable instead of silently losing scoped persisted data', () => {
  const storage = { getItem: () => null, setItem: () => { throw Error('must not write'); } };
  const store = drafts.create(storage), result = store.put(context, revision, 'local only');
  assert.equal(result.error.code, 'DRAFT_STORAGE_UNAVAILABLE');
  assert.equal(store.read(context, revision).current.text, 'local only');
});

// Real concurrent JS realms share synchronous, atomic-per-key storage operations.
// File publication models localStorage atomic setItem; barriers force both owners
// to reach the same read/publication point. No browser, service or user data is used.
async function concurrentOwners(contexts, { maxEntries = 256, publicationBarrier = false } = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'makenovel-draft-concurrency-'));
  const synchronization = new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT * 3);
  const workerSource = `
    const fs = require('node:fs'), path = require('node:path'), { createHash } = require('node:crypto');
    const { workerData: d, parentPort } = require('node:worker_threads');
    const drafts = require(d.module), state = new Int32Array(d.synchronization);
    const file = key => path.join(d.directory, createHash('sha256').update(key).digest('hex') + '.json');
    const names = () => fs.readdirSync(d.directory).filter(name => name.endsWith('.json')).sort();
    function record(name) { try { return JSON.parse(fs.readFileSync(name, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } }
    function meet(index) {
      Atomics.add(state, index, 1); Atomics.notify(state, index);
      while (Atomics.load(state, index) < 2) if (Atomics.wait(state, index, 1, 5000) === 'timed-out') throw Error('concurrency barrier timed out');
    }
    let readOnce = false, writeOnce = false;
    const storage = {
      get length() { return names().length; },
      key(index) { const name = names()[index]; return name ? record(path.join(d.directory, name))?.key ?? null : null; },
      getItem(key) { const value = record(file(key))?.value ?? null; if (key === drafts.key && !readOnce) { readOnce = true; meet(0); } return value; },
      setItem(key, value) {
        const target = file(key), temporary = target + '.' + d.index + '.tmp';
        // Both owners must pass their final capacity check before either key
        // becomes visible. Otherwise one can reject early and skip the barrier.
        const firstPublication = d.publicationBarrier && !writeOnce;
        if (firstPublication) { writeOnce = true; meet(1); }
        fs.writeFileSync(temporary, JSON.stringify({ key, value })); fs.renameSync(temporary, target);
        if (firstPublication) meet(2);
      },
      removeItem(key) { try { fs.unlinkSync(file(key)); } catch(e) { if(e.code !== 'ENOENT') throw e; } },
    };
    const store = drafts.create(storage, { maxEntries: d.maxEntries });
    const result = store.put(d.context, d.revision, 'owner-' + d.index);
    parentPort.postMessage({ result, retained: store.read(d.context, d.revision).current?.text });
  `;
  try {
    const results = await Promise.all(contexts.map((owner, index) => new Promise((resolve, reject) => {
      let message;
      const worker = new Worker(workerSource, { eval: true, workerData: { module: require.resolve('./workbench-drafts.js'), directory, synchronization, index, context: owner, revision, maxEntries, publicationBarrier } });
      worker.on('message', value => { message = value; }); worker.on('error', reject);
      worker.on('exit', code => code === 0 ? resolve(message) : reject(Error('worker exit ' + code)));
    })));
    const storage = memory();
    for (const name of fs.readdirSync(directory).filter(name => name.endsWith('.json'))) {
      const record = JSON.parse(fs.readFileSync(path.join(directory, name), 'utf8')); storage.setItem(record.key, record.value);
    }
    return { results, storage };
  } finally { fs.rmSync(directory, { recursive: true, force: true }); }
}

test('real parallel owners preserve drafts across projects and across scenes after both workers exit', { timeout: 20000 }, async () => {
  for (const other of [{ ...context, gameName: 'other' }, { ...context, path: 'game/scene/other.txt' }]) {
    const { results, storage } = await concurrentOwners([context, other], { publicationBarrier: true });
    assert.deepEqual(results.map(value => value.result.ok), [true, true]);
    const reopened = drafts.create(storage);
    assert.equal(reopened.read(context, revision).current.text, 'owner-0');
    assert.equal(reopened.read(other, revision).current.text, 'owner-1');
  }
});

test('real simultaneous capacity claims roll back only the claiming owner and retain rejected input locally', { timeout: 20000 }, async () => {
  const other = { ...context, gameName: 'other' };
  const { results, storage } = await concurrentOwners([context, other], { maxEntries: 1, publicationBarrier: true });
  const persisted = [...storage.data.values()].flatMap(raw => JSON.parse(raw).entries);
  assert.ok(persisted.length <= 1);
  assert.ok(results.some(value => !value.result.ok));
  results.forEach((value, index) => {
    assert.equal(value.retained, 'owner-' + index);
    if (!value.result.ok) assert.equal(value.result.error.code, 'DRAFT_CAPACITY');
    else assert.ok(persisted.some(item => item.token === value.result.entry.token));
  });
});

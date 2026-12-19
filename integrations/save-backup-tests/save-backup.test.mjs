import assert from 'node:assert/strict';
import { test } from 'node:test';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';

const { captureSaveBackup, captureVersionBackup, preserveBeforeInitialization, verifySaveBackup, ownsSaveBackupKey, listLocalSaveCopies, readLocalSaveCopy, newBeforeRestoreKey } =
  await import(pathToFileURL(path.join(process.env.SAVE_BACKUP_TEST_BUNDLE, 'saveBackup.mjs')));
const scope = { projectId: 'e6bc04c4-3203-4b01-a217-5a71e9b5e7cd', legacyGameKey: 'makenovel-test', legacyGameName: '测试游戏' };
const namespace = `makenovel-v1:${scope.projectId}:${'a'.repeat(64)}`;
const older = `makenovel-v1:${scope.projectId}:${'b'.repeat(64)}`;
const foreign = `makenovel-v1:81d40bd2-2d2e-43f1-bd3f-dc3bf0ebfe44:${'a'.repeat(64)}`;

class Storage {
  constructor(entries = []) { this.data = new Map(structuredClone(entries)); this.writes = []; }
  async keys() { return [...this.data.keys()]; }
  async getItem(key) { return structuredClone(this.data.has(key) ? this.data.get(key) : null); }
  async setItem(key, value) { this.writes.push(key); this.data.set(key, structuredClone(value)); return value; }
}

test('current-version export never reads damaged history, other editions, old keys or other works', async () => {
  const keys = ['', '-saves0', '-saves1', '-saves-fast', '-favorites', '-flowchart', '-flowchart-main-a'].map(k => namespace + k);
  const storage = new Storage([
    ...keys.map(key => [key, { value: key }]),
    [newBeforeRestoreKey(scope.projectId), { corrupt: true }],
    [older, 'older'], [scope.legacyGameKey, 'legacy'], [foreign, 'other project'],
  ]);
  const before = structuredClone(storage.data);
  await assert.rejects(captureSaveBackup(storage, scope), /副本身份无效/);
  const read = storage.getItem.bind(storage), reads = [];
  storage.getItem = key => { reads.push(key); return read(key); };
  const archive = await captureVersionBackup(storage, scope, 'a'.repeat(64));
  await verifySaveBackup(JSON.parse(JSON.stringify(archive)), scope);
  assert.equal(archive.payload.schemaVersion, 1);
  assert.equal(archive.payload.reason, 'manual-export');
  assert.deepEqual(archive.payload.preserved, []);
  assert.deepEqual(archive.payload.records.map(r => r.key), keys.sort());
  assert.deepEqual(reads, [...keys, ...keys]);
  assert.deepEqual(storage.data, before);
  assert.deepEqual(storage.writes, []);
});

test('current-version export refuses missing root, unknown records and stale versions without dropping data', async () => {
  const storage = new Storage([[older, {}], [namespace + '-saves1', null]]);
  const capture = (hash = 'a'.repeat(64)) => captureVersionBackup(storage, scope, hash);
  await assert.rejects(capture('invalid'), /已验证/);
  await assert.rejects(capture(), /当前版本/);
  await assert.rejects(capture('d'.repeat(64)), /当前版本/);
  storage.data.set(namespace, {});
  for (const key of ['-saves201', '-saves00', '-future']) {
    storage.data.set(namespace + key, {});
    await assert.rejects(capture(), /未知记录/);
    storage.data.delete(namespace + key);
  }
  assert.equal(storage.writes.length, 0);
});

test('current-version export verifies both current records and the final key set', async () => {
  for (const change of ['value', 'key', 'unrelated']) {
    const storage = new Storage([[namespace, {}]]);
    const read = storage.getItem.bind(storage);
    storage.getItem = async key => {
      const value = await read(key);
      storage.data.set(change === 'key' ? namespace + '-saves1' : change === 'value' ? namespace : older, { updated: true });
      return value;
    };
    const result = captureVersionBackup(storage, scope, 'a'.repeat(64));
    if (change === 'unrelated') await verifySaveBackup(await result, scope);
    else await assert.rejects(result, /正在变化/);
    assert.deepEqual(storage.writes, []);
  }
});

test('on-demand local copy list has only verified, nonempty current-version before-images and no payloads', async () => {
  const hash = 'a'.repeat(64);
  const local = (i) => `makenovel-backup-v1:${scope.projectId}:6fa2ced5-b69d-42c9-b9d5-52da59b0f60${i}`;
  const snapshot = (entries) => captureSaveBackup(new Storage(entries), scope, 'before-initialization');
  const first = await snapshot([[namespace, 1], [namespace + '-saves1', 'private A'], [namespace + '-saves-fast', 'fast']]);
  const second = await snapshot([[namespace, 2]]);
  first.payload.createdAt = '2026-01-01T00:00:00.000Z'; resign(first);
  second.payload.createdAt = '2026-02-01T00:00:00.000Z'; resign(second);
  const corrupt = structuredClone(first); corrupt.payload.createdAt = '2027-01-01T00:00:00.000Z';
  const storage = new Storage([
    [local(1), first], [local(2), second], [local(3), corrupt], [local(4), await snapshot([])],
    [local(5), await snapshot([[older, 1]])], [local(6), await snapshot([[older, 1], [namespace, 2]])],
    [local(7), await captureSaveBackup(new Storage([[namespace, 1]]), scope)],
    [local(8).replace(scope.projectId, foreign.slice(13, 49)), first],
    [local(9) + 'suffix', first], ['unrelated', first],
  ]);
  const { items, unreadable } = await listLocalSaveCopies(storage, scope, hash);
  assert.equal(unreadable, 1);
  assert.deepEqual(items.map(item => [item.key, item.records, item.saves]), [[local(2), 1, 0], [local(1), 3, 2]]);
  assert.doesNotMatch(JSON.stringify(items), /private A/);
  assert.deepEqual(await readLocalSaveCopy(storage, scope, hash, items[1]), first);
  await assert.rejects(readLocalSaveCopy(storage, scope, 'b'.repeat(64), items[1]), /版本/);
  await assert.rejects(readLocalSaveCopy(storage, scope, hash, { ...items[1], key:'unrelated' }), /不属于/);
  storage.data.set(local(1), second);
  await assert.rejects(readLocalSaveCopy(storage, scope, hash, items[1]), /变化/);
  const controller = new AbortController(); controller.abort();
  await assert.rejects(listLocalSaveCopies(storage, scope, hash, controller.signal), {name:'AbortError'});
  assert.deepEqual(storage.writes, []);
});

test('a before-restore point stands out from automatic copies, skips cleared slots and remains a valid v1 archive', async () => {
  const key = newBeforeRestoreKey(scope.projectId);
  const store = new Storage([[namespace, 1], [namespace + '-saves1', null],
    [namespace + '-saves-fast', { nowStageState: { showText: '续玩\n位置' }, unneeded: 'sensitive' }]]);
  const snapshot = await captureSaveBackup(store, scope, 'before-initialization');
  await store.setItem(key, snapshot);
  store.data.set(namespace, 2);
  await preserveBeforeInitialization(store, scope);
  const { items } = await listLocalSaveCopies(store, scope, 'a'.repeat(64));
  assert.deepEqual(items.map(({ beforeRestore, saves, progress }) => [beforeRestore, saves, progress]),
    [[true, 1, '续玩 位置'], [false, 1, '续玩 位置']]);
  assert.doesNotMatch(JSON.stringify(items), /sensitive/);
  const backup = await verifySaveBackup(await captureSaveBackup(store, scope), scope);
  assert.equal(backup.payload.preserved.length, 2);
  assert.equal(backup.payload.schemaVersion, 1);
});
const canonical = (value) => Array.isArray(value) ? `[${value.map(canonical).join(',')}]` :
  value !== null && typeof value === 'object' ? `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}` : JSON.stringify(value);
function resign(archive) {
  archive.checksum.value = createHash('sha256').update(canonical(archive.payload)).digest('hex');
  return archive;
}
async function simple() { return captureSaveBackup(new Storage([[scope.legacyGameKey, { schema: 'legacy' }]]), scope); }

test('download budget counts UTF-8 bytes of the whole JSON file, including the checksum envelope', async () => {
  const limited = await import(pathToFileURL(path.join(process.env.SAVE_BACKUP_TEST_BUNDLE, 'smallFileLimit.mjs')));
  const storage = new Storage([[namespace, { globalGameVar: { chapter: '' } }]]);
  const sample = await limited.captureSaveBackup(storage, scope);
  const available = 4096 - Buffer.byteLength(JSON.stringify(sample));
  const data = storage.data.get(namespace);
  data.globalGameVar.chapter = '雨'.repeat(Math.floor(available / 3)) + 'a'.repeat(available % 3);
  const exact = await limited.captureSaveBackup(storage, scope);
  assert.equal(new Blob([JSON.stringify(exact)]).size, 4096);
  await verifySaveBackup(exact, scope);
  storage.data.set(older, {});
  await assert.rejects(limited.captureSaveBackup(storage, scope), /备份文件超过/);
  const current = await limited.captureVersionBackup(storage, scope, 'a'.repeat(64));
  assert.equal(new Blob([JSON.stringify(current)]).size, 4096);
  storage.data.delete(older);
  data.globalGameVar.chapter += 'a';
  await assert.rejects(limited.captureVersionBackup(storage, scope, 'a'.repeat(64)), /备份文件超过/);
  await assert.rejects(limited.captureSaveBackup(storage, scope), /备份文件超过/);
  await assert.rejects(limited.captureSaveBackup(storage, scope, 'before-initialization'), /备份文件超过/);
  assert.equal(storage.writes.length, 0);
  const key = await limited.preserveBeforeInitialization(storage, scope);
  const local = await storage.getItem(key);
  assert.ok(new Blob([JSON.stringify(local)]).size > 4096);
  await limited.verifySaveBackup(local, scope, true);
});

test('captures user globals/read/options, every numbered slot, fast, progress and all flowchart snapshots', async () => {
  const keys = [scope.legacyGameKey, `${scope.legacyGameKey}-saves0`, `${scope.legacyGameKey}-saves200`,
    `${scope.legacyGameKey}-saves900`, `${scope.legacyGameKey}-saves-fast`, `${scope.legacyGameKey}-flowchart`,
    `${scope.legacyGameKey}-flowchart-main-node`, `FastSaveKey-${scope.legacyGameName}-${scope.legacyGameKey}`,
    `FastSaveActive-${scope.legacyGameName}-${scope.legacyGameKey}`];
  const user = { globalGameVar: { route: 'a' }, readHistory: { chapter: ['line'] }, optionData: { speed: 5 }, appreciationData: { cg: ['cg.png'] } };
  const storage = new Storage(keys.map((key, i) => [key, i === 0 ? user : { slot: i }]));
  const original = structuredClone(storage.data);
  const archive = await captureSaveBackup(storage, scope);
  assert.deepEqual(archive.payload.records.map(r => r.key), keys.sort());
  assert.deepEqual(storage.data, original);
  assert.deepEqual(storage.writes, []);
  assert.ok(JSON.stringify(archive).includes('readHistory'));
  await verifySaveBackup(JSON.parse(JSON.stringify(archive)), scope);
});

test('captures same project across manifests and excludes all foreign project keys', async () => {
  const storage = new Storage([[namespace, {}], [`${namespace}-saves2`, {}], [`${older}-flowchart-main-x`, {}], [foreign, {}], [`${foreign}-saves2`, {}]]);
  const archive = await captureSaveBackup(storage, scope);
  assert.deepEqual(archive.payload.records.map(r => r.key), [`${namespace}-saves2`, namespace, `${older}-flowchart-main-x`].sort());
});

test('favorites are preserved across project revisions without including foreign or prefix-neighbor data', async () => {
  const keys = [`${namespace}-favorites`, `${older}-favorites`];
  const storage = new Storage([
    [keys[0], { schemaVersion: 1, entries: [{ text: 'Keep my snapshot' }] }],
    [keys[1], 'damaged old favorites must still be backed up'],
    [`${foreign}-favorites`, { private: true }], [`${namespace}-favorites-other`, { unrelated: true }],
  ]);
  const before = structuredClone(storage.data);
  const archive = await captureSaveBackup(storage, scope);
  assert.deepEqual(archive.payload.records.map(record => record.key), keys.sort());
  await verifySaveBackup(JSON.parse(JSON.stringify(archive)), scope);
  assert.deepEqual(storage.data, before); assert.deepEqual(storage.writes, []);
  assert.equal(ownsSaveBackupKey(`${foreign}-favorites`, scope), false);
  assert.equal(ownsSaveBackupKey(`${namespace}-favorites-other`, scope), false);
});

test('anchored key matching excludes prefix neighbors, malformed hashes, unrelated settings and backup keys', () => {
  for (const key of ['makenovel-test-other', 'makenovel-test-saves2-extra', 'makenovel-test-saves-fast-other',
    'makenovel-test-savesNaN', 'makenovel-test-flowchart', `${namespace}0`, `${namespace}x-saves0`,
    `makenovel-v1:${scope.projectId}:${'A'.repeat(64)}`, `makenovel-v1:${scope.projectId}:a-saves0`,
    `makenovel-unverified-v1:${'c'.repeat(64)}`, `makenovel-backup-v1:${scope.projectId}:anything`]) {
    assert.equal(ownsSaveBackupKey(key, scope), key === 'makenovel-test-flowchart', key);
  }
});

test('unsealed scope captures legacy only and normalizes undefined optional fields for JSON export', async () => {
  const unsealed = { projectId: undefined, legacyGameKey: scope.legacyGameKey, legacyGameName: undefined };
  const archive = await captureSaveBackup(new Storage([[scope.legacyGameKey, null], [namespace, {}]]), unsealed);
  assert.deepEqual(archive.payload.scope, { legacyGameKey: scope.legacyGameKey });
  assert.equal(archive.payload.records.length, 1);
  await verifySaveBackup(JSON.parse(JSON.stringify(archive)), unsealed);
});

test('unsealed backup includes its derived isolated settings key without unverified save slots or foreign settings', async () => {
  const unsealed = { legacyGameKey: scope.legacyGameKey };
  const settingsKey = `makenovel-unverified-v1:${createHash('sha256').update(scope.legacyGameKey).digest('hex')}`;
  const otherKey = `makenovel-unverified-v1:${createHash('sha256').update('other-game').digest('hex')}`;
  const storage = new Storage([[settingsKey, { optionData: { volume: 17 }, unknownField: 'preserve me' }],
    [`${settingsKey}-saves0`, { shouldNotExist: true }], [otherKey, { privateSettings: true }]]);
  const before = structuredClone(storage.data);
  const archive = await captureSaveBackup(storage, unsealed);
  assert.deepEqual(archive.payload.records.map(record => record.key), [settingsKey]);
  assert.ok(JSON.stringify(archive).includes('preserve me'));
  await verifySaveBackup(JSON.parse(JSON.stringify(archive)), unsealed);
  assert.deepEqual(storage.data, before); assert.deepEqual(storage.writes, []);
});

test('isolated settings from another legacy key or a derived slot cannot pass recomputed-checksum validation', async () => {
  const settingsKey = `makenovel-unverified-v1:${createHash('sha256').update(scope.legacyGameKey).digest('hex')}`;
  const foreignKey = `makenovel-unverified-v1:${createHash('sha256').update('another-game').digest('hex')}`;
  for (const injectedKey of [foreignKey, `${settingsKey}-saves-fast`, `${settingsKey}-flowchart`]) {
    const archive = await captureSaveBackup(new Storage([[settingsKey, { volume: 10 }]]), scope);
    archive.payload.records[0].key = injectedKey;
    await assert.rejects(verifySaveBackup(resign(archive), scope), /其他作品/);
  }
});

test('sealed startup preserves original unverified settings before initialization without normalizing their value', async () => {
  const settingsKey = `makenovel-unverified-v1:${createHash('sha256').update(scope.legacyGameKey).digest('hex')}`;
  const storage = new Storage([[settingsKey, 'opaque damaged settings']]);
  const key = await preserveBeforeInitialization(storage, scope);
  const archive = await verifySaveBackup(storage.data.get(key), scope);
  assert.deepEqual(archive.payload.records, [{ key: settingsKey, value: { type: 'string', value: 'opaque damaged settings' } }]);
  assert.equal(storage.data.get(settingsKey), 'opaque damaged settings');
  assert.deepEqual(storage.writes, [key]);
});

test('unknown schema, damaged player primitives and null keys are copied without interpretation', async () => {
  const storage = new Storage([[scope.legacyGameKey, 'broken json {'], [`${scope.legacyGameKey}-saves0`, null],
    [`${scope.legacyGameKey}-saves1`, { protocol: 982, opaque: ['unknown', false, 123] }]]);
  const archive = await captureSaveBackup(storage, scope);
  assert.deepEqual(archive.payload.records.find(r => r.key === scope.legacyGameKey).value, { type: 'string', value: 'broken json {' });
  assert.equal(archive.payload.records.find(r => r.key.endsWith('saves0')).value.type, 'null');
  await verifySaveBackup(archive, scope);
});

test('lossless tags retain undefined, holes, exceptional numbers, bigint, Date, binary, Blob, Map and Set', async () => {
  const sparse = Array(3); sparse[2] = undefined;
  const archive = await captureSaveBackup(new Storage([[scope.legacyGameKey, {
    sparse, missing: undefined, values: [-0, NaN, Infinity, -Infinity, 1n], date: new Date('2020-01-01T00:00:00Z'),
    binary: new Uint16Array([1, 256]), blob: new Blob(['abc'], { type: 'text/plain' }), map: new Map([['x', 1]]), set: new Set([2]),
  }]]), scope);
  const fields = new Map(archive.payload.records[0].value.entries);
  assert.deepEqual(fields.get('sparse'), { type: 'array', length: 3, entries: [[2, { type: 'undefined' }]] });
  assert.equal(fields.get('missing').type, 'undefined');
  assert.deepEqual(fields.get('values').entries.map(pair => pair[1].value), ['-0', 'NaN', 'Infinity', '-Infinity', '1']);
  assert.equal(fields.get('binary').kind, 'Uint16Array');
  assert.equal(fields.get('blob').base64, 'YWJj');
  assert.equal(fields.get('date').value, '2020-01-01T00:00:00.000Z');
  await verifySaveBackup(JSON.parse(JSON.stringify(archive)), scope);
});

test('prototype-shaped fields remain inert pairs without polluting objects', async () => {
  const value = JSON.parse('{"__proto__":{"polluted":true},"constructor":"raw"}');
  const archive = await captureSaveBackup(new Storage([[scope.legacyGameKey, value]]), scope);
  assert.equal(archive.payload.records[0].value.entries[0][0], '__proto__');
  await verifySaveBackup(archive, scope);
  assert.equal({}.polluted, undefined);
});

test('preinitialization appends and readback verifies a copy, preserving every original byte-shaped value', async () => {
  const storage = new Storage([[scope.legacyGameKey, { missingField: true }], [`${older}-saves1`, 'opaque old slot']]);
  const original = structuredClone(storage.data);
  const key = await preserveBeforeInitialization(storage, scope);
  assert.ok(key.startsWith(`makenovel-backup-v1:${scope.projectId}:`));
  assert.deepEqual(storage.writes, [key]);
  for (const [key, value] of original) assert.deepEqual(storage.data.get(key), value);
  const saved = await verifySaveBackup(storage.data.get(key), scope);
  assert.equal(saved.payload.reason, 'before-initialization');
  assert.equal(saved.payload.preserved.length, 0);
});

test('preinitialization skips empty namespace without writing any marker', async () => {
  const storage = new Storage([[foreign, { unrelated: true }]]);
  assert.equal(await preserveBeforeInitialization(storage, scope), null);
  assert.deepEqual(storage.writes, []);
});

test('manual export includes immutable copies after live user data was normalized', async () => {
  const storage = new Storage([[scope.legacyGameKey, { original: 'legacy' }]]);
  const key = await preserveBeforeInitialization(storage, scope);
  const copy = structuredClone(storage.data.get(key));
  storage.data.set(scope.legacyGameKey, { normalized: true });
  const archive = await captureSaveBackup(storage, scope);
  assert.equal(archive.payload.preserved[0].key, key);
  assert.deepEqual(archive.payload.preserved[0].archive, copy);
  assert.equal(archive.payload.preserved[0].archive.payload.preserved.length, 0);
  assert.ok(JSON.stringify(archive).includes('original'));
  await verifySaveBackup(JSON.parse(JSON.stringify(archive)), scope);
});

test('multiple startups append separate snapshots and never overwrite or recursively embed prior copies', async () => {
  const storage = new Storage([[scope.legacyGameKey, 1]]);
  const first = await preserveBeforeInitialization(storage, scope);
  storage.data.set(scope.legacyGameKey, 2);
  const second = await preserveBeforeInitialization(storage, scope);
  assert.notEqual(first, second);
  assert.equal(storage.data.get(first).payload.records[0].value.value, '1');
  assert.equal(storage.data.get(second).payload.records[0].value.value, '2');
  const archive = await captureSaveBackup(storage, scope);
  assert.equal(archive.payload.preserved.length, 2);
  assert.ok(archive.payload.preserved.every(p => p.archive.payload.preserved.length === 0));
});

test('unchanged startup reuses a verified snapshot without repeatedly consuming quota', async () => {
  const storage = new Storage([[scope.legacyGameKey, { unchanged: true }]]);
  const first = await preserveBeforeInitialization(storage, scope);
  assert.equal(await preserveBeforeInitialization(storage, scope), first);
  assert.deepEqual(storage.writes, [first]);
});

test('sealed project export retains an earlier unsealed backup for the same legacy key', async () => {
  const storage = new Storage([[scope.legacyGameKey, { unsealedOriginal: true }]]);
  const unsealed = { legacyGameKey: scope.legacyGameKey };
  const key = await preserveBeforeInitialization(storage, unsealed);
  storage.data.set(scope.legacyGameKey, { changedLater: true });
  const archive = await captureSaveBackup(storage, scope);
  assert.equal(archive.payload.preserved[0].key, key);
  assert.equal(archive.payload.preserved[0].archive.payload.scope.projectId, undefined);
  await verifySaveBackup(JSON.parse(JSON.stringify(archive)), scope);
});

test('same project retained copies survive a changed game name or legacy key', async () => {
  const oldScope = { ...scope, legacyGameName: '原来的标题', legacyGameKey: 'original-key' };
  const storage = new Storage([[oldScope.legacyGameKey, 1]]);
  const key = await preserveBeforeInitialization(storage, oldScope);
  const archive = await captureSaveBackup(storage, scope);
  assert.equal(archive.payload.records.length, 0);
  assert.equal(archive.payload.preserved[0].key, key);
  await verifySaveBackup(archive, scope);
});

test('foreign retained backup cannot be smuggled under the current project backup prefix', async () => {
  const foreignScope = { ...scope, projectId: '81d40bd2-2d2e-43f1-bd3f-dc3bf0ebfe44' };
  const storage = new Storage([[scope.legacyGameKey, 1]]);
  const key = await preserveBeforeInitialization(storage, scope);
  const archive = await captureSaveBackup(new Storage([[foreign, 2]]), foreignScope, 'before-initialization');
  storage.data.set(key, archive);
  await assert.rejects(captureSaveBackup(storage, scope), /副本身份无效/);
});

test('invalid previous retained copy is not replaced and does not prevent a new startup copy', async () => {
  const storage = new Storage([[scope.legacyGameKey, 1]]);
  const first = await preserveBeforeInitialization(storage, scope);
  storage.data.get(first).checksum.value = '0'.repeat(64);
  const second = await preserveBeforeInitialization(storage, scope);
  assert.notEqual(first, second);
  assert.equal(storage.data.get(first).checksum.value, '0'.repeat(64));
  await verifySaveBackup(storage.data.get(second), scope);
});

test('quota failure prevents successful initialization result and leaves original data untouched', async () => {
  const storage = new Storage([[scope.legacyGameKey, { old: true }]]);
  const original = structuredClone(storage.data);
  storage.setItem = async () => { throw new Error('QuotaExceededError'); };
  await assert.rejects(preserveBeforeInitialization(storage, scope), /QuotaExceeded/);
  assert.deepEqual(storage.data, original);
});

test('readback truncation rejects the initialization boundary without deleting the failed copy', async () => {
  const storage = new Storage([[scope.legacyGameKey, { old: true }]]);
  storage.setItem = async (key) => { storage.data.set(key, { truncated: true }); };
  await assert.rejects(preserveBeforeInitialization(storage, scope), /不是受支持/);
  assert.deepEqual(storage.data.get(scope.legacyGameKey), { old: true });
  assert.equal(storage.data.size, 2);
});

test('read errors fail closed before any backup writes', async () => {
  const storage = new Storage([[scope.legacyGameKey, 1]]);
  storage.getItem = async () => { throw new Error('database unavailable'); };
  await assert.rejects(preserveBeforeInitialization(storage, scope), /database unavailable/);
  assert.deepEqual(storage.writes, []);
});

test('concurrent key insertion rejects partial namespace export', async () => {
  const storage = new Storage([[scope.legacyGameKey, 1]]);
  let count = 0;
  storage.keys = async () => { if (++count > 1) storage.data.set(`${scope.legacyGameKey}-saves1`, 2); return [...storage.data.keys()]; };
  await assert.rejects(captureSaveBackup(storage, scope), /正在变化/);
});

test('concurrent value change rejects a torn observed snapshot', async () => {
  const storage = new Storage([[scope.legacyGameKey, 1]]);
  let count = 0;
  storage.getItem = async () => ++count;
  await assert.rejects(captureSaveBackup(storage, scope), /正在变化/);
});

for (const change of ['new slot', 'deleted null slot']) {
  test(`export catches a ${change} during the final value reads`, async () => {
    const slot = `${namespace}-saves1`;
    const entries = [[namespace, { globalGameVar: { chapter: 4 } }]];
    if (change === 'deleted null slot') entries.push([slot, null]);
    const storage = new Storage(entries);
    const read = storage.getItem.bind(storage);
    let calls = 0;
    storage.getItem = async key => {
      if (++calls === entries.length + 1) {
        if (change === 'new slot') storage.data.set(slot, { sceneName: '夜班.txt' });
        else storage.data.delete(slot);
      }
      return read(key);
    };
    await assert.rejects(captureSaveBackup(storage, scope), /正在变化/);
    const retry = await captureSaveBackup(storage, scope);
    assert.deepEqual(retry.payload.records.map(record => record.key), change === 'new slot' ? [namespace, slot] : [namespace]);
    assert.deepEqual(storage.writes, []);
  });
}

test('unsupported cyclic data fails rather than silently dropping it', async () => {
  const cycle = {}; cycle.self = cycle;
  const storage = new Storage([[scope.legacyGameKey, cycle]]);
  await assert.rejects(preserveBeforeInitialization(storage, scope), /循环引用/);
  assert.deepEqual(storage.writes, []);
});

test('unsupported object prototypes and custom array properties fail without mutating data', async () => {
  const storage = new Storage();
  storage.getItem = async () => /regexp/;
  storage.keys = async () => [scope.legacyGameKey];
  await assert.rejects(captureSaveBackup(storage, scope), /不支持的对象/);
  const array = [1]; array.custom = 2;
  storage.getItem = async () => array;
  await assert.rejects(captureSaveBackup(storage, scope), /自定义字段/);
});

test('File metadata and symbol properties are rejected instead of silently omitted', async () => {
  const storage = new Storage(); storage.keys = async () => [scope.legacyGameKey];
  storage.getItem = async () => new File(['content'], 'player.dat');
  await assert.rejects(captureSaveBackup(storage, scope), /文件对象/);
  const symbols = { [Symbol('unknown')]: 1 };
  storage.getItem = async () => symbols;
  await assert.rejects(captureSaveBackup(storage, scope), /符号字段/);
});

test('checksum rejects changed data or changed timestamp', async () => {
  for (const modify of [a => { a.payload.records[0].value.entries[0][1].value = 'altered'; },
    a => { a.payload.createdAt = '2000-01-01T00:00:00.000Z'; }]) {
    const archive = await simple(); modify(archive);
    await assert.rejects(verifySaveBackup(archive, scope), /摘要不匹配/);
  }
});

test('scope rejects another project even when checksum is otherwise correct', async () => {
  await assert.rejects(verifySaveBackup(await simple(), { ...scope, projectId: '81d40bd2-2d2e-43f1-bd3f-dc3bf0ebfe44' }), /身份不匹配/);
});

test('foreign key injection is rejected even when attacker recomputes checksum', async () => {
  const archive = await simple(); archive.payload.records[0].key = foreign;
  await assert.rejects(verifySaveBackup(resign(archive), scope), /其他作品/);
});

test('duplicate records and unsupported format versions are rejected', async () => {
  const duplicate = await simple(); duplicate.payload.records.push(structuredClone(duplicate.payload.records[0]));
  await assert.rejects(verifySaveBackup(resign(duplicate), scope), /重复键/);
  const future = await simple(); future.payload.schemaVersion = 2;
  await assert.rejects(verifySaveBackup(resign(future), scope), /格式或作品身份/);
});

test('tampered tagged values and additional object fields cannot pass checksum-only validation', async () => {
  const cases = [{ type: 'number', value: 'nonsense' }, { type: 'binary', kind: 'Unknown', base64: '' },
    { type: 'binary', kind: 'Blob', mime: '', base64: '*' }, { type: 'array', length: 1, entries: [[1, { type: 'null' }]] },
    { type: 'object', entries: [['a', { type: 'null' }], ['a', { type: 'null' }]] }, { type: 'null', extra: true }];
  for (const value of cases) {
    const archive = await simple(); archive.payload.records[0].value = value;
    await assert.rejects(verifySaveBackup(resign(archive), scope), /无效或不支持/);
  }
});

test('nested backup recursion is rejected even with valid nested checksums', async () => {
  const storage = new Storage([[scope.legacyGameKey, 1]]);
  const key = await preserveBeforeInitialization(storage, scope);
  const exported = await captureSaveBackup(storage, scope);
  exported.payload.preserved[0].archive.payload.preserved.push({ key, archive: await simple() });
  resign(exported.payload.preserved[0].archive); resign(exported);
  await assert.rejects(verifySaveBackup(exported, scope), /格式或作品身份/);
});

test('damaged retained copy is not silently omitted from an export', async () => {
  const storage = new Storage([[scope.legacyGameKey, 1]]);
  const key = await preserveBeforeInitialization(storage, scope);
  storage.data.get(key).checksum.value = '0'.repeat(64);
  await assert.rejects(captureSaveBackup(storage, scope), /摘要不匹配/);
  assert.ok(storage.data.has(key));
});

test('invalid or reserved identities fail before enumeration', async () => {
  const storage = new Storage(); storage.keys = async () => { throw new Error('must not read'); };
  for (const invalid of [{ ...scope, projectId: 'not-uuid' }, { ...scope, legacyGameKey: '' },
    { ...scope, legacyGameKey: namespace }]) {
    await assert.rejects(captureSaveBackup(storage, invalid), /作品身份无效/);
  }
});

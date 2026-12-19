'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { createHash } = require('node:crypto');
const { createCreditsStore, readProjectCatalog } = require('./asset-credits.cjs');

const hash = value => createHash('sha256').update(value).digest('hex');
const image = 'game/background/港口/夜景.png';
const voice = 'game/vocal/第一幕/问候.ogg';
const scene = 'game/scene/第一幕.txt';
const pending = { status: 'pending', author: '', source: '', license: '', credit: '' };
const ready = { status: 'ready', author: '音画小组', source: '原始素材库', license: '已获授权', credit: '第一幕\n感谢参与者' };
const asset = (key, bytes = key) => ({ path: key, category: key.split('/')[1], revision: hash(bytes) });
const item = (view, key) => view.items.find(row => row.path === key);

test('large projects are reviewed by category without losing credits or hiding unfinished moves', async t => {
  const f = await fixture(t);
  const { gameName, workspaceId, assets } = f.source;
  const over = () => { throw Object.assign(new Error('over limit'), { code: 'CATALOG_TOO_LARGE' }); };
  const move = { id: 'a'.repeat(64), state: 'pending', path: voice };
  let historyCalls = 0;
  const scan = settings => readProjectCatalog({
    async listAssetCatalog(client, { scope, category }) {
      if (scope === 'moves') {
        historyCalls++;
        return { gameName, workspaceId, moves: settings.change && historyCalls % 2 === 0 ? [] : [move] };
      }
      if (!category || settings.fail === category) over();
      return { gameName, workspaceId: category === settings.swap ? hash('different') : workspaceId,
        moves: category === 'vocal' ? [move] : [], assets: assets.filter(row => row.category === category) };
    },
  }, null, gameName);
  const catalog = await scan({});
  assert.equal(catalog.revision, hash(JSON.stringify(catalog.assets)));
  assert.deepEqual(catalog.moves, [move]);
  assert.equal(catalog.assets.length, 3);
  const split = createCreditsStore({ projectDir: f.projectDir, readCatalog: () => scan({}) });
  assert.deepEqual(await split.list(), await f.store.list());
  await assert.rejects(scan({ change: true }), /变化/);
  await assert.rejects(scan({ fail: 'video' }), /视频.*128 MiB.*512 MiB/);
  await assert.rejects(scan({ swap: 'animation' }), /变化/);
});
const absent = file => assert.rejects(fs.lstat(file), { code: 'ENOENT' });

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'makenovel-credits-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const gameName = '雨夜';
  const games = path.join(root, 'games');
  const projectDir = path.join(games, gameName);
  await fs.mkdir(projectDir, { recursive: true });
  const manifest = path.join(projectDir, 'makenovel-asset-credits.json');
  const actualRoot = await fs.realpath(games);
  const workspaceId = hash(process.platform === 'win32' ? actualRoot.toLowerCase() : actualRoot);
  const source = { gameName, workspaceId, assets: [asset(image), asset(voice), asset(scene)] };
  const readCatalog = async () => ({ ...source, revision: hash(JSON.stringify(source.assets)) });
  const reopen = () => createCreditsStore({ projectDir, readCatalog });
  return { source, store: reopen(), reopen, projectDir, manifest, readCatalog };
}

test('an unregistered project lists all available media categories and leaves its directory untouched', async t => {
  const { store, source, projectDir } = await fixture(t);
  const categories = ['background', 'figure', 'bgm', 'se', 'vocal', 'animation', 'video'];
  source.assets = [...categories.map(category => asset('game/' + category + '/素材/片段.bin')), asset(scene)];
  const view = await store.list();
  assert.equal(view.gameName, source.gameName);
  assert.deepEqual(view.summary, { total: 7, ready: 0, issues: 7, missing: 0 });
  assert.deepEqual(view.items.map(row => row.category).sort(), categories.sort());
  assert.ok(view.items.every(row => row.state === 'unregistered' && row.entry === null));
  source.assets = [];
  const empty = await store.list();
  assert.deepEqual(empty.summary, { total: 0, ready: 0, issues: 0, missing: 0 });
  assert.deepEqual(await fs.readdir(projectDir), []);
});

test('percent names keep the catalog readable and receive separate credits from space names', async t => {
  const { store, reopen, source } = await fixture(t);
  const exact = 'game/background/100%/夜%20景.png';
  const spaced = 'game/background/100%/夜 景.png';
  source.assets.push(asset(exact), asset(spaced));
  const { revision } = await store.list();
  await store.save({ revision, paths: [exact], entry: ready });
  const view = await reopen().list();
  assert.equal(item(view, exact).state, 'ready');
  assert.equal(item(view, spaced).state, 'unregistered');
  assert.equal(view.summary.total, 4);
});

test('a batch binds the exact revision of each file and preserves other entries on subsequent saves', async t => {
  const { store, reopen, projectDir } = await fixture(t);
  const initial = await store.list();
  const saved = await store.save({ revision: initial.revision, paths: [image, voice], entry: ready });
  assert.notEqual(initial.revision, saved.revision);
  for (const key of [image, voice]) {
    assert.deepEqual(item(saved, key).entry, { ...ready, revision: hash(key) });
    assert.equal(item(saved, key).state, 'ready');
  }
  assert.deepEqual(saved.summary, { total: 2, ready: 2, issues: 0, missing: 0 });
  assert.deepEqual(await reopen().list(), saved);
  const revised = await reopen().save({ revision: saved.revision, paths: [voice], entry: { ...pending, status: 'placeholder' } });
  assert.equal(item(revised, voice).state, 'placeholder');
  assert.deepEqual(item(revised, image), item(saved, image));
  assert.deepEqual(await fs.readdir(projectDir), ['makenovel-asset-credits.json']);
});

test('content changes require re-registration and missing assets retain their historical credits', async t => {
  const { store, source } = await fixture(t);
  const saved = await store.save({ revision: (await store.list()).revision, paths: [image, voice], entry: ready });
  source.assets = [asset(image, '相同文件名下的新版字节'), asset(scene)];
  const latest = await store.list();
  assert.equal(item(latest, image).state, 'changed');
  assert.equal(item(latest, image).entry.revision, hash(image));
  assert.equal(item(latest, image).revision, source.assets[0].revision);
  assert.deepEqual(item(latest, voice), { ...item(saved, voice), revision: null, state: 'missing' });
  assert.deepEqual(latest.summary, { total: 1, ready: 0, issues: 1, missing: 1 });
  await assert.rejects(store.save({ revision: saved.revision, paths: [image], entry: ready }));
  await assert.rejects(store.save({ revision: latest.revision, paths: [voice], entry: pending }));
  const updated = await store.save({ revision: latest.revision, paths: [image], entry: ready });
  assert.deepEqual(updated.summary, { total: 1, ready: 1, issues: 0, missing: 1 });
  assert.deepEqual(item(updated, voice), item(latest, voice));
  assert.equal(item(updated, image).entry.revision, source.assets[0].revision);
});

test('an invalid ready entry or a selection outside the current catalog cannot partially update the manifest', async t => {
  const { store, manifest } = await fixture(t);
  const revision = (await store.list()).revision;
  for (const key of ['author', 'source', 'license']) {
    await assert.rejects(store.save({ revision, paths: [image, voice], entry: { ...ready, [key]: '  ' } }));
  }
  for (const paths of [[image, scene], [image, 'game/background/不存在.png'], []]) {
    await assert.rejects(store.save({ revision, paths, entry: ready }));
  }
  await absent(manifest);
  assert.equal((await store.list()).revision, revision);
});

test('only one simultaneous save from the same base can commit across store instances', async t => {
  const { store, reopen } = await fixture(t);
  const revision = (await store.list()).revision;
  const values = await Promise.allSettled([
    store.save({ revision, paths: [image], entry: pending }),
    reopen().save({ revision, paths: [voice], entry: ready })
  ]);
  assert.equal(values.filter(result => result.status === 'rejected').length, 1);
  const committed = values.find(result => result.status === 'fulfilled').value;
  assert.deepEqual(await reopen().list(), committed);
  assert.equal(committed.items.filter(row => row.entry !== null).length, 1);
});

test('catalog changes during save cancel publication and leave no staging file', async t => {
  const { source, projectDir, readCatalog } = await fixture(t);
  let reads = 0;
  const store = createCreditsStore({ projectDir, readCatalog: async () => {
    if (++reads === 3) source.assets = [asset(image, '移动期间替换'), asset(voice)];
    return readCatalog();
  } });
  const { revision } = await store.list();
  await assert.rejects(store.save({ revision, paths: [image, voice], entry: ready }));
  assert.deepEqual(await fs.readdir(projectDir), []);
});

test('corrupt records and unrecognized manifest versions are preserved byte-for-byte', async t => {
  const { store, manifest } = await fixture(t);
  const { revision } = await store.list();
  const unsupported = JSON.stringify({ schemaVersion: 8, entries: {}, extension: '保留' });
  const malformed = JSON.stringify({ schemaVersion: 1, entries: { [image]: { ...ready, revision: '损坏' } } });
  for (const raw of ['{不完整', malformed, unsupported]) {
    await fs.writeFile(manifest, raw);
    await assert.rejects(store.list());
    await assert.rejects(store.save({ revision, paths: [image], entry: ready }));
    assert.equal(await fs.readFile(manifest, 'utf8'), raw);
  }
});

test('a server reporting another workspace or game cannot read or write credits for this project', async t => {
  const { store, source, manifest } = await fixture(t);
  const { revision } = await store.list();
  const originalWorkspace = source.workspaceId;
  source.workspaceId = hash('另一个资料库');
  await assert.rejects(store.list());
  await assert.rejects(store.save({ revision, paths: [image], entry: ready }));
  source.workspaceId = originalWorkspace;
  source.gameName = '另一部作品';
  await assert.rejects(store.list());
  await absent(manifest);
});

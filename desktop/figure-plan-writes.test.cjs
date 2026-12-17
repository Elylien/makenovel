'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const { Worker } = require('node:worker_threads');
const { createRequire } = require('node:module');
const { setTimeout: delay } = require('node:timers/promises');

const terre = path.resolve(__dirname, '../vendor/WebGAL_Terre');
const source = path.join(terre, 'packages/terre2');
const fromTerre = createRequire(path.join(source, 'package.json'));

// Exercise both real lock owners, including the Studio worker's packaged module path.
async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mn-plan-write-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const backendRoot = path.join(root, 'backend');
  const compiled = path.join(backendRoot, 'dist/src/Modules/webgal-fs');
  await fromTerre('esbuild').build({
    absWorkingDir: path.join(source, 'src/Modules/webgal-fs'),
    entryPoints: ['author-assets.ts', 'text-file-transaction.ts'], outdir: compiled,
    bundle: true, platform: 'node', packages: 'external', format: 'cjs',
  });
  await fs.symlink(path.join(terre, 'node_modules'), path.join(backendRoot, 'node_modules'), 'junction');
  const { AuthorAssets } = require(path.join(compiled, 'author-assets.js'));
  const { TextFileTransactions } = require(path.join(compiled, 'text-file-transaction.js'));
  const games = path.join(root, 'games'), gameName = '港口', projectDir = path.join(games, gameName);
  await fs.mkdir(path.join(projectDir, 'game/figure'), { recursive: true });
  const files = ['game/figure/到站.png', 'game/figure/离站.png'];
  const { PNG } = fromTerre('pngjs');
  const png = PNG.sync.write({ width: 3, height: 2, data: Buffer.alloc(24, 255) });
  for (const file of files) await fs.writeFile(path.join(projectDir, file), png);
  const assets = new AuthorAssets(() => games);
  const writes = new TextFileTransactions(() => games);
  const catalog = () => assets.catalog({ gameName, category: 'figure' });
  const observed = await catalog();
  const items = observed.assets.map(({ path, revision }) => ({ path, revision, anchor: { x: 1, y: 1 } }));
  const request = { gameName, expectedWorkspaceId: observed.workspaceId, path: items[0].path, operation: 'delete' };
  const preview = () => assets.change({ ...request, mode: 'preview' }, assert.fail);
  const remove = (plan, trash) => writes.withProjectWrite(gameName, () =>
    assets.change({ ...request, mode: 'commit', expectedPlanHash: plan.planHash }, trash));

  let beforeCatalog = async () => {};
  const server = http.createServer(async (req, res) => {
    try {
      assert.equal(req.url, '/api/manageGame/authorAssets');
      await beforeCatalog();
      res.end(JSON.stringify(await catalog()));
    } catch (error) { res.writeHead(500); res.end(JSON.stringify({ message: error.message })); }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); return new Promise(resolve => server.close(resolve)); });
  const origin = 'http://127.0.0.1:' + server.address().port;
  async function job(action, value) {
    const worker = new Worker(path.join(__dirname, 'figure-alignment-job.cjs'), { workerData: {
      action, value, origin, projectDir, gameName, backendRoot, authorToolsRoot: path.resolve(__dirname, '../integrations/author-tools'),
    } });
    try { return (await once(worker, 'message'))[0]; }
    finally { await worker.terminate(); }
  }
  async function waitForBothOwners() {
    const deadline = Date.now() + 4000;
    while (Date.now() < deadline) {
      const lock = (await fs.readdir(root)).find(name => name.startsWith('.makenovel-write-'));
      if (lock && (await fs.readdir(path.join(root, lock))).length === 2) return;
      await delay(10);
    }
    assert.fail('Studio and Terre did not queue on the same project lock');
  }
  return { root, projectDir, items, preview, remove, job, waitForBothOwners,
    pauseCatalog: callback => { beforeCatalog = callback; } };
}

test('the stage reads the active plan in source order and receives only image sizes and pixel marks', async t => {
  const f = await fixture(t);
  const saved = (await f.job('savePlan', { name: '表情', items: f.items, revision: null })).result;
  const paths = f.items.map(item => item.path);
  const query = { name: saved.name, revision: saved.revision, paths };
  await fs.writeFile(path.join(f.projectDir, 'makenovel-figure-layouts', 'bad.json'), '{');
  assert.deepEqual((await f.job('stagePlans', paths[1])).result, { plans: [query], unreadable: 1 });
  assert.deepEqual((await f.job('stagePlans', 'game/figure/其他.png')).result.plans, []);
  assert.deepEqual((await f.job('stageMarks', { ...query, paths: paths.toReversed() })).result,
    paths.toReversed().map(file => ({ path: file, width: 3, height: 2, anchor: { x: 1, y: 1 } })));
  for (const changes of [{ name: '../表情' }, { paths: ['game/figure/其他.png'] }, { revision: 'new' }, { paths: [] },
    { paths: [paths[1], paths[1]] }]) assert.ok((await f.job('stageMarks', { ...query, ...changes })).error);
  await fs.writeFile(path.join(f.projectDir, paths[1]), 'stale');
  assert.match((await f.job('stageMarks', query)).error, /重新校准/);
  assert.equal((await f.job('stageMarks', { ...query, paths: [paths[0]] })).result.length, 1);
  assert.deepEqual((await f.job('loadPlan', saved.name)).result, saved);
});

test('a Studio plan queued behind a deletion rechecks figure revisions before saving', async t => {
  const f = await fixture(t);
  const entered = Promise.withResolvers(), release = Promise.withResolvers();
  const plan = await f.preview();
  assert.equal(plan.canCommit, true);
  const deletion = f.remove(plan, async target => {
    entered.resolve(); await release.promise;
    await fs.rename(target, path.join(f.root, 'recycled.png')); return true;
  });
  await entered.promise;
  const save = f.job('savePlan', { name: '夜班', revision: null, items: f.items });
  try { await f.waitForBothOwners(); }
  finally { release.resolve(); await Promise.allSettled([deletion, save]); }
  assert.equal((await deletion).committed, true);
  assert.match((await save).error, /立绘目录已改变/);
  assert.deepEqual((await f.job('list')).result.plans, []);
});

test('an in-flight Studio plan invalidates the queued delete, and one writer can update an older scheme', async t => {
  const f = await fixture(t);
  const entered = Promise.withResolvers(), release = Promise.withResolvers();
  const oldDelete = await f.preview();
  assert.equal(oldDelete.canCommit, true);
  f.pauseCatalog(async () => { entered.resolve(); await release.promise; });
  const save = f.job('savePlan', { name: '夜班', revision: null, items: f.items });
  await Promise.race([entered.promise, save.then(reply => assert.fail(JSON.stringify(reply)))]);
  const deletion = assert.rejects(f.remove(oldDelete, assert.fail), err => err.getResponse().code === 'ASSET_PLAN_CHANGED');
  try { await f.waitForBothOwners(); }
  finally { release.resolve(); await Promise.allSettled([deletion, save]); }
  await deletion;
  const saved = (await save).result;
  assert.deepEqual(saved.items, f.items);
  assert.deepEqual((await f.job('loadPlan', saved.name)).result, saved);
  assert.equal((await f.preview()).canCommit, false);
  const updates = await Promise.all([0, 2].map(x => f.job('savePlan', { ...saved,
    items: saved.items.map(item => ({ ...item, anchor: { x, y: 1 } })) })));
  assert.equal(updates.filter(reply => reply.result).length, 1);
  assert.match(updates.find(reply => reply.error).error, /方案已更改/);
  assert.deepEqual((await f.job('loadPlan', saved.name)).result, updates.find(reply => reply.result).result);
});

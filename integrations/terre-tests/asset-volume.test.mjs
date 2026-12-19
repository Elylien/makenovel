import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkEditorBuild } from '../../scripts/desktop/editor-build-receipt.mjs';
import { commitAssetChange, createClient, listAssetCatalog, previewAssetChange } from '../author-tools/author-tools.mjs';

const require = createRequire(import.meta.url);
const { readProjectCatalog } = require('../../desktop/asset-credits.cjs');
const scratch = fileURLToPath(new URL('../../.scratch/', import.meta.url));
const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

// Exercise both ends of the JSON contract without opening a port or using a Studio library.
function adapter(assets) {
  return createClient({ fetchImpl: async (url, { body, signal }) => {
    const input = JSON.parse(body);
    const route = new URL(url).pathname.split('/').at(-1);
    assert(['authorAssets', 'authorAssetChange'].includes(route));
    try {
      const result = route === 'authorAssets' ? await assets.catalog(input)
        : await assets.change(input, () => assert.fail('Unexpected deletion'));
      signal.throwIfAborted();
      return Response.json(result);
    } catch (error) {
      if (!error.getStatus) throw error;
      return Response.json(error.getResponse(), { status: error.getStatus() });
    }
  } });
}

async function roundTrip(t, category, references, populate, overflow) {
  await checkEditorBuild();
  const { AuthorAssets } = require('../../vendor/WebGAL_Terre/packages/terre2/dist/src/Modules/webgal-fs/author-assets.js');
  await fs.mkdir(scratch, { recursive: true });
  const parent = await fs.realpath(scratch);
  const dir = await fs.mkdtemp(path.join(parent, 'asset-volume-'));
  t.after(async () => {
    assert.equal(await fs.realpath(dir), dir);
    assert.equal(path.dirname(dir), parent);
    await fs.rm(dir, { recursive: true });
  });

  const gameName = '素材测试';
  const games = path.join(dir, 'games');
  const client = () => adapter(new AuthorAssets(() => games));
  const file = relative => path.join(games, gameName, relative);
  const scene = file('game/scene/start.txt');
  const catalog = { gameName, category };
  const input = 'game/' + category + '/输入';
  await fs.mkdir(path.dirname(scene), { recursive: true });
  await fs.mkdir(file(input), { recursive: true });

  const mappings = [], ids = [], lines = [];
  async function add(name, command, repeat, write) {
    const from = input + '/' + name;
    await write(file(from));
    ids.push((await fs.stat(file(from), { bigint: true })).ino);
    mappings.push({ path: from, destination: 'game/' + category + '/输出/子目录/' + name });
    lines.push((command + ':输入/' + name + ' -next; 备注\r\n').repeat(repeat));
  }
  await populate(add);
  const original = '\ufeff' + lines.join('') + 'end;\r\n';
  await fs.writeFile(scene, original);
  const before = await listAssetCatalog(client(), catalog);
  assert.equal(before.assets.length, mappings.length);
  const base = { gameName, path: mappings[0].path, expectedWorkspaceId: before.workspaceId };
  const move = { ...base, operation: 'move-batch', mappings };
  await overflow({ file, scene, client, catalog, move, original });
  assert.equal(await fs.readFile(scene, 'utf8'), original);
  assert.equal((await listAssetCatalog(client(), catalog)).revision, before.revision);
  await assert.rejects(fs.lstat(file('game/' + category + '/输出')), { code: 'ENOENT' });

  async function apply(options) {
    const api = client();
    const unchanged = await fs.readFile(scene);
    const plan = await previewAssetChange(api, options);
    assert.deepEqual(await fs.readFile(scene), unchanged);
    assert.deepEqual(plan.blockers, []);
    assert.equal(plan.canCommit, true);
    assert.equal(plan.committed, false);
    const result = await commitAssetChange(api, { ...options, expectedPlanHash: plan.planHash });
    assert.equal(result.committed, true);
    for (const value of [plan, result]) {
      assert.equal(value.mappings.length, mappings.length);
      assert.equal(value.impacts.length, references);
      assert.equal(value.changedLines, references);
      assert.equal(value.diffs.length, Math.min(references, 100));
    }
    return result;
  }
  const { moveId } = await apply(move);
  assert.equal(await fs.readFile(scene, 'utf8'), original.replaceAll('输入/', '输出/子目录/'));
  assert.deepEqual(await fs.readdir(file(input)), []);
  for (const [i, item] of mappings.entries()) {
    assert.equal((await fs.stat(file(item.destination), { bigint: true })).ino, ids[i]);
  }
  const records = await listAssetCatalog(client(), { ...catalog, scope: 'moves' });
  assert.equal(records.moves[0].id, moveId);
  await apply({ ...base, operation: 'undo-move', moveId });
  assert.equal(await fs.readFile(scene, 'utf8'), original);
  assert.deepEqual(await fs.readdir(file('game/' + category)), ['输入']);
  for (const [i, item] of mappings.entries()) {
    assert.equal((await fs.stat(file(item.path), { bigint: true })).ino, ids[i]);
  }
  const after = await listAssetCatalog(client(), catalog);
  assert.deepEqual(after.assets, before.assets);
  assert.deepEqual(after.moves, []);
}

test('move 256 files with 4096 references, reject overflow and undo from a fresh client', t =>
  roundTrip(t, 'figure', 4096, async add => {
    for (let i = 0; i < 256; i++) {
      await add(String(i).padStart(4, '0') + '.png', 'changeFigure', 16,
        name => fs.writeFile(name, pixel, { flag: 'wx' }));
    }
  }, async ({ scene, client, move, original }) => {
    const extra = original.replace('end;', 'changeFigure:输入/0000.png;\r\nend;');
    await fs.writeFile(scene, extra);
    await assert.rejects(previewAssetChange(client(), move), { code: 'INSPECTION_LIMIT' });
    assert.equal(await fs.readFile(scene, 'utf8'), extra);
    await fs.writeFile(scene, original);
  }));

const MiB = 1024 * 1024;

// Write real stereo PCM in bounded chunks. Different bytes check that the
// journal restores each original, even when several tracks have the same size.
async function wave(filename, sizeMiB, value) {
  const chunk = Buffer.alloc(MiB);
  chunk.write('RIFF');
  chunk.writeUInt32LE(sizeMiB * MiB - 8, 4);
  chunk.write('WAVEfmt ', 8);
  chunk.writeUInt32LE(16, 16);
  chunk.writeUInt16LE(1, 20);
  chunk.writeUInt16LE(2, 22);
  chunk.writeUInt32LE(48000, 24);
  chunk.writeUInt32LE(192000, 28);
  chunk.writeUInt16LE(4, 32);
  chunk.writeUInt16LE(16, 34);
  chunk.write('data', 36);
  chunk.writeUInt32LE(sizeMiB * MiB - 44, 40);
  const handle = await fs.open(filename, 'wx');
  try {
    await handle.writeFile(chunk);
    chunk.fill(value);
    for (let i = 1; i < sizeMiB; i++) await handle.writeFile(chunk);
  } finally { await handle.close(); }
  assert.equal((await fs.stat(filename)).size, sizeMiB * MiB);
}

test('move and undo 512 MiB, rejecting a single extra byte per file or per batch', async t => {
  const sizes = [128, 128, 128, 64, 64];
  await roundTrip(t, 'bgm', sizes.length, async add => {
    for (const [i, size] of sizes.entries()) {
      await add((i + 1) + '.wav', 'bgm', 1, name => wave(name, size, i));
    }
  }, async ({ file, scene, client, catalog, move, original }) => {
    // Audio alone is exactly at the per-scan limit. The script takes the full
    // catalog over it. Studio must still be able to review both categories.
    const readAll = () => readProjectCatalog({ listAssetCatalog }, client(), catalog.gameName);
    await assert.rejects(listAssetCatalog(client(), { gameName: catalog.gameName }), { code: 'CATALOG_TOO_LARGE' });
    const combined = await readAll();
    assert.equal(combined.assets.filter(item => item.category === 'bgm').length, sizes.length);
    assert.equal(combined.assets.filter(item => item.category === 'scene').length, 1);
    assert.deepEqual(combined.moves, []);
    for (const [i, code] of [[0, 'UNSAFE_PATH'], [4, 'INSPECTION_LIMIT']]) {
      const target = file(move.mappings[i].path);
      await fs.appendFile(target, Buffer.from([1]));
      await assert.rejects(listAssetCatalog(client(), catalog), { code: 'CATALOG_TOO_LARGE' });
      await assert.rejects(readAll(), /背景音乐.*128 MiB.*512 MiB/);
      await assert.rejects(previewAssetChange(client(), move), { code });
      assert.equal((await fs.stat(target)).size, sizes[i] * MiB + 1);
      assert.equal(await fs.readFile(scene, 'utf8'), original);
      await assert.rejects(fs.lstat(file('game/bgm/输出')), { code: 'ENOENT' });
      await fs.truncate(target, sizes[i] * MiB);
    }
  });
});

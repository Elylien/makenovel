import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import { buffer } from 'node:stream/consumers';
import { computeManifestHash, MANIFEST_PATH, sealGame, verifyGame } from './manifest.mjs';
import { openPack, packHeader, verifyPack } from './pack-reader.mjs';
import { checkDeliveryDirectory, writePack } from './pack-writer.mjs';
import { createGameProtocol } from '../../player/protocol.mjs';

const sha = data => createHash('sha256').update(data).digest('hex');
const picture = 'game/background/海#边;夜;100%.png';
const content = Buffer.alloc(600 * 1024, 23);
content.write('scene illustration', 0);
content.write('ending', content.length - 6);

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mn-pack-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const gamesRoot = path.join(root, '作品库');
  const gameRoot = path.join(gamesRoot, '旅途100%');
  const output = path.join(root, '旅途#100%;夜.mnpkg');
  const file = name => path.join(gameRoot, name);
  const add = async (name, value) => {
    await fs.mkdir(path.dirname(file(name)), { recursive: true });
    await fs.writeFile(file(name), value);
  };
  await add('game/config.txt', 'Game_name:海岸旅途;\nGame_key:trip-123;\nDescription:登上最后一班列车。;\n');
  await add('game/scene/start.txt', '林:到了。;\nend;');
  await add(picture, content);
  await add('game/background/a%20b.png', 'literal');
  await add('game/background/a b.png', 'space');
  await add('game/video/.gitkeep', '');
  await add('game/userStyleSheet.css', '');
  await add('makenovel-asset-credits.json', '私有审核资料');
  await add('makenovel-figure-layouts/校准.json', '坐标方案不公开');
  const backupRoot = path.join(root, 'backup');
  const { manifest } = await sealGame(gameRoot, { init: true, backupRoot });
  const write = (options = {}) => writePack({ gameRoot, gamesRoot, output, ...options });
  const update = () => sealGame(gameRoot, { update: true, backupRoot });
  return { root, gamesRoot, gameRoot, file, output, manifest, add, write, update };
}

test('new packs refuse internal materials even when a legacy seal includes them', async t => {
  const f = await fixture(t);
  for (const name of ['game/docs/Private/notes.txt', 'game/1-素材审核.json', 'game/keys/test.PEM', 'game/scene/start.bak',
    'game/assets/其他作品.MNPKG']) {
    await f.add(name, 'internal material');
    await f.update();
    await assert.rejects(f.write(), error => error.code === 'INTERNAL_MATERIAL' && error.message.includes(name));
    await assert.rejects(fs.stat(f.output), { code: 'ENOENT' });
    await fs.unlink(f.file(name));
  }
});

test('the writer recognizes renamed Studio review and ledger headers without blocking unrelated JSON', async t => {
  const f = await fixture(t);
  const file = 'game/other.json';
  for (const value of [{ format:'makenovel-asset-review', version:1, items:[] },
    { schemaVersion:1, entries:{ 'game/background/file.png': { author:'private' } } }]) {
    await f.add(file, '\uFEFF' + JSON.stringify(value, null, 2));
    await f.update();
    await assert.rejects(f.write(), { code: 'INTERNAL_MATERIAL' });
  }
  await f.add(file, '{"schemaVersion":1,"entries":{"animations":[]}}');
  await f.update();
  await f.write();
});

test('the writer checks single and batch move journals and does not interfere with undo', async t => {
  const f = await fixture(t);
  const canonical = await fs.realpath(f.gamesRoot);
  const workspaceId = sha(process.platform === 'win32' ? canonical.toLowerCase() : canonical);
  const gameName = path.basename(f.gameRoot);
  const home = path.join(f.root, '.makenovel-asset-moves', sha(JSON.stringify([workspaceId, gameName])));
  for (const version of [1, 2]) {
    const data = JSON.stringify({ version, workspaceId, gameName, files: [], path: picture,
      destination: 'game/background/New.png', ...(version === 2 ? { mappings: [] } : {}) });
    const dir = path.join(home, version === 1 ? '' : 'batches', sha(data));
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, 'record.json'), data);
    await assert.rejects(f.write(), { code: 'MOVE_PENDING' });
    await fs.writeFile(path.join(dir, 'complete'), '');
    await fs.writeFile(path.join(dir, 'restoring'), '');
    await assert.rejects(f.write(), { code: 'MOVE_PENDING' });
    await fs.writeFile(path.join(dir, 'restored'), '');
    await f.write();
    await fs.unlink(f.output);
    await fs.appendFile(path.join(dir, 'record.json'), ' ');
    await assert.rejects(f.write(), { code: 'MOVE_HISTORY_UNAVAILABLE' });
    await fs.writeFile(path.join(dir, 'record.json'), data);
  }
});

test('a sealed work is a deterministic content-only file without author paths, private records or placeholders', async t => {
  const f = await fixture(t);
  const first = await f.write();
  const next = await f.write({ output: path.join(f.root, 'renamed.mnpkg') });
  const raw = await fs.readFile(f.output);
  assert.equal(first.sha256, sha(raw));
  assert.equal(first.sha256, next.sha256);
  assert.equal(first.manifestHash, f.manifest.manifestHash);
  assert.equal(first.title, '海岸旅途');
  assert.equal(first.description, '登上最后一班列车。');
  assert.equal(first.fileCount, f.manifest.files.length);
  for (const text of [f.root, '私有审核资料', '坐标方案不公开', 'WebGAL.exe', '.gitkeep', 'd3dcompiler_47.dll']) {
    assert.equal(raw.includes(Buffer.from(text)), false);
  }
  const pack = await openPack(f.output);
  try {
    assert.deepEqual(pack.summary, await verifyPack(f.output));
    assert.equal(pack.size('index.html'), undefined);
    assert.deepEqual(JSON.parse(await buffer(pack.read(MANIFEST_PATH))), f.manifest);
    for (const item of f.manifest.files) {
      assert.equal(pack.size(item.path), item.size);
      assert.deepEqual(await buffer(pack.read(item.path)), await fs.readFile(f.file(item.path)));
    }
    const [end, cross, first] = await Promise.all([
      buffer(pack.read(picture, content.length - 6)), buffer(pack.read(picture, 260000, 530000)), buffer(pack.read(picture, 0, 18)),
    ]);
    assert.equal(end.toString(), 'ending');
    assert.deepEqual(cross, content.subarray(260000, 530000));
    assert.equal(first.toString(), 'scene illustration');
    await assert.rejects(buffer(pack.read(picture, 0, content.length + 1)), /范围/);
    await assert.rejects(buffer(pack.read('game/../config.txt')), /范围/);
  } finally { await pack.close(); }
});

test('publication never overwrites a previous file or writes into another project', async t => {
  const f = await fixture(t);
  await fs.writeFile(f.output, 'keep me');
  await assert.rejects(f.write(), /已存在/);
  assert.equal(await fs.readFile(f.output, 'utf8'), 'keep me');
  await assert.rejects(f.write({ output: f.file('game/自己.mnpkg') }), /作品库/);
  const other = path.join(f.gamesRoot, '其他作品');
  await fs.mkdir(other);
  await assert.rejects(f.write({ output: path.join(other, '错误.mnpkg') }), /作品库/);
  await assert.rejects(f.write({ output: path.join(f.root, 'not.zip') }), /\.mnpkg/);
  assert.equal((await fs.readdir(f.root)).some(name => name.endsWith('.partial')), false);
});

test('the public two-argument pack command cannot invalidate a second project outside Studio', async t => {
  const f = await fixture(t);
  const sibling = path.join(f.gamesRoot, '另一部');
  const game = path.join(sibling, 'game');
  await fs.mkdir(path.join(game, 'scene'), { recursive: true });
  await fs.writeFile(path.join(game, 'config.txt'), 'Game_key:other;\n');
  await fs.writeFile(path.join(game, 'scene/start.txt'), '林:留在这里。;');
  const { manifest } = await sealGame(sibling, { init: true, backupRoot: path.join(f.root, 'backup') });
  const output = path.join(game, 'scene', 'mistake.mnpkg');
  const cli = path.join(import.meta.dirname, 'pack-cli.mjs');
  await assert.rejects(promisify(execFile)(process.execPath, [cli, 'build', f.gameRoot, output]), /作品库/);
  await assert.rejects(fs.stat(output), { code: 'ENOENT' });
  assert.equal((await verifyGame(sibling)).manifestHash, manifest.manifestHash);
});

test('published files cannot pollute Studio, Player or their subdirectories', async t => {
  const f = await fixture(t);
  for (const kind of ['desktop', 'player']) {
    const dir = path.join(f.root, kind);
    const nested = path.join(dir, 'resources/app');
    await fs.mkdir(nested, { recursive: true });
    await fs.writeFile(path.join(dir, 'makenovel-' + kind + '.json'), '{}');
    for (const parent of [dir, nested]) {
      const before = await fs.readdir(parent);
      await assert.rejects(checkDeliveryDirectory(parent), /程序目录外/);
      await assert.rejects(f.write({ output: path.join(parent, '作品.mnpkg') }), /程序目录外/);
      assert.deepEqual(await fs.readdir(parent), before);
    }
  }
});

test('a destination cannot be a different project root, a bundled engine or an asset folder outside this library', async t => {
  const f = await fixture(t);
  const otherLibrary = path.join(f.root, '其他资料库');
  const other = path.join(otherLibrary, '未封存');
  await fs.mkdir(path.join(other, 'game'), { recursive: true });
  await fs.writeFile(path.join(other, 'game/config.txt'), 'Game_key:other;');
  await fs.writeFile(path.join(other, 'index.html'), 'custom engine');
  for (const sub of ['', 'game', 'assets', 'icons', 'images/nested']) {
    const parent = path.join(other, sub);
    await fs.mkdir(parent, { recursive: true });
    const output = path.join(parent, '错误.mnpkg');
    await assert.rejects(f.write({ output }), /作品库/);
    await assert.rejects(checkDeliveryDirectory(parent), /作品库/);
    await assert.rejects(fs.stat(output), { code: 'ENOENT' });
  }
  const sibling = path.join(otherLibrary, '交付');
  await fs.mkdir(sibling);
  const output = path.join(sibling, '成功.mnpkg');
  assert.equal((await f.write({ output })).filename, output);
});

test('reject stale or replaced versions without modifying author files, then pack the explicit update', async t => {
  const f = await fixture(t);
  await f.add('game/scene/start.txt', '林:刚刚修改。;');
  await assert.rejects(f.write(), { code: 'UNSEALED_CHANGES' });
  assert.deepEqual(JSON.parse(await fs.readFile(f.file(MANIFEST_PATH))), f.manifest);
  await f.update();
  await assert.rejects(f.write({ expectedHash: f.manifest.manifestHash }), /版本已变更/);
  const current = await f.write();
  assert.equal(current.projectId, f.manifest.projectId);
  assert.notEqual(current.manifestHash, f.manifest.manifestHash);
  assert.equal(current.manifestHash, (await verifyGame(f.gameRoot)).manifestHash);
});

test('self-contained engines, scripts, binaries, unsealed games and missing starts are not silently substituted', async t => {
  const f = await fixture(t);
  await f.add('index.html', '<p>Custom</p>');
  await assert.rejects(f.write(), /自带引擎/);
  await fs.unlink(f.file('index.html'));
  for (const name of ['game/evil.js', 'game/PLAY.EXE', 'game/x.dll', 'game/template/home.html']) {
    await f.add(name, 'not a media file');
    await f.update();
    await assert.rejects(f.write(), /不支持此文件/);
    await fs.unlink(f.file(name));
  }
  await f.add('game/scene/start.txt', '');
  await f.update();
  await assert.rejects(f.write(), /开场剧本/);
  await fs.unlink(f.file(MANIFEST_PATH));
  await assert.rejects(f.write(), { code: 'MISSING_MANIFEST' });
  await assert.rejects(fs.lstat(f.output), { code: 'ENOENT' });
});

test('corruption, an invalid version, truncation, implausible header size and trailing data cannot reach playback', async t => {
  const f = await fixture(t);
  await f.write();
  const original = await fs.readFile(f.output);
  for (const mutate of [
    b => b.fill(0, 0, 8), b => b.fill(1, 8, 12), b => b.fill(255, 12, 16), b => b.fill(0, 16, 20),
    b => b.subarray(0, 5), b => b.subarray(0, -1), b => Buffer.concat([b, Buffer.of(0)]),
    b => b.fill(0, b.length - 1),
  ]) {
    await fs.writeFile(f.output, mutate(Buffer.from(original)));
    await assert.rejects(openPack(f.output), /作品包/);
  }
});

test('reject forged identity despite recomputed header checksum and content digests', async t => {
  const f = await fixture(t);
  await f.write();
  const raw = await fs.readFile(f.output);
  const old = packHeader(f.manifest);
  const fake = { ...f.manifest, gameKey: 'another-game' };
  fake.manifestHash = computeManifestHash(fake);
  await fs.writeFile(f.output, Buffer.concat([packHeader(fake), raw.subarray(old.length)]));
  await assert.rejects(openPack(f.output), /身份/);
});

test('a canceled open releases its handle, and subsequent modification invalidates live reads', async t => {
  const f = await fixture(t);
  await f.write();
  const controller = new AbortController();
  await assert.rejects(openPack(f.output, { signal: controller.signal, onProgress: () => controller.abort() }), { name: 'AbortError' });
  const pack = await openPack(f.output);
  try {
    await fs.appendFile(f.output, 'changed');
    await assert.rejects(buffer(pack.read(picture)), /变化/);
  } finally { await pack.close(); }
});

test('protocol keeps percent-encoded names distinct and serves seeks without extracting files', async t => {
  const f = await fixture(t);
  await f.write();
  const pack = await openPack(f.output);
  try {
    const { url, handle } = createGameProtocol(pack, { engine: new Map(), policy: "default-src 'none'" });
    const get = (name, range, method = 'GET') => handle(new Request(new URL(name, url), { method, headers: range ? { range } : {} }));
    const name = picture.split('/').map(encodeURIComponent).join('/');
    const data = get(name, 'bytes=-6');
    assert.equal(data.status, 206);
    assert.equal(data.headers.get('content-type'), 'image/png');
    assert.equal(data.headers.get('content-range'), `bytes ${content.length - 6}-${content.length - 1}/${content.length}`);
    assert.equal(await data.text(), 'ending');
    assert.equal((await get(name, null, 'HEAD').text()), '');
    assert.equal((await get('game/userStyleSheet.css').text()), '');
    assert.equal(await get('game/background/a%20b.png').text(), 'space');
    assert.equal(await get('game/background/a%2520b.png').text(), 'literal');
    assert.equal(get('game/background/海%23边;夜;100%.png').status, 200);
    assert.equal(get('game/scene%2fstart.txt').status, 404);
    assert.equal(get('game/background/../config.txt', null, 'POST').status, 405);
    assert.equal(get('mnplay://other/game/config.txt').status, 404);
    assert.equal(get('file:///game/config.txt').status, 404);
    assert.equal(get(name, 'bytes=999999-').status, 416);
  } finally { await pack.close(); }
});

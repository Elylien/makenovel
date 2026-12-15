'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { writeFileSync } = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { createFigureService, alignmentLayout } = require('./figure-alignment.cjs');
const { PNG } = require(process.env.FIGURE_PNG_MODULE ||
  path.resolve(__dirname, '../vendor/WebGAL_Terre/node_modules/pngjs'));

const hash = value => createHash('sha256').update(value).digest('hex');
const first = 'game/figure/角色甲/站姿.PNG';
const second = 'game/figure/角色乙/站姿.PNG';
const low = [100, 74, 13, 1], opaque = [30, 1, 255, 255], mid = [67, 91, 19, 132];
function png(width, height, samples, bitDepth = 8) {
  const data = bitDepth === 16 ? new Uint16Array(width * height * 4) : Buffer.alloc(width * height * 4);
  for (const [x, y, rgba] of samples) data.set(rgba, (y * width + x) * 4);
  return PNG.sync.write({ width, height, data }, { bitDepth });
}
function pixel(img, x, y) {
  const pos = (img.width * y + x) * 4;
  return [...img.data.subarray(pos, pos + 4)];
}

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'makenovel-figure-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const games = path.join(root, 'games'), gameName = '临时作品';
  const projectDir = path.join(games, gameName);
  const source = { gameName, assets: [], workspaceId: '' };
  async function add(key, bytes) {
    const file = path.join(projectDir, key);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, bytes);
    const row = { path: key, revision: hash(bytes), category: 'figure' };
    source.assets = [...source.assets.filter(asset => asset.path !== key), row];
    return { path: key, revision: row.revision };
  }
  const a = await add(first, png(5, 5, [[1, 1, low], [3, 3, opaque]]));
  const b = await add(second, png(6, 3, [[4, 0, mid], [5, 1, low]]));
  const actual = await fs.realpath(games);
  source.workspaceId = hash(process.platform === 'win32' ? actual.toLowerCase() : actual);
  const readCatalog = async () => ({ ...source, revision: hash(JSON.stringify(source.assets)) });
  const open = options => createFigureService({ projectDir, PNG, readCatalog, ...options });
  const items = [{ ...a, anchor: { x: 2, y: 4 } }, { ...b, anchor: { x: 1, y: 3 } }];
  return { root, projectDir, source, open, service: open(), a, b, items, add };
}

test('catalog checks the workspace and project, and inspection reads a single exact PNG', async t => {
  const { service, open, source, projectDir, a, b } = await fixture(t);
  source.assets.push({ path: 'game/figure/角色.webp', category: 'figure', revision: hash('webp') });
  assert.deepEqual(await service.list(), [a, b]);
  const local = open({ readCatalog: async () => { throw new Error('目录不应再次扫描'); } });
  const details = await local.inspect(a);
  assert.deepEqual(details.bounds, { left: 1, top: 1, right: 4, bottom: 4 });
  assert.deepEqual(details.anchor, { x: 3, y: 4 });
  assert.equal(details.width, 5);
  assert.equal(details.height, 5);
  assert.equal(details.dataUrl, 'data:image/png;base64,' + (await fs.readFile(path.join(projectDir, first))).toString('base64'));
  const workspace = source.workspaceId;
  source.workspaceId = hash('其他资料库');
  await assert.rejects(service.list());
  source.workspaceId = workspace;
  source.gameName = '另一部作品';
  await assert.rejects(service.list());
});

test('generating copies uses a common canvas, preserves exact RGBA samples and retains nested file names', async t => {
  const { service, root, projectDir, items, a, b } = await fixture(t);
  const layout = { width: 6, height: 3, anchor: { x: 1, y: 3 } };
  assert.deepEqual(await service.validateSelection(items), layout);
  const result = await service.generate({ folder: '对齐副本', items });
  const paths = ['game/figure/对齐副本/角色甲/站姿.PNG', 'game/figure/对齐副本/角色乙/站姿.PNG'];
  assert.deepEqual(result, { folder: '对齐副本', ...layout, paths });
  const [one, two] = await Promise.all(paths.map(async key => PNG.sync.read(await fs.readFile(path.join(projectDir, key)))));
  for (const decoded of [one, two]) {
    assert.equal(decoded.width, layout.width);
    assert.equal(decoded.height, layout.height);
  }
  assert.deepEqual(pixel(one, 0, 0), low);
  assert.deepEqual(pixel(one, 2, 2), opaque);
  assert.deepEqual(pixel(two, 4, 0), mid);
  assert.deepEqual(pixel(two, 5, 1), low);
  assert.deepEqual(pixel(two, 0, 0), [0, 0, 0, 0]);
  for (const item of [a, b]) assert.equal(hash(await fs.readFile(path.join(projectDir, item.path))), item.revision);
  assert.deepEqual(await fs.readdir(root), ['games']);
  await assert.rejects(service.generate({ folder: '对齐副本', items }));
});

test('a percent in a figure path does not block listing or creating aligned copies', async t => {
  const { service, projectDir, add, items } = await fixture(t);
  const key = 'game/figure/角色100%/站姿%20夜.png';
  const image = await add(key, png(1, 1, [[0, 0, opaque]]));
  assert.equal((await service.list()).length, 3);
  const selected = await service.inspect(image);
  const result = await service.generate({ folder: '校准100%', items: [items[0], selected] });
  assert.equal(result.paths[1], 'game/figure/校准100%/角色100%/站姿%20夜.png');
  const output = PNG.sync.read(await fs.readFile(path.join(projectDir, result.paths[1])));
  assert.deepEqual(pixel(output, result.anchor.x - 1, result.anchor.y - 1), opaque);
  await assert.rejects(service.generate({ folder: '非法%252f路径', items }));
});

test('the common anchor remains on the canvas even when every visible pixel is away from it', () => {
  assert.deepEqual(alignmentLayout([{ bounds: { left: 4, top: 5, right: 6, bottom: 7 }, anchor: { x: 1, y: 2 } }]),
    { width: 5, height: 5, anchor: { x: 0, y: 0 } });
  assert.deepEqual(alignmentLayout([{ bounds: { left: 2, top: 3, right: 4, bottom: 5 }, anchor: { x: 8, y: 8 } }]),
    { width: 6, height: 5, anchor: { x: 6, y: 5 } });
});

test('aligned copies keep the original Display-P3 profile and its exact pixel values', async t => {
  // Chromium canvas.toDataURL() for a single color(display-p3 0.7 0.3 0.4) pixel.
  const original = await fs.readFile(path.join(__dirname, 'tests/fixtures/display-p3.png'));
  function profiles(bytes) {
    const chunks = [];
    for (let offset = 8; offset < bytes.length;) {
      const end = offset + 12 + bytes.readUInt32BE(offset);
      if (bytes.toString('ascii', offset + 4, offset + 8) === 'iCCP') chunks.push(bytes.subarray(offset, end));
      offset = end;
    }
    return chunks;
  }
  const expectedProfiles = profiles(original);
  assert.equal(expectedProfiles.length, 1);
  const { service, projectDir, add } = await fixture(t);
  const items = [];
  for (const key of [first, second]) items.push({ ...(await add(key, original)), anchor: { x: 0, y: 0 } });
  const result = await service.generate({ folder: '保持色域', items });
  for (const key of result.paths) {
    const bytes = await fs.readFile(path.join(projectDir, key));
    assert.deepEqual(profiles(bytes), expectedProfiles);
    assert.deepEqual(pixel(PNG.sync.read(bytes), 0, 0), [179, 77, 102, 255]);
  }
});

test('16-bit pixels with alpha below one 8-bit level retain their original channel values', async t => {
  const { service, projectDir, add, items } = await fixture(t);
  const rgba = [39999, 1234, 456, 1];
  const rare = await add('game/figure/薄雾.png', png(2, 2, [[1, 1, rgba]], 16));
  const details = await service.inspect(rare);
  assert.deepEqual(details.bounds, { left: 1, top: 1, right: 2, bottom: 2 });
  const result = await service.generate({ folder: '保留精度', items: [items[0], { ...rare, anchor: { x: 2, y: 2 } }] });
  const decoded = PNG.sync.read(await fs.readFile(path.join(projectDir, result.paths[1])), { skipRescale: true });
  assert.equal(decoded.depth, 16);
  assert.deepEqual(pixel(decoded, result.anchor.x - 1, result.anchor.y - 1), rgba);
});

test('APNG, fully transparent input and oversize dimensions are rejected before publishing', async t => {
  const { service, projectDir, add, items } = await fixture(t);
  const original = png(1, 1, [[0, 0, opaque]]);
  const animation = Buffer.from('000000086163544c0000000100000000b42de9a0', 'hex');
  const oversized = Buffer.from(original);
  oversized.writeUInt32BE(8193, 16);
  for (const [filename, bytes, message] of [
    ['动画.png', Buffer.concat([original.subarray(0, 33), animation, original.subarray(33)]), /动画/],
    ['透明.png', png(2, 2, []), /透明/],
    ['超宽.png', oversized, /8192/]
  ]) {
    const item = await add('game/figure/' + filename, bytes);
    await assert.rejects(service.inspect(item), message);
    await assert.rejects(service.generate({ folder: '不可见', items: [items[0], { ...item, anchor: { x: 0, y: 0 } }] }), message);
  }
  await assert.rejects(fs.lstat(path.join(projectDir, 'game/figure/不可见')), { code: 'ENOENT' });
});

test('invalid counts, selections, anchors, and destinations leave the library untouched', async t => {
  const { service, projectDir, a, b, items } = await fixture(t);
  for (const anchor of [{ x: -1, y: 0 }, { x: 5.5, y: 1 }, { x: 1, y: 6 }]) {
    await assert.rejects(service.validateSelection([{ ...a, anchor }, items[1]]));
  }
  await service.validateSelection([{ ...a, anchor: { x: 5, y: 5 } }, { ...b, anchor: { x: 0, y: 0 } }]);
  for (const selection of [[items[0]], [items[0], items[0]], Array(25).fill(items[0])]) {
    await assert.rejects(service.validateSelection(selection));
  }
  await assert.rejects(service.generate({ folder: '../其他', items }));
  await fs.mkdir(path.join(projectDir, 'game/figure/空目录'));
  await assert.rejects(service.generate({ folder: '空目录', items }));
  assert.deepEqual(await fs.readdir(path.join(projectDir, 'game/figure/空目录')), []);
  await assert.rejects(service.inspect({ path: 'game/figure/../站姿.png', revision: a.revision }));
});

test('a directory link cannot redirect inspection or generation outside the figure tree', async t => {
  const { root, projectDir, source, service, a, items } = await fixture(t);
  const outside = path.join(root, 'outside');
  await fs.mkdir(outside);
  await fs.copyFile(path.join(projectDir, a.path), path.join(outside, '外部.png'));
  await fs.symlink(outside, path.join(projectDir, 'game/figure/链接'), process.platform === 'win32' ? 'junction' : 'dir');
  const link = { path: 'game/figure/链接/外部.png', revision: a.revision };
  source.assets.push({ ...link, category: 'figure' });
  await assert.rejects(service.inspect(link));
  await assert.rejects(service.generate({ folder: '不可见', items: [items[0], { ...link, anchor: { x: 0, y: 0 } }] }));
  await assert.rejects(fs.lstat(path.join(projectDir, 'game/figure/不可见')), { code: 'ENOENT' });
});

test('a byte change during rendering cancels publication and clears the private staging directory', async t => {
  const { root, projectDir, open, items } = await fixture(t);
  let writes = 0;
  const service = open({ PNG: { sync: { read: PNG.sync.read, write: (...args) => {
    const encoded = PNG.sync.write(...args);
    if (++writes === 2) writeFileSync(path.join(projectDir, first), '作者已替换原稿');
    return encoded;
  } } } });
  await assert.rejects(service.generate({ folder: '不可见', items }), /已改变/);
  assert.deepEqual(await fs.readdir(root), ['games']);
  await assert.rejects(fs.lstat(path.join(projectDir, 'game/figure/不可见')), { code: 'ENOENT' });
  assert.equal(await fs.readFile(path.join(projectDir, first), 'utf8'), '作者已替换原稿');
});

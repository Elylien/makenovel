'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { inflateSync } = require('node:zlib');
const { validAssetSegment } = require('./config.cjs');

const prefix = 'game/figure/';
const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const maxBytes = 32 * 1024 * 1024;
const colorChunkTypes = new Set(['iCCP', 'sRGB', 'gAMA', 'cHRM', 'cICP', 'mDCV', 'cLLI']);
const digest = value => createHash('sha256').update(value).digest('hex');
const fold = value => process.platform === 'win32' ? value.toLowerCase() : value;

function dimensions(width, height) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 ||
      width > 8192 || height > 8192 || width * height > 8388608) {
    throw new Error('原图及对齐画布每边最多 8192 像素，总面积最多 8388608 像素。');
  }
}

function alignmentLayout(items) {
  if (!Array.isArray(items) || !items.length) throw new Error('请选择立绘。');
  let left = 0, top = 0, right = 0, bottom = 0;
  for (const { bounds, anchor } of items) {
    left = Math.min(left, bounds.left - anchor.x);
    top = Math.min(top, bounds.top - anchor.y);
    right = Math.max(right, bounds.right - anchor.x);
    bottom = Math.max(bottom, bounds.bottom - anchor.y);
  }
  const width = right - left, height = bottom - top;
  dimensions(width, height);
  return { width, height, anchor: { x: Math.abs(left), y: Math.abs(top) } };
}

function checkPng(bytes) {
  if (bytes.length < 33 || !bytes.subarray(0, 8).equals(signature) || bytes.readUInt32BE(8) !== 13 ||
      bytes.toString('latin1', 12, 16) !== 'IHDR') throw new Error('文件不是有效的 PNG。');
  const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20);
  dimensions(width, height);
  const idat = [], colorChunks = [];
  let complete = false;
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const length = bytes.readUInt32BE(offset), type = bytes.toString('latin1', offset + 4, offset + 8);
    const end = offset + length + 12;
    if (end > bytes.length || (type === 'IHDR' && offset !== 8)) throw new Error('PNG 数据块无效。');
    if (['acTL', 'fcTL', 'fdAT'].includes(type)) throw new Error('动画 PNG 无法用于静态立绘对齐。');
    if (colorChunkTypes.has(type)) colorChunks.push(bytes.subarray(offset, end));
    if (type === 'IDAT' && bytes[28] === 1) idat.push(bytes.subarray(offset + 8, end - 4));
    if (type === 'IEND') { complete = length === 0 && end === bytes.length; break; }
    offset = end;
  }
  if (!complete) throw new Error('PNG 数据不完整。');
  if (bytes[28] === 1) {
    // pngjs uses an uncapped inflate for Adam7. Verify its compressed stream with a limit first.
    inflateSync(Buffer.concat(idat), { maxOutputLength: (width * 8 + 14) * height });
  }
  return colorChunks;
}

function boundsOf({ data, width, height }) {
  let left = width, top = height, right = 0, bottom = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!data[(y * width + x) * 4 + 3]) continue;
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x + 1);
      bottom = y + 1;
    }
  }
  if (!right) throw new Error('立绘全部透明，无法确定可见边界。');
  return { left, top, right, bottom };
}

function relativeName(key) {
  if (typeof key !== 'string' || !key.startsWith(prefix) || !/\.png$/i.test(key) ||
      !key.slice(prefix.length).split('/').every(validAssetSegment)) throw new Error('请选择当前作品的 PNG 立绘。');
  return key.slice(prefix.length);
}

async function directory(dir) {
  if (!(await fs.lstat(dir)).isDirectory()) throw new Error('立绘路径含链接或无效目录。');
}

async function absent(dir) {
  try { await fs.lstat(dir); }
  catch (error) { if (error.code === 'ENOENT') return; throw error; }
  throw new Error('输出目录已存在，请更换名称。');
}

function render(PNG, source, anchor, layout) {
  const bitDepth = source.depth === 16 ? 16 : 8;
  const size = layout.width * layout.height * 4;
  const data = bitDepth === 16 ? new Uint16Array(size) : Buffer.alloc(size);
  const dx = layout.anchor.x - anchor.x, dy = layout.anchor.y - anchor.y;
  const left = Math.max(0, -dx), right = Math.min(source.width, layout.width - dx);
  const top = Math.max(0, -dy), bottom = Math.min(source.height, layout.height - dy);
  for (let y = top; y < bottom; y++) {
    const row = y * source.width;
    data.set(source.data.subarray((row + left) * 4, (row + right) * 4), ((y + dy) * layout.width + left + dx) * 4);
  }
  // Keep grayscale profiles paired with grayscale samples. pngjs can write
  // gAMA but drops the other color chunks, so carry the original chunks through.
  const colorType = source.color ? 6 : 4;
  const encoded = PNG.sync.write({ width: layout.width, height: layout.height, data }, { bitDepth, colorType });
  if (!source.colorChunks.length) return encoded;
  const afterHeader = 33; // signature plus IHDR
  return Buffer.concat([encoded.subarray(0, afterHeader), ...source.colorChunks, encoded.subarray(afterHeader)]);
}

function createFigureService({ projectDir, PNG, readCatalog }) {
  const project = path.resolve(projectDir), games = path.dirname(project);
  const figure = path.join(project, 'game', 'figure');
  async function checkProject() {
    await directory(games);
    await directory(project);
  }
  async function checkFigure() {
    await checkProject();
    await directory(path.join(project, 'game'));
    await directory(figure);
  }

  async function list() {
    await checkProject();
    const [catalog, actualRoot] = await Promise.all([readCatalog(), fs.realpath(games)]);
    if (catalog.gameName !== path.basename(project) || catalog.workspaceId !== digest(fold(actualRoot))) {
      throw new Error('立绘目录与当前作品资料库不匹配。');
    }
    return catalog.assets.filter(asset => asset.category === 'figure' && /\.png$/i.test(asset.path)).map(asset => {
      relativeName(asset.path);
      return { path: asset.path, revision: asset.revision };
    });
  }

  async function readBytes(item) {
    const parts = relativeName(item.path).split('/');
    await checkFigure();
    let parent = figure;
    for (const part of parts.slice(0, -1)) {
      parent = path.join(parent, part);
      await directory(parent);
    }
    const file = path.join(parent, parts.at(-1));
    const stat = await fs.lstat(file);
    if (!stat.isFile() || stat.size > maxBytes) throw new Error('请选择最大 32 MiB 的普通 PNG 文件。');
    const bytes = await fs.readFile(file);
    if (bytes.length > maxBytes || digest(bytes) !== item.revision) throw new Error('立绘文件已改变，请重新读取。');
    return bytes;
  }
  function decode(bytes) {
    const colorChunks = checkPng(bytes);
    const image = PNG.sync.read(bytes, { skipRescale: bytes[24] === 16 });
    image.colorChunks = colorChunks;
    return image;
  }
  async function inspect(item) {
    const bytes = await readBytes(item), source = decode(bytes), bounds = boundsOf(source);
    return { path: item.path, revision: item.revision, width: source.width, height: source.height, bounds,
      anchor: { x: Math.round((bounds.left + bounds.right) / 2), y: bounds.bottom },
      dataUrl: 'data:image/png;base64,' + bytes.toString('base64') };
  }
  // An existing plan already pins the validated PNG bytes. The stage only
  // needs dimensions and the pixel anchor, never an absolute path or bitmap.
  async function mark(item) {
    const bytes = await readBytes(item);
    checkPng(bytes);
    const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20);
    const { x, y } = item.anchor;
    if (![x, y].every(Number.isSafeInteger) || x < 0 || x > width || y < 0 || y > height) {
      throw new Error('锚点超出图片，请重新校准。');
    }
    return { path: item.path, width, height, anchor: { x, y } };
  }
  async function validateSelection(items) {
    if (!Array.isArray(items) || items.length < 2 || items.length > 24) throw new Error('请选择 2 到 24 张不同的立绘。');
    const catalog = new Map((await list()).map(row => [row.path, row.revision]));
    const seen = new Set(), measured = [];
    for (const item of items) {
      relativeName(item.path);
      if (seen.has(fold(item.path))) throw new Error('同一张立绘只能选择一次。');
      seen.add(fold(item.path));
      if (!catalog.has(item.path) || catalog.get(item.path) !== item.revision) throw new Error('立绘目录已改变，请刷新后重试。');
      const source = decode(await readBytes(item));
      const { x, y } = item.anchor ?? {};
      if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || x > source.width || y < 0 || y > source.height) {
        throw new Error('锚点必须是原图边界内的整数像素坐标。');
      }
      measured.push({ bounds: boundsOf(source), anchor: { x, y } });
    }
    return alignmentLayout(measured);
  }
  async function generate({ folder, items }) {
    if (!validAssetSegment(folder)) throw new Error('请输入有效的新目录名。');
    const layout = await validateSelection(items);
    const target = path.join(figure, folder);
    await absent(target);
    const stage = await fs.mkdtemp(path.join(path.dirname(games), '.makenovel-figures-'));
    const paths = [];
    try {
      for (const item of items) {
        const relative = relativeName(item.path);
        const file = path.join(stage, relative);
        const source = decode(await readBytes(item));
        await fs.mkdir(path.dirname(file), { recursive: true });
        await fs.writeFile(file, render(PNG, source, item.anchor, layout), { flag: 'wx' });
        paths.push(prefix + folder + '/' + relative);
      }
      for (const item of items) await readBytes(item);
      await checkFigure();
      await absent(target);
      await fs.rename(stage, target);
    } finally { await fs.rm(stage, { recursive: true, force: true }); }
    return { folder, ...layout, paths };
  }
  return { list, inspect, validateSelection, generate, mark };
}

module.exports = { createFigureService, alignmentLayout };

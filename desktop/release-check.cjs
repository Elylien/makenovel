'use strict';
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { promises: fs } = require('./physical-fs.cjs');
const { blockSize, fileDigest } = require('./delivery-digest.cjs');

const changed = () => new Error('交付文件已更改，请重新生成。');
const pageChanged = () => new Error('核对页在生成时被改变，请检查交付目录。');
const escapeText = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const sameFile = (a, b) => b.isFile() && a.dev === b.dev && a.ino === b.ino &&
  a.size === b.size && a.ctimeMs === b.ctimeMs && a.mtimeMs === b.mtimeMs;

// Record the complete SHA-256 and fixed-size blocks in one pass. Web Crypto
// can then check a large archive without reading the entire file into memory.
async function inspect({ location, bytes, sha256 }) {
  const before = await fs.lstat(location);
  if (!before.isFile() || !before.size || (bytes !== undefined && before.size !== bytes)) throw changed();
  const file = await fs.open(location, 'r');
  const hash = fileDigest();
  try {
    if (!sameFile(before, await file.stat())) throw changed();
    const buffer = Buffer.allocUnsafe(Math.min(before.size, blockSize));
    for (let start = 0; start < before.size; start += blockSize) {
      const length = Math.min(blockSize, before.size - start);
      let offset = 0;
      while (offset < length) {
        const { bytesRead } = await file.read(buffer, offset, length - offset, start + offset);
        if (!bytesRead) throw changed();
        offset += bytesRead;
      }
      hash.update(buffer.subarray(0, length));
    }
    const entry = hash.finish(path.basename(location));
    if (sha256 !== undefined && sha256 !== entry.sha256) throw changed();
    return { location, before, entry };
  } finally {
    await file.close();
  }
}

const badList = () => new Error('游戏目录清单无效，请重新发布。');
const isDigest = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);

// Only relative paths from the verified publication are public. Do not
// serialize the worker response, local source names or authoring receipts.
function publicFolder({ kind, entries }) {
  if (!['zip', 'directory'].includes(kind) || !Array.isArray(entries)) throw badList();
  const names = new Set();
  const files = entries.map(({ name, size, sha256, blocks }) => {
    if (typeof name !== 'string' || name.split('/').some(s => !s || s === '.' || s === '..' || /[\\:\x00-\x1f]/.test(s)) ||
        !Number.isSafeInteger(size) || size < 0 || !isDigest(sha256) || !Array.isArray(blocks) ||
        blocks.length !== Math.ceil(size / blockSize) || !Array.from(blocks).every(isDigest) ||
        (blocks.length === 1 && blocks[0] !== sha256)) throw badList();
    const key = name.normalize('NFC').toLowerCase();
    if (names.has(key)) throw badList();
    names.add(key);
    return { name, size, sha256, blocks };
  });
  if (!names.has('webgal.exe') || !names.has('resources/app.asar') ||
      (kind === 'zip' && !names.has('开始游戏.txt'))) throw badList();
  return { kind, entries: files.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0) };
}

async function buildCheckPage(product, version, inputs, inventory) {
  const marker = '<script id="catalog" type="application/json">null</script>';
  const list = '<div id="list"></div>';
  const template = await fs.readFile(path.join(__dirname, 'delivery-check.html'), 'utf8');
  const folder = inventory && publicFolder(inventory);
  if (template.split(marker).length !== 2 || template.split(list).length !== 2 || (!inputs.length && !folder)) {
    throw new Error('Invalid delivery check template.');
  }
  const names = inputs.map(({ location }) => path.basename(location).normalize('NFC').toLowerCase());
  if (new Set(names).size !== names.length) throw new Error('核对清单中的文件名重复。');
  const checked = [];
  for (const source of inputs) checked.push(await inspect(source));
  const files = checked.map(item => item.entry);
  // Only public basenames and hashes may enter the page. Neither script endings
  // nor dollar substitutions in author-controlled names may alter the markup.
  const json = JSON.stringify({ product, version, blockSize, files, folder }).replaceAll('<', '\\u003c');
  // Keep the full digests accessible even with scripting disabled. Game
  // deliveries need not ship a separate checksum file.
  const rows = items => items.map(({ name, size, sha256 }) => '<details><summary><bdi>' + escapeText(name) +
    '</bdi><small>' + size.toLocaleString('zh-CN') + ' 字节 · SHA-256</small></summary><code>' + sha256 + '</code></details>').join('\n');
  const group = folder ? '<details id="folder-list"><summary>' + (folder.kind === 'zip' ? '解压目录' : '游戏目录') +
    ' · ' + folder.entries.length + ' 个文件</summary><div>' + rows(folder.entries) + '</div></details>' : '';
  const html = template.replace(list, () => '<div id="list">' + rows(files) + '</div>' + group)
    .replace(marker, () => marker.replace('null', () => json));
  async function recheck() {
    for (const { location, before } of checked) {
      if (!sameFile(before, await fs.lstat(location))) throw changed();
    }
  }
  return { html, files, recheck };
}

// The main process supplies its last successful release. The renderer never
// supplies a source path, output filename, markup or expected digest.
async function writeReleaseCheck(result, validateParent) {
  const directory = result?.kind === 'directory';
  if (!['pack', 'zip', 'directory'].includes(result?.kind) || !isDigest(result.manifestHash) ||
      (directory ? result.location !== result.directory || !result.fileHashes
        : !isDigest(result.sha256) || !Number.isSafeInteger(result.bytes))) {
    throw new Error('请先生成轻量作品包、Windows 目录或 Windows ZIP。');
  }
  const parent = path.dirname(result.location);
  const validate = async () => {
    if (path.relative(parent, await validateParent(parent)) || path.relative(parent, await fs.realpath(parent))) {
      throw new Error('交付位置已改变。');
    }
  };
  const inputs = directory ? [] : [result];
  if (result.creditsFile) {
    if (result.kind !== 'pack' || result.creditsFile !== result.location + '-署名.txt' ||
        !isDigest(result.creditsSha256)) throw new Error('请重新核对公开署名。');
    inputs.push({ location: result.creditsFile, sha256: result.creditsSha256 });
  }
  await validate();
  let folder;
  if (result.kind !== 'pack') {
    const { snapshot, sameHashes } = require('./deliver-export.cjs');
    if (directory) {
      const entries = [];
      sameHashes(await snapshot(result.location, false, entries), result.fileHashes, '交付目录');
      folder = { kind: 'directory', entries };
    } else {
      // The ZIP includes instructions even when the retained play copy does not.
      const guide = createHash('sha256').update(require('./deliver-zip.cjs').INSTRUCTIONS).digest('hex');
      if (!Array.isArray(result.directoryFiles)) throw badList();
      const hashes = Object.fromEntries(result.directoryFiles.map(file => [file.name, file.sha256]));
      sameHashes(hashes, { ...result.fileHashes, '开始游戏.txt': guide }, '解压目录清单');
      folder = { kind: 'zip', entries: result.directoryFiles };
    }
  }
  const label = { pack: '轻量作品包', zip: 'Windows ZIP', directory: 'Windows 目录' }[result.kind];
  const { html, recheck } = await buildCheckPage(label, result.manifestHash.slice(0, 12), inputs, folder);
  const target = result.location + '-核对.html';
  const temporary = path.join(parent, '.makenovel-check-' + randomUUID() + '.tmp');
  await validate();
  const file = await fs.open(temporary, 'wx');
  let identity;
  const owned = stat => stat.isFile() && identity?.ino && stat.ino === identity.ino && stat.dev === identity.dev;
  const matches = async (name, requireOwned) => {
    const stat = await fs.lstat(name, { bigint: true });
    return stat.isFile() && (!requireOwned || owned(stat)) && stat.size === BigInt(Buffer.byteLength(html)) &&
      await fs.readFile(name, 'utf8') === html;
  };
  try {
    identity = await file.stat({ bigint: true });
    await file.writeFile(html);
    await file.sync();
    await validate();
    await recheck();
    if (directory) {
      const { snapshot, sameHashes } = require('./deliver-export.cjs');
      sameHashes(await snapshot(result.location), result.fileHashes, '交付目录');
      await validate();
    }
    if (!await matches(temporary, true)) throw pageChanged();
    try {
      await fs.link(temporary, target);
      if (!await matches(target, true)) throw pageChanged();
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      if (!await matches(target, false)) throw new Error('同名核对页内容不同，未覆盖。');
    }
    return target;
  } finally {
    // A sync client can replace the path while the source files are checked.
    // Keep the handle open until the identity check to prevent inode reuse.
    try {
      const current = await fs.lstat(temporary, { bigint: true }).catch(error => {
        if (error.code !== 'ENOENT') throw error;
      });
      if (current && owned(current)) await fs.unlink(temporary);
    } finally {
      await file.close();
    }
  }
}

module.exports = { buildCheckPage, writeReleaseCheck };

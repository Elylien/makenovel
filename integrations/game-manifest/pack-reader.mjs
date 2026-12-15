import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { canonicalManifestPayload, MANIFEST_PATH, readGameInfo, validateManifest } from './manifest.mjs';

// v1: 8-byte magic, uint32LE format version, uint32LE manifest length, compact
// UTF-8 sealed manifest, then each file in manifest order. No executable engine,
// path extraction, compression or second, possibly divergent, file index.
const MAGIC = Buffer.from('MNPACK\r\n');
const PREFIX = 16;
const MAX_MANIFEST = 16 * 1024 * 1024;
const CHUNK = 256 * 1024;
const CONFIG = 'game/config.txt';
const CONTENT = new Set([
  '.txt', '.json', '.css', '.scss', '.md', '.csv', '.xml', '.vtt', '.srt',
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.avif', '.ico', '.svg', '.apng',
  '.ttf', '.otf', '.woff', '.woff2', '.wav', '.mp3', '.ogg', '.oga', '.opus',
  '.m4a', '.aac', '.flac', '.webm', '.mp4', '.m4v', '.ogv', '.mov',
  '.atlas', '.skel', '.moc', '.moc3', '.mtn', '.physics', '.pose', '.exp', '.bin',
]);

export function packHeader(manifest) {
  validateManifest(manifest);
  let hasStart = false;
  for (const entry of manifest.files) {
    if (!entry.path.isWellFormed() || !CONTENT.has(path.posix.extname(entry.path).toLowerCase())) {
      throw new Error(`作品包不支持此文件，请检查 game 目录或改用独立 EXE：${entry.path}`);
    }
    if (entry.path === CONFIG && entry.size > 2 * 1024 * 1024) throw new Error('作品包的配置文件不能超过 2 MiB。');
    if (entry.path === 'game/scene/start.txt' && entry.size) hasStart = true;
  }
  if (!hasStart) throw new Error('需要非空的开场剧本 game/scene/start.txt。');
  const data = Buffer.from(JSON.stringify({ ...JSON.parse(canonicalManifestPayload(manifest)), manifestHash: manifest.manifestHash }));
  if (data.length > MAX_MANIFEST) throw new Error('作品版本清单超过 16 MiB，无法打包。');
  const prefix = Buffer.alloc(PREFIX);
  MAGIC.copy(prefix);
  prefix.writeUInt32LE(1, 8);
  prefix.writeUInt32LE(data.length, 12);
  return Buffer.concat([prefix, data]);
}

async function readExactly(handle, position, length) {
  const data = Buffer.allocUnsafe(length);
  let offset = 0;
  while (offset < length) {
    const { bytesRead } = await handle.read(data, offset, length - offset, position + offset);
    if (!bytesRead) throw new Error('作品包不完整，请重新下载或制作。');
    offset += bytesRead;
  }
  return data;
}

async function* chunks(handle, position, length) {
  while (length > 0) {
    const size = Math.min(CHUNK, length);
    yield await readExactly(handle, position, size);
    position += size;
    length -= size;
  }
}

function readIndex(header) {
  let manifest;
  try {
    manifest = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(header.subarray(PREFIX)));
    if (!packHeader(manifest).equals(header)) throw new Error('Non-canonical manifest');
  } catch (cause) {
    if (cause.code === 'INCOMPATIBLE_RUNTIME' || cause.code === 'UNKNOWN_SCHEMA') {
      throw new Error('作品需要其他版本的 MakeNovel Player，请检查播放器版本。');
    }
    throw new Error('作品包的版本清单无效，无法核对内容。', { cause });
  }
  return manifest;
}

// A successful open pins the verified file handle. Every request uses explicit
// offsets, so simultaneous scene reads and media seeks have no shared cursor.
export async function openPack(filename, { onProgress = () => {}, signal } = {}) {
  const stat = await fs.lstat(filename);
  if (!stat.isFile()) throw new Error('请选择普通的 .mnpkg 作品包文件。');
  const handle = await fs.open(filename, 'r');
  try {
    async function checkFile() {
      const current = await handle.stat();
      if (!current.isFile() || stat.ino !== current.ino || stat.dev !== current.dev ||
          stat.size !== current.size || stat.mtimeMs !== current.mtimeMs || stat.ctimeMs !== current.ctimeMs) {
        throw new Error('使用中的作品包发生了变化，请重新打开。');
      }
    }
    await checkFile();
    const prefix = await readExactly(handle, 0, PREFIX);
    if (!prefix.subarray(0, 8).equals(MAGIC)) throw new Error('无法识别这个文件，请打开由 MakeNovel Studio 制作的 .mnpkg 作品包。');
    if (prefix.readUInt32LE(8) !== 1) throw new Error('暂不支持此作品包格式，请检查播放器版本。');
    const length = prefix.readUInt32LE(12);
    if (!length || length > MAX_MANIFEST || length + PREFIX > stat.size) throw new Error('作品包的清单长度无效。');
    const header = Buffer.concat([prefix, await readExactly(handle, PREFIX, length)]);
    const manifest = readIndex(header);
    const entries = new Map([[MANIFEST_PATH, { offset: PREFIX, size: length }]]);
    let offset = header.length;
    for (const file of manifest.files) {
      entries.set(file.path, { offset, size: file.size });
      offset += file.size;
      if (!Number.isSafeInteger(offset) || offset > stat.size) throw new Error('作品包不完整，请重新下载或制作。');
    }
    if (offset !== stat.size) throw new Error('作品包包含清单外的数据。');

    const digest = createHash('sha256').update(header);
    let info;
    for (const file of manifest.files) {
      signal?.throwIfAborted();
      const { offset, size } = entries.get(file.path);
      const hash = createHash('sha256');
      const config = [];
      let read = 0;
      for await (const chunk of chunks(handle, offset, size)) {
        signal?.throwIfAborted();
        hash.update(chunk);
        digest.update(chunk);
        if (file.path === CONFIG) config.push(chunk);
        read += chunk.length;
        onProgress(offset + read, stat.size);
      }
      if (hash.digest('hex') !== file.sha256) throw new Error(`作品包内容损坏，请重新获取：${file.path}`);
      if (file.path === CONFIG) {
        info = readGameInfo(Buffer.concat(config));
        if (info.gameKey !== manifest.gameKey) throw new Error('作品配置与封存身份不一致。');
      }
    }
    await checkFile();
    const summary = {
      title: info.title || manifest.gameKey, description: info.description,
      projectId: manifest.projectId, manifestHash: manifest.manifestHash, bytes: stat.size,
      fileCount: manifest.files.length, sha256: digest.digest('hex'),
    };
    return {
      summary,
      size: name => entries.get(name)?.size,
      async *read(name, start = 0, end = entries.get(name)?.size) {
        const item = entries.get(name);
        if (!item || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) ||
            start < 0 || end < start || end > item.size) throw new Error('无效的作品文件读取范围。');
        await checkFile();
        yield* chunks(handle, item.offset + start, end - start);
      },
      close: () => handle.close(),
    };
  } catch (error) {
    await handle.close();
    throw error;
  }
}

export async function verifyPack(filename) {
  const pack = await openPack(filename);
  try { return pack.summary; }
  finally { await pack.close(); }
}

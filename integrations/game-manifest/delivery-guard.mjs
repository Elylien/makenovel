import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { assertPlainDirectory } from './manifest.mjs';
import { isReviewRecord } from './public-files.cjs';
export { isInternalMaterial, assertPublicFiles } from './public-files.cjs';

const hash = input => createHash('sha256').update(input).digest('hex');
const invalid = () => Object.assign(new Error('素材移动记录不可读，请在素材管理中检查恢复记录。'), { code: 'MOVE_HISTORY_UNAVAILABLE' });

// Only game files in a just-verified inventory are eligible for this pass.
export async function reviewRecords(root, files) {
  const names = new Set();
  const buffer = Buffer.alloc(4096);
  for (const item of files) {
    if (!/\.json$/i.test(item.path)) continue;
    const filename = path.join(root, item.path);
    await assertPlainDirectory(path.dirname(filename));
    const info = await fs.lstat(filename);
    if (!info.isFile() || info.size !== item.size) throw Object.assign(new Error('文件已变化，请重新检查。'), { code: 'SOURCE_CHANGED' });
    const handle = await fs.open(filename, 'r');
    try {
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
      if (isReviewRecord(buffer.subarray(0, bytesRead))) names.add(item.path);
    } finally { await handle.close(); }
  }
  return names;
}

async function stat(file) {
  try { return await fs.lstat(file, { bigint: true }); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
}
async function directory(dir) {
  const info = await stat(dir);
  if (!info) return false;
  if (!info.isDirectory() || info.isSymbolicLink()) throw invalid();
  return true;
}

// Read-only counterpart of Terre MoveStore and BatchJournal. Only published
// journals (content-addressed directories) affect a build, not staging copies.
// Inspect all entries. A UI history slice cannot certify a saved project.
async function checkJournal(dir, id, version, workspaceId, gameName) {
  if (!await directory(dir)) throw invalid();
  const file = path.join(dir, 'record.json');
  const info = await stat(file);
  if (!info?.isFile() || info.nlink !== 1n || info.size > (version === 1 ? 262144n : 2097152n)) throw invalid();
  const bytes = await fs.readFile(file);
  if (hash(bytes) !== id) throw invalid();
  const record = JSON.parse(bytes.toString('utf8'));
  if (record?.version !== version || record.workspaceId !== workspaceId || record.gameName !== gameName ||
      !Array.isArray(record.files) || typeof record.path !== 'string' || typeof record.destination !== 'string' ||
      (version === 2 && !Array.isArray(record.mappings))) throw invalid();
  for (const flag of ['restored', 'restoring', 'complete']) {
    const marker = await stat(path.join(dir, flag));
    if (!marker) continue;
    if (!marker.isFile() || marker.size !== 0n || marker.nlink !== 1n) throw invalid();
    if (flag !== 'restoring') return;
    break;
  }
  throw Object.assign(new Error('素材移动未完成，请先在素材管理中恢复。'), { code: 'MOVE_PENDING' });
}

export async function assertMovesSettled(root) {
  try {
    const canonical = await fs.realpath(root);
    const games = path.dirname(canonical), gameName = path.basename(canonical);
    const base = path.join(path.dirname(games), '.makenovel-asset-moves');
    if (!await directory(base)) return;
    const workspaceId = hash(process.platform === 'win32' ? games.toLowerCase() : games);
    const home = path.join(base, hash(JSON.stringify([workspaceId, gameName])));
    if (!await directory(home)) return;
    for (const dir of [home, path.join(home, 'batches')]) {
      if (dir !== home && !await directory(dir)) continue;
      for (const id of await fs.readdir(dir)) {
        if (/^[a-f0-9]{64}$/.test(id)) await checkJournal(path.join(dir, id), id, dir === home ? 1 : 2, workspaceId, gameName);
      }
    }
  } catch (error) {
    if (error.code === 'MOVE_PENDING') throw error;
    throw invalid();
  }
}

export function publicationError(error) {
  if (error.code === 'EEXIST') return new Error('目标文件已存在，原文件已保留。请选择新名称。');
  if (['EOPNOTSUPP', 'ENOTSUP', 'ENOSYS', 'EPERM', 'EACCES', 'EXDEV', 'EINVAL', 'EROFS'].includes(error.code)) {
    return new Error('无法发布文件。请检查写入权限，选择支持硬链接的本地目录（如 NTFS）。' + error.code);
  }
  return error;
}

// Test the exact exclusive publication primitive before replacing a seal or
// producing a large archive. Never remove a colliding path or another file.
export async function probeDeliveryDirectory(parent, hardLink = true) {
  await assertPlainDirectory(parent);
  const file = path.join(parent, '.makenovel-test-' + randomUUID());
  const owned = [];
  let handle, original;
  try {
    handle = await fs.open(file, 'wx');
    original = await handle.stat({ bigint: true });
    owned.push(file);
    if (hardLink) {
      await fs.link(file, file + '.link');
      owned.push(file + '.link');
    }
  } catch (error) {
    if (hardLink) throw publicationError(error);
    throw new Error('无法写入交付目录，请检查目录权限。' + (error.code ?? ''));
  } finally {
    await handle?.close();
    let failed = false;
    for (const name of owned.reverse()) {
      try {
        await assertPlainDirectory(parent);
        const current = await stat(name);
        if (!current) continue;
        if (!current.isFile() || !original.ino || original.ino !== current.ino || original.dev !== current.dev || current.size !== 0n) {
          failed = true;
          continue;
        }
        await fs.unlink(name);
      } catch { failed = true; }
    }
    if (failed) throw new Error('交付目录已变化，无法清理测试文件。请检查目录后重试。');
  }
}

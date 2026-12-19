import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

const MAX_RECENT = 30;
const validId = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
export const isPackPath = name => typeof name === 'string' && path.isAbsolute(name)
  && path.extname(name).toLowerCase() === '.mnpkg' && !name.includes('\0');
const short = (value, max) => value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);

export function packageArgument(argv, cwd) {
  const file = argv.slice(1).find(name => !name.startsWith('-') && path.extname(name).toLowerCase() === '.mnpkg');
  return file ? path.resolve(cwd, file) : null;
}

export function createLibrary(root) {
  const filename = path.join(root, 'recent.json');
  let entries = [];
  let pending = Promise.resolve();
  const changed = new Set();
  async function load() {
    try {
      const data = JSON.parse(await fs.readFile(filename, 'utf8'));
      if (!data || data.version !== 1 || !Array.isArray(data.entries) || !data.entries.every(entry =>
        entry && validId(entry.id) && isPackPath(entry.path) && typeof entry.title === 'string' &&
        typeof entry.description === 'string' && Number.isSafeInteger(entry.bytes) && entry.bytes > 0 &&
        typeof entry.playedAt === 'string' && Number.isFinite(Date.parse(entry.playedAt)))) throw new Error('Invalid history');
      entries = data.entries.slice(0, MAX_RECENT);
    } catch (error) {
      if (error.code === 'ENOENT') return;
      if (!(error instanceof SyntaxError) && error.message !== 'Invalid history') throw error;
      await fs.rename(filename, path.join(root, `recent-unreadable-${randomUUID()}.json`));
      return '最近游玩记录无法读取，已保留原文件。重新打开作品包即可找回对应进度。';
    }
  }
  async function replace(next) {
    const temporary = path.join(root, `recent-${randomUUID()}.tmp`);
    await fs.writeFile(temporary, JSON.stringify({ version: 1, entries: next }, null, 2) + '\n', { flag: 'wx' });
    try { await fs.rename(temporary, filename); }
    catch (error) { await fs.unlink(temporary).catch(() => {}); throw error; }
    entries = next;
  }

  // Apply each change to the latest committed list, even if another click
  // arrived while the preceding rename was still in progress.
  function update(change) {
    const written = pending.then(() => replace(change(entries)));
    pending = written.catch(() => {});
    return written;
  }

  return {
    load,
    find: id => entries.find(item => item.id === id),
    markChanged: id => changed.add(id),
    async list() {
      const seen = new Set();
      return Promise.all(entries.map(async item => {
        const key = process.platform === 'win32' ? item.path.toLowerCase() : item.path;
        const replaced = seen.has(key) || changed.has(item.id);
        seen.add(key);
        const available = !replaced && await fs.lstat(item.path).then(stat => stat.isFile() && stat.size === item.bytes, () => false);
        return { ...item, basename: path.basename(item.path), available };
      }));
    },
    async remember(file, summary) {
      if (!isPackPath(file) || !validId(summary.manifestHash)) throw new Error('作品包路径或版本无效。');
      const entry = {
        id: summary.manifestHash, title: short(summary.title, 160), description: short(summary.description, 360),
        bytes: summary.bytes, playedAt: new Date().toISOString(), path: file,
      };
      await update(list => [entry, ...list.filter(item => item.id !== entry.id)].slice(0, MAX_RECENT));
      changed.delete(entry.id);
    },
    async forget(id) {
      await update(list => list.filter(item => item.id !== id));
      changed.delete(id);
    },
  };
}

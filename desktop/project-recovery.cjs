'use strict';
const { promises: fs, createReadStream, constants } = require('./physical-fs.cjs');
const { createHash, randomUUID } = require('node:crypto');
const path = require('node:path');
const { validProjectName, projectNamePrefix } = require('./config.cjs');
const { isWithin } = require('./import-game.cjs');

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const hash = value => createHash('sha256').update(value).digest('hex');
const sameName = (a, b) => a.toLowerCase() === b.toLowerCase();

async function statIfPresent(file) {
  try { return await fs.lstat(file); }
  catch (error) { if (error.code !== 'ENOENT') throw error; return null; }
}

async function directory(root, create = false) {
  if (create) await fs.mkdir(root, { recursive: true });
  const stat = await fs.lstat(root);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error(`请选择普通目录：${root}`);
  return fs.realpath(root);
}

// The index includes empty directories. Its keys come exclusively from the disk walk.
async function scanTree(source, destination) {
  const root = await directory(source);
  const files = new Map(), directories = [];
  let byteCount = 0;
  async function visit(relative) {
    const absolute = path.join(root, relative);
    if (!isWithin(root, await fs.realpath(absolute))) throw new Error(`作品路径发生改变：${relative}`);
    for (const entry of (await fs.readdir(absolute)).sort()) {
      const key = relative ? `${relative}/${entry}` : entry;
      const input = path.join(root, key);
      const stat = await fs.lstat(input);
      if (stat.isSymbolicLink() || !isWithin(root, await fs.realpath(input))) throw new Error(`作品含有链接：${key}`);
      if (stat.isDirectory()) {
        directories.push(key);
        if (destination) await fs.mkdir(path.join(destination, key));
        await visit(key);
      } else if (stat.isFile()) {
        const output = destination ? path.join(destination, key) : input;
        if (destination) await fs.copyFile(input, output, constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE);
        const digest = createHash('sha256');
        for await (const chunk of createReadStream(output)) {
          digest.update(chunk);
          byteCount += chunk.length;
        }
        files.set(key, digest.digest('hex'));
      } else throw new Error(`作品包含不支持的文件：${key}`);
    }
  }
  await visit('');
  return { directories, files, byteCount, fingerprint: hash(JSON.stringify([directories, [...files]])) };
}

function createRecoveryStore({ authorRoot, vaultRoot }) {
  const gamesRoot = path.join(authorRoot, 'games');
  function gamePath(name) {
    if (!validProjectName(name) || name.startsWith('.')) throw new Error('请输入有效的作品文件夹名称。');
    return path.join(gamesRoot, name);
  }
  async function receipt(id) {
    if (typeof id !== 'string' || !uuid.test(id)) throw new Error('还原点编号无效。');
    await directory(vaultRoot);
    const folder = await directory(path.join(vaultRoot, id));
    const file = path.join(folder, 'checkpoint.json');
    if (!(await fs.lstat(file)).isFile()) throw new Error('还原点记录无法读取。');
    const record = JSON.parse(await fs.readFile(file, 'utf8'));
    if (![1, 2].includes(record.version) || record.id !== id || !validProjectName(record.gameName)
      || typeof record.label !== 'string' || !Number.isFinite(Date.parse(record.createdAt))
      || !Number.isSafeInteger(record.fileCount) || !Number.isSafeInteger(record.byteCount)
      || !/^[a-f0-9]{64}$/.test(record.fingerprint)) throw new Error('还原点记录损坏。');
    return record;
  }
  function summary({ id, gameName, label, createdAt, fileCount, byteCount }) {
    return { id, gameName, label, createdAt, fileCount, byteCount };
  }
  async function list(gameName = null) {
    if (!await statIfPresent(vaultRoot)) return [];
    const vault = await directory(vaultRoot);
    const records = [];
    for (const entry of await fs.readdir(vault, { withFileTypes: true })) {
      if (!uuid.test(entry.name)) continue;
      try {
        const record = await receipt(entry.name);
        if (!gameName || sameName(record.gameName, gameName)) records.push(summary(record));
      } catch {
        if (!gameName) records.push({ id: entry.name, gameName: '未知作品', label: '还原点记录损坏', createdAt: '', fileCount: 0, byteCount: 0 });
      }
    }
    return records.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  async function create(gameName, label = '') {
    const source = gamePath(gameName);
    if (typeof label !== 'string' || label.trim().length > 120) throw new Error('还原点备注最多 120 个字符。');
    const games = await directory(gamesRoot);
    const vault = await directory(vaultRoot, true);
    if (isWithin(games, vault) || isWithin(vault, games)) throw new Error('恢复仓和作品库需要独立的目录。');
    const stage = await fs.mkdtemp(path.join(vault, '.creating-'));
    try {
      const copy = path.join(stage, 'project');
      await fs.mkdir(copy);
      const stored = await scanTree(source, copy);
      if (!stored.files.has('game/config.txt')) throw new Error('作品缺少 game/config.txt。');
      if ((await scanTree(source)).fingerprint !== stored.fingerprint) throw new Error('复制期间作品已改变，请重新建立还原点。');
      const id = randomUUID(), createdAt = new Date().toISOString();
      const record = { version: 2, id, gameName, label: label.trim(), createdAt,
        fileCount: stored.files.size, byteCount: stored.byteCount, fingerprint: stored.fingerprint };
      await fs.writeFile(path.join(stage, 'checkpoint.json'), JSON.stringify(record), { flag: 'wx' });
      await fs.rename(stage, path.join(vault, id));
      return summary(record);
    } finally { await fs.rm(stage, { recursive: true, force: true }); }
  }
  async function verified(record, destination) {
    const index = await scanTree(path.join(vaultRoot, record.id, 'project'), destination);
    if (index.fingerprint !== record.fingerprint || index.files.size !== record.fileCount || index.byteCount !== record.byteCount) {
      throw new Error('还原点文件未通过完整性校验。请使用其他还原点。');
    }
    return index;
  }
  async function suggestedName(gameName) {
    const base = `${projectNamePrefix(gameName, 220)}-恢复`;
    let name = base;
    for (let i = 2; await statIfPresent(gamePath(name)); i++) name = `${base}-${i}`;
    return name;
  }
  async function preview(id) {
    const record = await receipt(id);
    const saved = await verified(record);
    const result = { checkpoint: summary(record), added: [], changed: [], removed: [], sourceMissing: false,
      suggestedName: await suggestedName(record.gameName) };
    if (record.version === 1) {
      const unpacked = saved.directories.filter(key => key.toLowerCase().endsWith('.asar'));
      if (unpacked.length) result.archiveWarning = '旧版还原点将以下 .asar 路径记录为目录，恢复副本也会保留这些目录。如果它们原本是归档文件，请从原作取回：' + unpacked.join('、');
    }
    const original = gamePath(record.gameName);
    try {
      if (!await statIfPresent(original)) { result.sourceMissing = true; return result; }
      await directory(gamesRoot);
      const current = await scanTree(original);
      for (const [file, digest] of current.files) {
        if (!saved.files.has(file)) result.added.push(file);
        else if (saved.files.get(file) !== digest) result.changed.push(file);
      }
      for (const file of saved.files.keys()) if (!current.files.has(file)) result.removed.push(file);
    } catch (error) { result.comparisonWarning = `当前作品无法对照：${error.message}。还原点已通过校验，可恢复为副本。`; }
    return result;
  }
  async function restore(id, name) {
    const destination = gamePath(name);
    const record = await receipt(id);
    if (sameName(record.gameName, name)) throw new Error('请给恢复副本选择新的作品名称。');
    await directory(gamesRoot, true);
    async function checkAvailable() {
      if (await statIfPresent(destination)) throw new Error(`作品“${name}”已存在，请更换副本名称。`);
    }
    await checkAvailable();
    const stagingRoot = await directory(path.join(authorRoot, '.makenovel-recovery-imports'), true);
    const stage = await fs.mkdtemp(path.join(stagingRoot, 'copy-'));
    try {
      await verified(record, stage);
      await checkAvailable();
      await fs.rename(stage, destination);
      return { name, fileCount: record.fileCount };
    } finally { await fs.rm(stage, { recursive: true, force: true }); }
  }
  return { list, create, preview, restore };
}

module.exports = { createRecoveryStore };

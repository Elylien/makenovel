'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { createReadStream } = require('node:fs');

function isWithin(parent, child) {
  const relative = path.relative(parent, child);
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

async function listRegularFiles(root, relative = '') {
  const entries = await fs.readdir(path.join(root, relative), { withFileTypes: true });
  const result = [];
  for (const entry of entries) {
    const item = path.join(relative, entry.name);
    if (entry.isSymbolicLink()) throw new Error(`作品包含链接，未导入：${item}`);
    if (entry.isDirectory()) result.push(...await listRegularFiles(root, item));
    else if (entry.isFile()) result.push(item);
    else throw new Error(`作品包含不支持的文件类型：${item}`);
  }
  return result.sort();
}

async function digest(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

async function importGame(source, gamesRoot) {
  const sourceStat = await fs.lstat(source);
  if (!sourceStat.isDirectory() || sourceStat.isSymbolicLink()) throw new Error('请选择普通作品文件夹。');
  const resolvedSource = await fs.realpath(source);
  await fs.mkdir(gamesRoot, { recursive: true });
  const resolvedGames = await fs.realpath(gamesRoot);
  if (isWithin(resolvedSource, resolvedGames) || isWithin(resolvedGames, resolvedSource)) {
    throw new Error('作品已位于当前作品库中，或所选文件夹包含作品库。请选择外部作品文件夹。');
  }
  const name = path.basename(resolvedSource);
  if (!name || name.startsWith('.') || /[<>:"|?*]/.test(name)) throw new Error('作品文件夹名称不受支持。');
  const files = await listRegularFiles(resolvedSource);
  if (!files.includes(path.join('game', 'config.txt'))) throw new Error('不是可识别的作品：缺少 game/config.txt。');
  const destination = path.join(resolvedGames, name);
  const duplicateError = () => new Error(`作品“${name}”已存在，未覆盖。请先重命名待导入的文件夹。`);
  if (await fs.lstat(destination).catch(error => { if (error.code !== 'ENOENT') throw error; })) throw duplicateError();
  // Keep incomplete copies outside the visible library. Publishing is one
  // directory rename on the same volume; Windows refuses existing targets.
  const stagingRoot = path.join(path.dirname(resolvedGames), '.makenovel-imports');
  await fs.mkdir(stagingRoot, { recursive: true });
  const staging = await fs.mkdtemp(path.join(stagingRoot, 'work-'));
  const sourceHashes = new Map();
  try {
    for (const relative of files) {
      const input = path.join(resolvedSource, relative);
      const stat = await fs.lstat(input);
      if (!stat.isFile() || stat.isSymbolicLink() || !isWithin(resolvedSource, await fs.realpath(input))) throw new Error(`导入期间文件类型发生变化：${relative}`);
      const hash = await digest(input);
      sourceHashes.set(relative, hash);
      const output = path.join(staging, relative);
      await fs.mkdir(path.dirname(output), { recursive: true });
      await fs.copyFile(input, output, require('node:fs').constants.COPYFILE_EXCL);
      if (await digest(output) !== hash) throw new Error(`导入期间文件已改变：${relative}`);
    }
    if (JSON.stringify(await listRegularFiles(resolvedSource)) !== JSON.stringify(files)) throw new Error('导入期间作品文件列表已改变，请停止修改后重试。');
    for (const [relative, hash] of sourceHashes) {
      if (await digest(path.join(resolvedSource, relative)) !== hash) throw new Error(`导入期间文件已改变：${relative}`);
    }
    if (await fs.lstat(destination).catch(error => { if (error.code !== 'ENOENT') throw error; })) throw duplicateError();
    await fs.rename(staging, destination);
    return { name, destination, fileCount: files.length };
  } catch (error) {
    // Never clean a visible work: only this invocation's private staging tree.
    if (isWithin(stagingRoot, staging)) await fs.rm(staging, { recursive: true, force: true });
    throw error;
  }
}

module.exports = { importGame, isWithin, listRegularFiles };

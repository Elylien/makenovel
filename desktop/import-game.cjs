'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { createReadStream } = require('node:fs');

function isWithin(parent, child) {
  const relative = path.relative(parent, child);
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

async function listRegularFiles(root, relative = '', directories = []) {
  const entries = await fs.readdir(path.join(root, relative), { withFileTypes: true });
  const result = [];
  for (const entry of entries) {
    const item = path.join(relative, entry.name);
    if (entry.isSymbolicLink()) throw new Error(`作品包含链接，未导入：${item}`);
    if (entry.isDirectory()) {
      directories.push(item);
      result.push(...await listRegularFiles(root, item, directories));
    }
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

// Copy the complete tree, including empty asset directories. Call verifySource just
// before publishing: callers may need to transform the private copy first.
async function copyProjectTree(source, staging) {
  const directories = [];
  const files = await listRegularFiles(source, '', directories);
  if (!files.includes(path.join('game', 'config.txt'))) throw new Error('不是可识别的作品：缺少 game/config.txt。');
  const hashes = new Map();
  directories.sort();
  for (const directory of directories) await fs.mkdir(path.join(staging, directory), { recursive: true });
  async function sourceDigest(relative) {
    const input = path.join(source, relative);
    const stat = await fs.lstat(input);
    if (!stat.isFile() || stat.isSymbolicLink() || !isWithin(source, await fs.realpath(input))) {
      throw new Error(`复制期间文件类型发生变化：${relative}`);
    }
    return digest(input);
  }
  for (const relative of files) {
    const hash = await sourceDigest(relative);
    const output = path.join(staging, relative);
    await fs.copyFile(path.join(source, relative), output, require('node:fs').constants.COPYFILE_EXCL);
    if (await digest(output) !== hash) throw new Error(`复制期间文件已改变：${relative}`);
    hashes.set(relative, hash);
  }
  async function verifySource() {
    const latestDirectories = [];
    const current = await listRegularFiles(source, '', latestDirectories);
    if (JSON.stringify(current) !== JSON.stringify(files) || JSON.stringify(latestDirectories.sort()) !== JSON.stringify(directories)) {
      throw new Error('复制期间作品文件列表已改变，请停止修改后重试。');
    }
    for (const [relative, hash] of hashes) {
      if (await sourceDigest(relative) !== hash) throw new Error(`复制期间文件已改变：${relative}`);
    }
  }
  return { files, verifySource };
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
  const destination = path.join(resolvedGames, name);
  const duplicateError = () => new Error(`作品“${name}”已存在，未覆盖。请先重命名待导入的文件夹。`);
  if (await fs.lstat(destination).catch(error => { if (error.code !== 'ENOENT') throw error; })) throw duplicateError();
  // Keep incomplete copies outside the visible library. Publishing is one
  // directory rename on the same volume; Windows refuses existing targets.
  const stagingRoot = path.join(path.dirname(resolvedGames), '.makenovel-imports');
  await fs.mkdir(stagingRoot, { recursive: true });
  const staging = await fs.mkdtemp(path.join(stagingRoot, 'work-'));
  try {
    const { files, verifySource } = await copyProjectTree(resolvedSource, staging);
    await verifySource();
    if (await fs.lstat(destination).catch(error => { if (error.code !== 'ENOENT') throw error; })) throw duplicateError();
    await fs.rename(staging, destination);
    return { name, destination, fileCount: files.length };
  } catch (error) {
    // Never clean a visible work: only this invocation's private staging tree.
    if (isWithin(stagingRoot, staging)) await fs.rm(staging, { recursive: true, force: true });
    throw error;
  }
}

module.exports = { importGame, isWithin, listRegularFiles, copyProjectTree };

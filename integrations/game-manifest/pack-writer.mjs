import fs from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { assertPlainDirectory, verifyGame } from './manifest.mjs';
import { packHeader, verifyPack } from './pack-reader.mjs';

function contains(root, name) {
  const relative = path.relative(root, name);
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

// The command line may not have a Studio library. A destination can also
// belong to a project in another library, including an unsealed project.
export async function checkDeliveryDirectory(parent, gamesRoot) {
  const destination = await fs.realpath(parent);
  if (gamesRoot && contains(await fs.realpath(gamesRoot), destination)) {
    throw new Error('请在作品库外选择保存位置，避免把交付文件写回工程。');
  }
  for (let dir = destination; path.dirname(dir) !== dir; dir = path.dirname(dir)) {
    if (path.basename(dir).toLowerCase() !== 'game') continue;
    const config = await fs.lstat(path.join(dir, 'config.txt')).catch(error => {
      if (error.code !== 'ENOENT') throw error;
    });
    if (config) throw new Error('请在作品库外选择保存位置，避免更改其他作品的内容。');
  }
  return destination;
}

export async function requireSharedEngine(root) {
  try { await fs.lstat(path.join(root, 'index.html')); }
  catch (error) { if (error.code === 'ENOENT') return; throw error; }
  throw new Error('此作品自带引擎。为保留定制功能，请在编辑器中导出独立 EXE。');
}

export async function writePack({ gameRoot, output, gamesRoot, expectedHash }) {
  const root = await assertPlainDirectory(gameRoot);
  await requireSharedEngine(root);
  const filename = path.resolve(output);
  if (path.extname(filename).toLowerCase() !== '.mnpkg') throw new Error('作品包文件名应以 .mnpkg 结尾。');
  const parent = await assertPlainDirectory(path.dirname(filename));
  const actualParent = await checkDeliveryDirectory(parent, gamesRoot);
  if (contains(await fs.realpath(root), actualParent)) {
    throw new Error('请在作品库外选择保存位置，避免把作品包写回工程。');
  }
  const manifest = await verifyGame(root);
  if (expectedHash && manifest.manifestHash !== expectedHash) throw new Error('选择位置期间封存版本已变更，请重新确认。');
  const header = packHeader(manifest);
  const temporary = path.join(parent, `.makenovel-pack-${randomUUID()}.partial`);
  const target = await fs.open(temporary, 'wx');
  try {
    try {
      await target.writeFile(header);
      for (const item of manifest.files) {
        const source = path.join(root, item.path);
        await assertPlainDirectory(path.dirname(source));
        const stat = await fs.lstat(source);
        if (!stat.isFile() || stat.size !== item.size) throw new Error(`打包时文件发生变化：${item.path}`);
        for await (const chunk of createReadStream(source, { highWaterMark: 256 * 1024 })) await target.writeFile(chunk);
      }
      await target.sync();
    } finally {
      await target.close();
    }

    // Read back through the actual player's parser, then recheck the source
    // including additions, removals and a concurrent reseal before publishing.
    const result = await verifyPack(temporary);
    const current = await verifyGame(root);
    await requireSharedEngine(root);
    if (current.manifestHash !== manifest.manifestHash || result.manifestHash !== manifest.manifestHash) {
      throw new Error('打包期间作品版本已改变，请确认后重新制作。');
    }
    await assertPlainDirectory(parent);
    try { await fs.link(temporary, filename); }
    catch (error) {
      if (error.code === 'EEXIST') throw new Error('目标文件已存在，原文件已保留。请换一个新文件名。');
      if (['ENOTSUP', 'ENOSYS', 'EPERM', 'EACCES'].includes(error.code)) {
        throw new Error(`无法发布作品包，请检查写入权限，并选择支持硬链接的本地文件夹（如 NTFS）。${error.code}`);
      }
      throw error;
    }
    return { ...result, filename };
  } finally {
    await fs.unlink(temporary);
  }
}

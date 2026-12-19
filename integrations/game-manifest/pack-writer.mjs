import fs from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { assertPlainDirectory, reviewSavedGame, verifyGame } from './manifest.mjs';
import { packHeader, verifyPack } from './pack-reader.mjs';
import { assertMovesSettled, assertPublicFiles, probeDeliveryDirectory, publicationError, reviewRecords } from './delivery-guard.mjs';
import { reviewOfflineBranches } from './offline-branches.mjs';

export { assertMovesSettled, isInternalMaterial, probeDeliveryDirectory, publicationError, reviewRecords } from './delivery-guard.mjs';

export async function reviewPack(root, source) {
  await requireSharedEngine(root);
  const snapshot = source ?? await reviewSavedGame(root);
  assertPublicFiles(snapshot.files, await reviewRecords(root, snapshot.files));
  await assertMovesSettled(root);
  return reviewOfflineBranches(root, { snapshot });
}

function contains(root, name) {
  const relative = path.relative(root, name);
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

// The command line may not have a Studio library. A destination can also
// belong to a project in another library, including an unsealed project.
export async function checkDeliveryDirectory(parent, gamesRoot) {
  const destination = await fs.realpath(await assertPlainDirectory(parent));
  if (gamesRoot && contains(await fs.realpath(gamesRoot), destination)) {
    throw new Error('请在作品库外选择保存位置，避免把交付文件写回工程。');
  }
  // A self-contained engine publishes siblings of game/ too. Check every
  // possible project root, without traversing unrelated links named "game".
  for (let dir = destination; ; dir = path.dirname(dir)) {
    // Adding any files to an installed program breaks receipt verification.
    // Refuse before probing the destination or updating the author's seal.
    for (const name of ['makenovel-desktop.json', 'makenovel-player.json']) {
      try {
        if ((await fs.lstat(path.join(dir, name))).isFile()) throw new Error('请将成品保存在 Studio 和 Player 的程序目录外。');
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
    }
    const game = path.join(dir, 'game');
    try {
      const entry = await fs.lstat(game);
      if (entry.isDirectory() && !entry.isSymbolicLink()) {
        await fs.lstat(path.join(game, 'config.txt'));
        throw new Error('请在作品库外选择保存位置，避免更改其他作品的内容。');
      }
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    if (path.dirname(dir) === dir) break;
  }
  return destination;
}

export async function hasProjectEngine(root) {
  try { await fs.lstat(path.join(root, 'index.html')); }
  catch (error) { if (error.code === 'ENOENT') return false; throw error; }
  return true;
}

export async function requireSharedEngine(root) {
  if (await hasProjectEngine(root)) {
    throw Object.assign(new Error('此作品自带引擎，无法制作轻量作品包。请选择 Windows 目录或 Windows ZIP。'),
      { code: 'PROJECT_ENGINE' });
  }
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
  await reviewPack(root, { files: manifest.files });
  const header = packHeader(manifest);
  await probeDeliveryDirectory(parent);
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
    await assertMovesSettled(root);
    if (current.manifestHash !== manifest.manifestHash || result.manifestHash !== manifest.manifestHash) {
      throw new Error('打包期间作品版本已改变，请确认后重新制作。');
    }
    await assertPlainDirectory(parent);
    try { await fs.link(temporary, filename); }
    catch (error) { throw publicationError(error); }
    return { ...result, filename };
  } finally {
    await fs.unlink(temporary);
  }
}

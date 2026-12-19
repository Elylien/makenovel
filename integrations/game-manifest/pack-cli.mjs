import path from 'node:path';
import { verifyPack } from './pack-reader.mjs';
import { reviewPack, writePack } from './pack-writer.mjs';
import { sealGame } from './manifest.mjs';

async function run([action, input, ...args]) {
  const root = input && path.resolve(input);
  if (action === 'verify' && root && !args.length) return verifyPack(root);
  if (action === 'review' && root && !args.length) {
    return reviewPack(root);
  }
  if (action === 'seal-reviewed' && root && args.length === 3) {
    const [backupRoot, mode, expectedRevision] = args;
    if (!backupRoot || !['init', 'update'].includes(mode) || !/^[a-f0-9]{64}$/.test(expectedRevision)) {
      throw new Error('预检版本无效，请重新确认。');
    }
    const review = await reviewPack(root);
    if (review.revision !== expectedRevision) throw Object.assign(new Error('SOURCE_CHANGED'), { code: 'SOURCE_CHANGED' });
    const { manifest } = await sealGame(root, {
      backupRoot: path.resolve(backupRoot), [mode]: true, expectedRevision,
    });
    return { manifestHash: manifest.manifestHash };
  }
  if (action === 'build' && root && args[0] && args.length <= 3) {
    const [output, gamesRoot, expectedHash] = args;
    return writePack({ gameRoot: root, output, gamesRoot, expectedHash });
  }
  throw new Error('用法：pack-cli.mjs build <作品目录> <新文件.mnpkg> 或 verify <文件.mnpkg>');
}

try {
  console.log(JSON.stringify(await run(process.argv.slice(2)), null, 2));
} catch (error) {
  const message = {
    UNSEALED_CHANGES: '保存的文件已变更，请先重新封存当前作品。',
    MISSING_MANIFEST: '请先在创作工具中封存当前作品版本。',
    IDENTITY_CHANGED: 'Game_key 与原封存身份不一致，请检查作品配置。',
    SOURCE_CHANGED: '预检或制作期间作品已变化，请保存后重新确认。',
    IDENTITY_EXISTS: '确认期间作品已封存，请重新核对。',
  }[error.code];
  console.error(message || error.message);
  process.exitCode = 1;
}

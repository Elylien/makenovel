import path from 'node:path';
import { verifyPack } from './pack-reader.mjs';
import { writePack } from './pack-writer.mjs';

async function run([action, input, output, gamesRoot, expectedHash, ...unknown]) {
  if (action === 'verify' && input && !output) return verifyPack(path.resolve(input));
  if (action === 'build' && input && output && !unknown.length) {
    return writePack({ gameRoot: path.resolve(input), output, gamesRoot, expectedHash });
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
    SOURCE_CHANGED: '打包时作品文件发生变化，请保存后重试。',
  }[error.code];
  console.error(message || error.message);
  process.exitCode = 1;
}

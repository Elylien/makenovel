import { releaseContext, publishRelease } from './release-service.mjs';
import { reviewRelease } from './release-review.mjs';

async function run(input) {
  const context = await releaseContext(input);
  if (input.action === 'check') {
    const { report, review } = await reviewRelease(context);
    return { report, offline: review ? { total: review.total, uncertain: review.uncertain, locations: review.locations,
      omitted: review.omitted, sealAction: review.sealAction } : null };
  }
  if (input.action === 'publish') return publishRelease(context, input);
  throw new Error('未知发布操作。');
}
try {
  const result = await run(JSON.parse(process.argv[2]));
  process.stdout.write(JSON.stringify({ result }));
} catch (error) {
  const message = {
    IDENTITY_CHANGED: '作品标识与原封存版本不同，请检查配置。',
    SOURCE_CHANGED: '检查期间文件有变动，请保存后重新检查。',
    SEAL_BUSY: '正在封存作品，请稍后重试。',
    IDENTITY_EXISTS: '作品已有新封存，请重新检查。',
    INVALID_CONFIG: '作品配置无效，请检查 Game_key 和文本编码。',
    UNSERVED_FILE: '作品包含无法交付的隐藏文件。' + error.message,
    MISSING_CONFIG: '缺少 game/config.txt，请检查作品目录。',
    INVALID_MANIFEST: '原封存清单无效，请保留原件并检查备份。',
    INVALID_MANIFEST_HASH: '原封存清单校验失败，请核对备份。',
    ENOSPC: '磁盘空间不足，请选择其他位置或清理空间。',
  }[error.code];
  process.stdout.write(JSON.stringify({ error: message || error.message || '发布检查失败。', copyDenial: error.copyDenial }));
  process.exitCode = 1;
}

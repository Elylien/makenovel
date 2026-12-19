'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { checkDeliveryDirectory } = require('./game-pack.cjs');

function formatCreditsFile(kind, snapshot) {
  if (kind === 'report') {
    const { gameName, revision, summary, items } = snapshot;
    return JSON.stringify({ format: 'makenovel-asset-review', version: 1, gameName,
      createdAt: new Date().toISOString(), revision, summary, items }, null, 2) + '\n';
  }
  if (kind !== 'credits') throw new Error('请选择片尾署名或审核清单。');
  if (!snapshot.summary.total || snapshot.summary.issues) throw new Error('请先完成当前素材的发行审核。');
  const lines = new Set(snapshot.items.filter(item => item.state === 'ready')
    .map(({ entry }) => entry.credit.trim() || entry.author.trim()));
  return [snapshot.gameName, '素材署名', '', ...lines, ''].join('\n').replace(/\r?\n/g, '\r\n');
}

async function exportCreditsFile({ kind, revision }, { choose, list, gamesRoot,
  manifestCli = path.join(__dirname, '../integrations/game-manifest/cli.mjs') }) {
  if (!['credits', 'report'].includes(kind)) throw new Error('导出格式无效。');
  const filename = await choose(kind);
  if (!filename) return { canceled: true };
  const directory = await checkDeliveryDirectory(manifestCli, path.dirname(filename), gamesRoot);
  const destination = path.join(directory, path.basename(filename));
  const snapshot = await list();
  if (revision !== snapshot.revision) throw new Error('素材或登记已更改，请刷新清单并核对后再导出。');
  const content = formatCreditsFile(kind, snapshot);
  await checkDeliveryDirectory(manifestCli, directory, gamesRoot);
  const temporary = path.join(directory, '.makenovel-credits-' + randomUUID() + '.tmp');
  try {
    await fs.writeFile(temporary, content, { flag: 'wx' });
    await fs.rename(temporary, destination);
  } finally { await fs.rm(temporary, { force: true }); }
  return { canceled: false, filename: destination };
}

module.exports = { formatCreditsFile, exportCreditsFile };

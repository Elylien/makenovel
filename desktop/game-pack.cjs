'use strict';
const path = require('node:path');
const fs = require('node:fs/promises');
const { randomUUID } = require('node:crypto');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { pathToFileURL } = require('node:url');
const { projectNamePrefix } = require('./config.cjs');

async function checkDeliveryDirectory(manifestCli, parent, gamesRoot, hardLink) {
  const writer = await import(pathToFileURL(path.join(path.dirname(manifestCli), 'pack-writer.mjs')));
  const destination = await writer.checkDeliveryDirectory(parent, gamesRoot);
  if (hardLink !== undefined) await writer.probeDeliveryDirectory(destination, hardLink);
  return destination;
}

async function runTool(node, cli, args) {
  const env = { ...process.env };
  delete env.NODE_OPTIONS;
  delete env.ELECTRON_RUN_AS_NODE;
  try {
    const { stdout } = await promisify(execFile)(node, [cli, ...args], {
      env, windowsHide: true, maxBuffer: 2 * 1024 * 1024,
    });
    return JSON.parse(stdout);
  } catch (error) {
    if (error.stderr) error.message = error.stderr.trim();
    throw error;
  }
}

async function sealSavedGame({ node, manifestCli, gameRoot, backupRoot }) {
  const manifest = path.join(gameRoot, 'game', 'makenovel-manifest.json');
  const action = await fs.lstat(manifest).then(() => '--update', error => {
    if (error.code !== 'ENOENT') throw error;
    return '--init';
  });
  return runTool(node, manifestCli, ['seal', '--game', gameRoot, action, '--backup-root', backupRoot]);
}

async function confirmOfflineReview(gameName, review, ask) {
  if (!ask) throw new Error('请在 Studio 中核对离线选项后再制作作品包。');
  const pages = Math.max(1, Math.ceil(review.locations.length / 4));
  let page = 0;
  for (;;) {
    const buttons = ['取消', review.sealAction ? '封存并制作离线包' : '制作离线包'];
    if (pages > 1) buttons.push(page + 1 === pages ? '回到第一页' : '下一页');
    const response = await ask({
      type: review.uncertain ? 'warning' : 'question', title: '核对作品包的离线选项',
      message: review.total ? `《${gameName}》有 ${review.total} 处自由表达分支，离线时只能点选固定选项。`
        : `《${gameName}》有剧本需要手动检查离线选项。`,
      detail: [
        'MakeNovel Player 不连接模型。需要玩家自由输入时，请取消并导出支持联网的独立 EXE。',
        review.uncertain && `有 ${review.uncertain} 处需要复核，请确认玩家在不同条件下都能继续。`,
        pages > 1 && `第 ${page + 1} / ${pages} 页`,
        ...review.locations.slice(page * 4, page * 4 + 4),
        review.omitted && `另有 ${review.omitted} 处未列出，请在剧本查找中搜索 -aiBranch。`,
        review.sealAction && '继续将封存已保存的内容。新版进度独立，原版存档保留。',
      ].filter(Boolean).join('\n'),
      buttons, defaultId: 0, cancelId: 0, noLink: true,
    });
    if (response !== 2 || pages === 1) return response === 1;
    page = (page + 1) % pages;
  }
}

async function prepareGamePack({ gamesRoot, gameName, parent, node, manifestCli, backupRoot, confirmSeal, confirmOffline, progress, checkSaved }) {
  const gameRoot = path.join(gamesRoot, gameName);
  await checkSaved?.();
  const destination = await checkDeliveryDirectory(manifestCli, parent, gamesRoot);
  const cli = path.join(path.dirname(manifestCli), 'pack-cli.mjs');
  progress('正在检查离线选项与封存版本');
  const review = await runTool(node, cli, ['review', gameRoot]);
  if (review.locations.length || review.omitted) {
    if (!await confirmOfflineReview(gameName, review, confirmOffline)) return null;
  } else if (review.sealAction && !await confirmSeal()) return null;
  await checkSaved?.();
  await checkDeliveryDirectory(manifestCli, destination, gamesRoot, true);
  let seal = review;
  if (review.sealAction) {
    progress('正在封存已保存的文件');
    seal = await runTool(node, cli, ['seal-reviewed', gameRoot, backupRoot, review.sealAction, review.revision]);
  }
  const prefix = projectNamePrefix(gameName, 80);
  const filename = path.join(destination, `${prefix}-${seal.manifestHash.slice(0, 8)}-${randomUUID().slice(0, 6)}.mnpkg`);
  progress('正在制作并逐文件核验作品包');
  if (review.sealAction) await checkSaved?.();
  return runTool(node, cli, ['build', gameRoot, filename, gamesRoot, seal.manifestHash]);
}

module.exports = { runTool, sealSavedGame, prepareGamePack, checkDeliveryDirectory, confirmOfflineReview };

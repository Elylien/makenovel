'use strict';
const path = require('node:path');
const fs = require('node:fs/promises');
const { randomUUID } = require('node:crypto');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { pathToFileURL } = require('node:url');
const { projectNamePrefix } = require('./config.cjs');

async function checkDeliveryDirectory(manifestCli, parent, gamesRoot) {
  const writer = await import(pathToFileURL(path.join(path.dirname(manifestCli), 'pack-writer.mjs')));
  return writer.checkDeliveryDirectory(parent, gamesRoot);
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

async function prepareGamePack({ gamesRoot, gameName, parent, node, manifestCli, backupRoot, confirmSeal, progress }) {
  const gameRoot = path.join(gamesRoot, gameName);
  const destination = await checkDeliveryDirectory(manifestCli, parent, gamesRoot);
  const engine = await fs.lstat(path.join(gameRoot, 'index.html')).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (engine) throw new Error('此作品自带引擎，请在编辑器中导出独立 EXE 以保留定制功能。');
  progress('正在核对封存版本');
  let seal;
  try {
    seal = await runTool(node, manifestCli, ['verify', '--game', gameRoot]);
  } catch (error) {
    if (!/^(MISSING_MANIFEST|UNSEALED_CHANGES):/.test(error.message)) throw error;
    if (!await confirmSeal()) return null;
    progress('正在封存已保存的文件');
    seal = await sealSavedGame({ node, manifestCli, gameRoot, backupRoot });
  }
  const prefix = projectNamePrefix(gameName, 80);
  const filename = path.join(destination, `${prefix}-${seal.manifestHash.slice(0, 8)}-${randomUUID().slice(0, 6)}.mnpkg`);
  progress('正在制作并逐文件核验作品包');
  return runTool(node, path.join(path.dirname(manifestCli), 'pack-cli.mjs'), ['build', gameRoot, filename, gamesRoot, seal.manifestHash]);
}

module.exports = { runTool, sealSavedGame, prepareGamePack, checkDeliveryDirectory };

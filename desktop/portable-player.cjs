'use strict';
const childProcess = require('node:child_process');
const { createHash } = require('node:crypto');
const path = require('node:path');
const { promises: fs } = require('./physical-fs.cjs');
const { snapshot, plainDirectory } = require('./deliver-export.cjs');

const receipt = 'makenovel-player.json';
const executable = 'MakeNovel Player.exe';
const suiteGuide = 'MakeNovel 套件说明.txt';

async function entry(filename) {
  try { return await fs.lstat(filename); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
}

// Studio pins the payload at build time. The timestamp in the Player receipt
// varies across builds, and a receipt beside an executable is not a trust root.
function playerFingerprint(files) {
  const entries = Object.keys(files).sort().map(name => [name, files[name]]);
  return createHash('sha256').update(JSON.stringify(entries)).digest('hex');
}

async function openPortablePlayer(studioExe, expected, file, spawn = childProcess.spawn) {
  const studio = path.dirname(studioExe);
  if (!path.isAbsolute(studioExe) || path.basename(studio).toLowerCase() !== 'studio') return false;
  const root = path.dirname(studio);
  const directory = path.join(root, 'Player');
  if (!path.isAbsolute(file) || path.extname(file).toLowerCase() !== '.mnpkg') throw new Error('请选择作品包。');
  try {
    // A standalone build can also have been renamed to Studio. The guide
    // distinguishes an incomplete suite even when Player itself is missing.
    const suite = await entry(path.join(root, suiteGuide));
    if (!suite && !await entry(directory)) return false;
    await plainDirectory(directory);
    const marker = await entry(path.join(directory, receipt));
    if (!suite && !marker && !await entry(path.join(directory, executable))) return false;
    if (!/^[a-f0-9]{64}$/.test(expected)) throw new Error();
    if (!marker?.isFile() || marker.size > 1024 * 1024) throw new Error();
    const files = await snapshot(directory);
    delete files[receipt];
    if (!files[executable] || !files['resources/app/main.mjs'] || playerFingerprint(files) !== expected) throw new Error();
  } catch { throw new Error('配套 Player 不完整或已更改。请移出自行添加的文件，或重新解压套件。'); }

  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (/^(NODE_OPTIONS|NODE_PATH|ELECTRON_RUN_AS_NODE|MAKENOVEL_.*)$/i.test(key)) delete env[key];
  }
  try {
    await new Promise((resolve, reject) => {
      const child = spawn(path.join(directory, executable), [file],
        { cwd: directory, detached: true, stdio: 'ignore', shell: false, env });
      child.once('error', reject);
      child.once('spawn', () => { child.unref(); resolve(); });
    });
  } catch { throw new Error('无法启动配套 Player。请检查运行权限，或在 Player 中打开作品包。'); }
  return true;
}

module.exports = { openPortablePlayer, playerFingerprint };

'use strict';
const { promises: fs } = require('./physical-fs.cjs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { createHash, randomUUID } = require('node:crypto');
const { validAssetSegment } = require('./config.cjs');
const { listRegularFiles } = require('./import-game.cjs');

const background = '背景.png';
const figures = ['角色A.png', '角色B.png'];
const starter = 'game/scene/start.txt';
const keyPrefix = 'makenovel-lesson-';
const digest = value => createHash('sha256').update(value).digest('hex');
const same = (a, b) => a.dev === b.dev && a.ino === b.ino;
const duplicate = () => new Error('作品库中已有同名文件或作品，请换个名字。没有覆盖任何作品。');
const changed = () => new Error('练习工程或作品库已变化，请重新定位练习。');

function location(gamesRoot, gameName) {
  if (typeof gamesRoot !== 'string' || !path.isAbsolute(gamesRoot)) throw new Error('请先确认作品库位置。');
  if (!validAssetSegment(gameName) || gameName.length > 128 || gameName !== gameName.trim() || /[;%]| -/.test(gameName)) {
    throw new Error('请使用 1 至 128 个字符的作品名，避免路径、分号、百分号、首尾空格和脚本参数。');
  }
  return path.join(gamesRoot, gameName);
}

async function optionalStat(filename) {
  try { return await fs.lstat(filename); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
}

async function directory(dir, expected) {
  let current = path.resolve(dir);
  let leaf;
  for (;;) {
    const entry = await optionalStat(current);
    if (!entry?.isDirectory() || entry.isSymbolicLink()) throw changed();
    leaf ??= entry;
    if (path.dirname(current) === current) break;
    current = path.dirname(current);
  }
  if (expected && !same(leaf, expected)) throw changed();
  return leaf;
}

async function readOrdinary(filename, limit) {
  await directory(path.dirname(filename));
  const entry = await optionalStat(filename);
  if (!entry?.isFile() || entry.isSymbolicLink() || entry.nlink !== 1) throw changed();
  if (entry.size > limit) throw new Error('练习文件较大，自动检查已暂停。可以只看步骤，继续手动创作。');
  const handle = await fs.open(filename, 'r');
  try {
    if (!same(entry, await handle.stat())) throw changed();
    const bytes = await handle.readFile();
    const end = await fs.lstat(filename);
    if (bytes.length !== entry.size || !same(entry, end) || entry.mtimeMs !== end.mtimeMs) throw changed();
    return bytes;
  } finally { await handle.close(); }
}

async function filesFor(gameName, gameKey) {
  const files = new Map([
    ['game/config.txt', [
      `Game_name:${gameName};`, `Game_key:${gameKey};`, `Title_img:${background};`, 'Title_bgm:none;',
      'Default_Language:zh_CN;', 'Enable_Appreciation:false;', 'Enable_Continue:true;', 'Enable_flowchart:false;', '',
    ].join('\n')],
    [starter, 'end;\n'],
    ['game/animation/animationTable.json', '[]\n'],
    ['game/userStyleSheet.css', '\n'],
    ['game/template/template.json', '{"name":"MakeNovel 练习"}\n'],
    ['game/template/UI/Title/title.scss', '\n'],
    ['game/template/Stage/TextBox/textbox.scss', '.readTextOuter { background-image: none; color: #344256; }\n'],
    ['game/template/Stage/Choose/choose.scss', '\n'],
  ]);
  const credit = {
    status: 'ready', author: 'MakeNovel', source: 'MakeNovel 练习素材',
    license: '允许修改、用于创作并随作品发布。', credit: '练习插画由 MakeNovel 提供。',
  };
  const entries = {};
  for (const name of [background, ...figures]) {
    const asset = `game/${name === background ? 'background' : 'figure'}/${name}`;
    const bytes = await readOrdinary(path.join(__dirname, 'lesson-assets', name), 16 * 1024 * 1024);
    files.set(asset, bytes);
    entries[asset] = { ...credit, revision: digest(bytes) };
  }
  // Keep private author records out of the content-only package. Include a
  // small, self-contained notice in game/ for the three public illustrations.
  files.set('game/练习插画说明.txt', [
    credit.source, '', ...Object.keys(entries), '',
    '以上插画由 MakeNovel 为教学练习原创绘制，未引用外部图片或字体。',
    credit.license, '此说明仅适用于上述原始插画。', '',
  ].join('\n'));
  // Terre also catalogs its generated animation index as an asset.
  const animation = 'game/animation/animationTable.json';
  entries[animation] = {
    status: 'ready', author: 'MakeNovel', source: 'MakeNovel 练习动画索引',
    license: '可随练习作品修改和发布。', credit: '', revision: digest(files.get(animation)),
  };
  files.set('makenovel-asset-credits.json', JSON.stringify({ schemaVersion: 1, entries }, null, 2) + '\n');
  return files;
}

async function lessonInfo({ gamesRoot, gameName }) {
  const destination = location(gamesRoot, gameName);
  await directory(path.dirname(gamesRoot));
  if (await optionalStat(gamesRoot)) await directory(gamesRoot);
  const exists = !!await optionalStat(destination);
  const files = await filesFor(gameName, keyPrefix + randomUUID());
  let bytes = 0;
  for (const data of files.values()) bytes += Buffer.byteLength(data);
  return { gameName, destination, exists, bytes, background, figures: [...figures] };
}

// Use the exact lock namespace of Terre's AuthorCreation. A Studio tutorial
// and an authoring request must never claim the same name at the same time.
async function lockName(gamesRoot, gameName, root) {
  const filename = path.join(gamesRoot, `.makenovel-create-${digest(gameName.toLowerCase())}.lock`);
  const token = randomUUID();
  try { await fs.writeFile(filename, token, { flag: 'wx' }); }
  catch (error) {
    if (error.code === 'EEXIST') throw new Error('此名称正在创建或上次创建未完成，请检查作品库或换个名字。');
    throw error;
  }
  return async () => {
    await directory(gamesRoot, root);
    if (String(await readOrdinary(filename, 64)) !== token) throw changed();
    await fs.unlink(filename);
  };
}

async function createLessonProject({ gamesRoot, gameName }) {
  const destination = location(gamesRoot, gameName);
  // On Windows a directory rename fails even if the existing target is empty.
  if (process.platform !== 'win32') throw new Error('原子创建练习工程需要 Windows。');
  const parent = path.dirname(gamesRoot);
  const owner = await directory(parent);
  const gameKey = keyPrefix + randomUUID();
  const files = await filesFor(gameName, gameKey);
  await directory(parent, owner);
  try { await fs.mkdir(gamesRoot); } catch (error) { if (error.code !== 'EEXIST') throw error; }
  const root = await directory(gamesRoot);
  const unlock = await lockName(gamesRoot, gameName, root);
  let stage, stageOwner;
  try {
    if (await optionalStat(destination)) throw duplicate();
    await directory(parent, owner);
    stage = await fs.mkdtemp(path.join(parent, '.makenovel-project-'));
    stageOwner = await directory(stage);
    for (const sub of ['game', 'game/scene', 'game/background', 'game/figure', 'game/bgm', 'game/se',
      'game/vocal', 'game/tex', 'game/video', 'game/animation', 'game/template', 'game/template/UI',
      'game/template/UI/Title', 'game/template/Stage', 'game/template/Stage/Choose', 'game/template/Stage/TextBox']) {
      const target = path.join(stage, sub);
      await directory(path.dirname(target));
      await fs.mkdir(target);
    }
    for (const [relative, data] of files) {
      const filename = path.join(stage, relative);
      await directory(path.dirname(filename));
      await fs.writeFile(filename, data, { flag: 'wx' });
    }
    const actual = await listRegularFiles(stage);
    if (actual.length !== files.size) throw changed();
    for (const relative of actual) {
      const data = files.get(relative.split(path.sep).join('/'));
      if (data === undefined || !Buffer.from(data).equals(await readOrdinary(path.join(stage, relative), Buffer.byteLength(data)))) throw changed();
    }
    await directory(parent, owner);
    await directory(gamesRoot, root);
    await directory(stage, stageOwner);
    if (await optionalStat(destination)) throw duplicate();
    await fs.rename(stage, destination);
    stage = null;
    return { gameName, gameKey, destination };
  } finally {
    try {
      if (stage && stageOwner) {
        await directory(parent, owner);
        await directory(stage, stageOwner);
        if (path.dirname(stage) !== parent || !path.basename(stage).startsWith('.makenovel-project-')) throw changed();
        await fs.rm(stage, { recursive: true, force: false });
      }
    } finally { await unlock(); }
  }
}

const positions = ['center', 'left', 'right', 'left13', 'right13', 'left14', 'right14'];
const arg = (line, key) => line.args.find(item => item.key === key)?.value;
const enabled = value => value === undefined || /^(true|1)$/.test(String(value).trim());

// Never evaluate expressions or return source text. Only credit local assets
// that still exist in this project and can be resolved without interpolation.
function localAssets(project) {
  const memo = new Map();
  return async (kind, target) => {
    if (!target || /[{}#?]/.test(target)) return false;
    // The editor URL-encodes each segment. A literal %20 is stored as %2520.
    let segments;
    try { segments = target.split('/').map(decodeURIComponent); }
    catch { return false; }
    if (!segments.every(name => validAssetSegment(name) && !/[{}]/.test(name))) return false;
    const name = segments.at(-1);
    if (kind === 'scene' ? !name.endsWith('.txt') : !/\.(png|jpe?g|webp|gif|bmp|svg)$/i.test(name)) return false;
    const filename = path.join(project, 'game', kind, ...segments);
    if (memo.has(filename)) return memo.get(filename);
    if (memo.size >= 256) return false;
    const entry = await optionalStat(filename);
    if (entry) await directory(path.dirname(filename));
    const identity = entry?.isFile() && !entry.isSymbolicLink() && entry.nlink === 1 && entry.size
      ? (process.platform === 'win32' ? filename.toLowerCase() : filename) : false;
    memo.set(filename, identity);
    return identity;
  };
}

async function twoRoutes(content, labels, exists) {
  if (/[{}]/.test(content)) return false;
  const destinations = new Set();
  for (const item of content.split(/(?<!\\)\|/)) {
    const fields = item.trim().split('->');
    if (fields.length > 2) continue;
    const guard = fields.length === 2 ? fields[0] : '';
    if (!enabled(guard.match(/\((.*)\)/)?.[1]) || !enabled(guard.match(/\[(.*)\]/)?.[1])) continue;
    const [text, target] = fields.at(-1).split(/(?<!\\):/);
    if (!text?.trim() || !target) continue;
    const destination = target.includes('.') ? await exists('scene', target) : labels.get(target) === 1 && target;
    if (destination) destinations.add(destination);
    if (destinations.size >= 2) return true;
  }
  return false;
}

async function progress(lines, commands, exists) {
  const labels = new Map();
  for (const line of lines) {
    if (line.command === commands.label) labels.set(line.content, 1 + (labels.get(line.content) ?? 0));
  }
  const speakers = new Set();
  const actors = new Map();
  let backdrop = false, stage = false, choice = false;
  function staged() {
    if (!backdrop || actors.size < 2) return false;
    const first = actors.values().next().value;
    let differentPosition = false, differentImage = false;
    for (const actor of actors.values()) {
      differentPosition ||= actor.position !== first.position;
      differentImage ||= actor.image !== first.image;
      if (differentPosition && differentImage) return true;
    }
    return false;
  }
  for (const line of lines) {
    if (!enabled(arg(line, 'when'))) continue;
    const { command, content } = line;
    if (command === commands.end || command === commands.return || command === commands.changeScene) break;
    if (command === commands.say) {
      const speaker = String(arg(line, 'speaker') ?? '').trim();
      if (speaker && !/^(旁白|none|narrator)$/i.test(speaker) && !/[{}]/.test(speaker) && content.trim()) speakers.add(speaker);
      stage ||= staged();
    } else if (command === commands.changeBg) {
      backdrop = !!await exists('background', content);
    } else if (command === commands.changeFigure) {
      const position = positions.find(name => arg(line, name) === true) || 'center';
      const key = String(arg(line, 'id') || `fig-${position}`);
      const image = !arg(line, 'clear') && await exists('figure', content);
      if (!image) actors.delete(key);
      else actors.set(key, { image, position });
    } else if (command === commands.choose) {
      stage ||= staged();
      choice ||= await twoRoutes(content, labels, exists);
    } else if (command === commands.jumpLabel) {
      // Do not combine actors from mutually exclusive branches.
      actors.clear();
      backdrop = false;
    }
  }
  return { dialogue: speakers.size >= 2, stage: stage || staged(), choice };
}

async function inspectLessonProject({ gamesRoot, gameName, gameKey, manifestCli, scriptOnly = false }) {
  const project = location(gamesRoot, gameName);
  if (typeof gameKey !== 'string' || !/^makenovel-lesson-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(gameKey)) throw changed();
  const manifest = await import(pathToFileURL(path.join(path.dirname(manifestCli), 'manifest.mjs')));
  const owner = await directory(project);
  const configPath = path.join(project, 'game/config.txt');
  const config = await readOrdinary(configPath, 2 * 1024 * 1024);
  if (manifest.readGameInfo(config).gameKey !== gameKey) throw changed();
  const filename = path.join(project, starter);
  const bytes = await readOrdinary(filename, 2 * 1024 * 1024);
  const revision = digest(bytes);
  if (scriptOnly) {
    await directory(project, owner);
    if (!config.equals(await readOrdinary(configPath, 2 * 1024 * 1024))) throw changed();
    return { revision };
  }
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  if (text.includes('\0') || text.split('\n', 20001).length > 20000) {
    throw new Error('无法自动检查这份剧本。可以只看步骤，继续手动创作。');
  }
  const { parser, commands } = manifest.nativeGameParser();
  const lines = parser.parse(text, 'start.txt', starter).sentenceList;
  const status = await progress(lines, commands, localAssets(project));
  let sealed = false;
  let manifestHash;
  const seal = await optionalStat(path.join(project, 'game/makenovel-manifest.json'));
  if (seal?.isFile() && !seal.isSymbolicLink() && seal.size <= 16 * 1024 * 1024) {
    try {
      const verified = await manifest.verifyGame(project);
      sealed = verified.gameKey === gameKey && verified.files.some(file => file.path === starter && file.sha256 === revision);
      if (sealed) manifestHash = verified.manifestHash;
    } catch {
      // A missing, invalid or stale seal cannot count as the current version.
    }
  }
  await directory(project, owner);
  if (!config.equals(await readOrdinary(configPath, 2 * 1024 * 1024)) ||
      !bytes.equals(await readOrdinary(filename, 2 * 1024 * 1024))) throw changed();
  return { ...status, revision, sealed, ...(sealed ? { manifestHash } : {}) };
}

module.exports = { lessonInfo, createLessonProject, inspectLessonProject };

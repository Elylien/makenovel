import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import desktopConfig from './config.cjs';
import physicalFs from './physical-fs.cjs';
import projectFiles from './import-game.cjs';
import { sceneVoiceData } from './voice-script.mjs';
import { reviewVoiceJob, readReviewedRecording, canBindRecording } from './voice-delivery.mjs';
import { bindSceneVoices } from './voice-binding.mjs';

const { validProjectName } = desktopConfig;
const fs = physicalFs.promises;
const { copyProjectTree } = projectFiles;
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

async function readText(filename) {
  const bytes = await fs.readFile(filename);
  try { return decoder.decode(bytes); }
  catch { throw Error('文件不是有效 UTF-8：' + path.basename(filename)); }
}

function revisedConfig(native, original, fallbackTitle, sequence, gameKey) {
  const inspected = native.inspectAuthorConfig(original);
  const oldTitle = inspected.fields.Game_name || fallbackTitle;
  const suffix = sequence === 1 ? '（配音版）' : '（配音版 ' + sequence + '）';
  // Keep the new title within the native config editor's UTF-16 limit.
  const title = oldTitle.slice(0, 128 - suffix.length).replace(/[\uD800-\uDBFF]$/, '').trimEnd() + suffix;
  let text = original;
  const keyField = /(^\uFEFF?|[\r\n])Game_key:([^;\r\n]*)(?=;|\r|\n|$)/g;
  const fields = [...text.matchAll(keyField)];
  if (inspected.duplicateFields.includes('Game_key') || fields.length > 1 ||
      fields.length !== Number(Object.hasOwn(inspected.fields, 'Game_key'))) {
    throw Error('作品配置中的 Game_key 不明确，请先整理再生成配音版。');
  }
  const newline = text.match(/\r\n|\n|\r/)?.[0] ?? '\n';
  if (fields.length) {
    // The player treats a BOM attached to the very first Game_key as part of
    // the command. Give the new key its own line while retaining the BOM.
    text = text.replace(keyField, (_, prefix) => (prefix === '\uFEFF' ? prefix + newline : prefix) + 'Game_key:' + gameKey);
  } else {
    text += (text && !/[\r\n]$/.test(text) ? newline : '') + 'Game_key:' + gameKey + ';' + newline;
  }
  if (native.inspectAuthorConfig(text).fields.Game_key !== gameKey) throw Error('配音版的独立游戏标识写入失败。');
  return native.patchAuthorConfig(text, { Game_name: title }).text;
}

async function loadStagedSheet(stage, files, sheet, native) {
  const rows = [];
  const otherVocalTargets = new Set();
  const scenes = files.map(file => file.split(path.sep).join('/')).filter(file =>
    file.startsWith('game/scene/') && file.endsWith('.txt') && !file.split('/').some(part => part.startsWith('.'))).sort();
  for (const scene of scenes) {
    const text = await readText(path.join(stage, scene));
    const data = sceneVoiceData(native, { text }, scene);
    for (const row of data.rows) rows.push(row);
    for (const target of data.otherVocalTargets) otherVocalTargets.add(target);
  }
  return { ...sheet, rows, otherVocalTargets: [...otherVocalTargets] };
}

function selectedRows(fresh, selectedIds) {
  const ready = fresh.rows.filter(canBindRecording);
  if (selectedIds === undefined && ready.length) return ready;
  if (!Array.isArray(selectedIds) || !selectedIds.length) throw Error('请选择至少一条可交付的录音。');
  const selected = new Set(selectedIds);
  const rows = ready.filter(row => selected.has(row.id));
  if (rows.length !== selectedIds.length || selected.size !== selectedIds.length) {
    throw Error('勾选的录音已变化或有重复，请重新核对。');
  }
  return rows;
}

async function bindingGroups(stage, jobDir, review, rows) {
  const vocalRoot = path.join(stage, 'game', 'vocal');
  await fs.mkdir(vocalRoot, { recursive: true });
  const assetDir = await fs.mkdtemp(path.join(vocalRoot, 'voice-edition-'));
  const groups = new Map();
  for (const row of rows) {
    const { bytes } = await readReviewedRecording(jobDir, review, row.id);
    const filename = row.id + path.extname(row.filename).toLowerCase();
    await fs.writeFile(path.join(assetDir, filename), bytes, { flag: 'wx' });
    if (!groups.has(row.scene)) groups.set(row.scene, []);
    groups.get(row.scene).push({ ...row, vocalPath: path.basename(assetDir) + '/' + filename });
  }
  return groups;
}

async function plainDirectory(directory) {
  const stat = await fs.lstat(directory);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw Error('作品目录必须是普通目录：' + directory);
  return fs.realpath(directory);
}

export async function createVoicedEdition({ authorRoot, gameName, jobDir, sheet, review, native, selectedIds }) {
  if (!validProjectName(gameName) || gameName.startsWith('.') || sheet.gameName !== gameName) throw Error('作品名称或任务来源不匹配。');
  const root = await plainDirectory(authorRoot);
  const library = await plainDirectory(path.join(root, 'games'));
  // Terre textContext binds its workspace ID to the canonical games directory.
  const workspaceId = createHash('sha256').update(process.platform === 'win32' ? library.toLowerCase() : library).digest('hex');
  if (workspaceId !== sheet.workspaceId) throw Error('作品库已切换，请重新打开配音交接。');
  const source = await plainDirectory(path.join(library, gameName));
  const stage = await fs.mkdtemp(path.join(root, '.voiced-edition-'));
  try {
    const { files, verifySource } = await copyProjectTree(source, stage);
    const stagedSheet = await loadStagedSheet(stage, files, sheet, native);
    const fresh = await reviewVoiceJob(jobDir, stagedSheet);
    if (fresh.reviewHash !== review.reviewHash) throw Error('剧本或录音核对结果已变化，请重新核对再创建配音版。');
    const rows = selectedRows(fresh, selectedIds);
    const scenes = await bindingGroups(stage, jobDir, fresh, rows);
    for (const [scene, bindings] of scenes) {
      const file = path.join(stage, scene);
      const text = await readText(file);
      await fs.writeFile(file, bindSceneVoices(native, text, scene, bindings));
    }
    const configPath = path.join(stage, 'game', 'config.txt');
    const originalConfig = await readText(configPath);
    const newKey = 'makenovel-' + randomUUID();
    await fs.rm(path.join(stage, 'game', 'makenovel-manifest.json'), { force: true });
    const baseName = [...gameName].slice(0, 48).join('') + '-配音版';
    for (let sequence = 1; ; sequence++) {
      const name = sequence === 1 ? baseName : baseName + '-' + sequence;
      const destination = path.join(library, name);
      if (await fs.lstat(destination).catch(error => { if (error.code !== 'ENOENT') throw error; })) continue;
      await fs.writeFile(configPath, revisedConfig(native, originalConfig, gameName, sequence, newKey));
      await verifySource();
      try { await fs.rename(stage, destination); }
      catch (error) {
        if (['EEXIST', 'ENOTEMPTY', 'EPERM'].includes(error.code) && await fs.lstat(destination).catch(() => null)) continue;
        throw error;
      }
      return { name, count: rows.length, sceneCount: scenes.size };
    }
  } finally { await fs.rm(stage, { recursive: true, force: true }); }
}

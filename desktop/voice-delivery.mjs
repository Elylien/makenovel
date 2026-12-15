import fs from 'node:fs/promises';
import { constants, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import importGame from './import-game.cjs';
import { recordingMimeType } from './voice-script.mjs';

const require = createRequire(import.meta.url);
// The desktop distribution ships Terre's compiled service alongside the app.
const trackModules = existsSync(new URL('../services/terre/package.json', import.meta.url))
  ? '../services/terre/dist/src/Modules/webgal-fs'
  : '../vendor/WebGAL_Terre/packages/terre2/src/Modules/webgal-fs';
const { hasMp4AudioTrack } = require(`${trackModules}/mp4-tracks.cjs`);
const { hasWebmTrack } = require(`${trackModules}/webm-tracks.cjs`);
const { isWithin } = importGame;
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const json = value => JSON.stringify(value, null, 2) + '\n';
const maxAudioSize = 16 * 1024 * 1024;
const reserved = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;
const portablePart = part => part.length > 0 && !/[<>:"/\\|?*\u0000-\u001f\u007f]/.test(part)
  && !/[ .]$/.test(part) && !reserved.test(part);
const folded = value => value.normalize('NFC').toLowerCase();

async function directory(location) {
  if (!path.isAbsolute(location)) throw Error('请选择绝对目录。');
  const resolved = path.resolve(location);
  for (let item = resolved; ; item = path.dirname(item)) {
    const stat = await fs.lstat(item);
    if (stat.isSymbolicLink() || !stat.isDirectory()) throw Error('请选择普通目录，路径中不能包含链接。');
    if (path.dirname(item) === item) break;
  }
  return resolved;
}

async function regularBytes(filename, limit) {
  const before = await fs.lstat(filename);
  if (!before.isFile() || before.isSymbolicLink() || before.nlink > 1) throw Error('需要普通文件，不能使用链接。');
  if (!before.size || before.size > limit) throw Error(`文件为空或超过 ${limit / 1024 / 1024} MiB。`);
  const handle = await fs.open(filename, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
  try {
    const same = stat => stat.isFile() && stat.dev === before.dev && stat.ino === before.ino &&
      stat.size === before.size && stat.mtimeMs === before.mtimeMs && stat.nlink === 1;
    if (!same(await handle.stat())) throw Error('文件在读取期间已改变，请重新核对。');
    const bytes = Buffer.alloc(before.size);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    if (offset !== bytes.length || !same(await handle.stat()) || !same(await fs.lstat(filename))) {
      throw Error('文件在读取期间已改变，请重新核对。');
    }
    return bytes;
  } finally { await handle.close(); }
}

async function publish(parentDir, label, build, verifySource) {
  const parent = await directory(parentDir);
  const staging = await fs.mkdtemp(path.join(parent, '.voice-part-'));
  const destination = path.join(parent, label + '-' + new Date().toISOString().slice(0, 10) + '-' + randomUUID());
  try {
    await build(staging);
    if (verifySource) await verifySource();
    await fs.rename(staging, destination);
    return destination;
  } catch (error) {
    await fs.rm(staging, { recursive: true, force: true });
    throw error;
  }
}

function indexRows(sheet) {
  if (sheet?.schemaVersion !== 1 || typeof sheet.gameName !== 'string' || !sheet.gameName ||
      typeof sheet.workspaceId !== 'string' || !sheet.workspaceId || !Array.isArray(sheet.rows)) throw Error('配音任务清单格式无效。');
  const index = new Map();
  for (const row of sheet.rows) {
    if (!row || typeof row.id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,120}$/.test(row.id) ||
        reserved.test(row.id) || typeof row.fingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(row.fingerprint) ||
        typeof row.scene !== 'string' || typeof row.text !== 'string' || typeof row.speaker !== 'string' ||
        typeof row.voice !== 'string' || typeof row.stable !== 'boolean' || index.has(folded(row.id))) {
      throw Error('配音任务的台词身份、指纹或内容无效，或有重复 ID。');
    }
    index.set(folded(row.id), row);
  }
  return index;
}

export async function exportVoiceJob(parentDir, sheet, csvText, verifySource) {
  indexRows(sheet);
  const manifest = json(sheet);
  if (Buffer.byteLength(manifest) > 64 * 1024 * 1024) throw Error('配音任务清单超过 64 MiB。');
  const destination = await publish(parentDir, '配音任务', async staging => {
    await fs.mkdir(path.join(staging, 'recordings'));
    await fs.writeFile(path.join(staging, 'script.csv'), csvText, { flag: 'wx' });
    await fs.writeFile(path.join(staging, 'voice-job.json'), manifest, { flag: 'wx' });
  }, verifySource);
  return { directory: destination, count: sheet.rows.length };
}

function validAudio(bytes, extension) {
  const signature = (s, at = 0) => bytes.subarray(at, at + s.length).equals(Buffer.from(s, 'ascii'));
  switch (extension) {
    case '.wav': return signature('RIFF') && signature('WAVE', 8);
    case '.mp3': return signature('ID3') || (bytes.length >= 4 && bytes[0] === 255 && (bytes[1] & 0xe0) === 0xe0);
    case '.ogg': return signature('OggS');
    case '.opus': return signature('OggS') && bytes.subarray(0, 1024).includes(Buffer.from('OpusHead'));
    case '.flac': return signature('fLaC');
    case '.m4a': return hasMp4AudioTrack(bytes);
    case '.aac': return signature('ADIF') || (bytes.length >= 7 && bytes[0] === 0xff && (bytes[1] & 0xf6) === 0xf0);
    case '.webm': return hasWebmTrack(bytes, 'audio');
    default: return false;
  }
}

function matchTask(old, current) {
  if (!current) return ['removed', '这条台词已移除或换了身份。'];
  if (current.voiceAmbiguous || old.voiceAmbiguous) return ['ambiguous', '对白含多个配音参数，请在剧本中只保留一个再发单。'];
  if (current.voiceDynamic || old.voiceDynamic) return ['dynamic', '配音路径取决于运行时或不适合直接交付。'];
  if (!old.stable || !current.stable) return ['unstable', current.reason || old.reason || '台词没有可核对的稳定身份。'];
  if (['fingerprint', 'nodeId', 'scene', 'speaker', 'text', 'voice'].some(key => old[key] !== current[key])) {
    return ['changed', '录音任务发出后台词、角色或配音目标发生了变化，请重新发单。'];
  }
}

function targetFor(row, extension) {
  const relative = row.voice || row.id + extension;
  if (!relative.split('/').every(portablePart) || path.posix.extname(relative).toLowerCase() !== extension) {
    throw Error('录音扩展名与剧本配音目标不符，或目标路径无效。');
  }
  return 'game/vocal/' + relative;
}

async function auditRow(old, current, files, recordings) {
  const row = { ...(current || old), filename: files.map(f => f.name).join('、') };
  const issue = matchTask(old, current);
  if (issue) return { ...row, status: issue[0], reason: issue[1],
    ...(issue[0] === 'changed' ? { priorText: old.text, priorSpeaker: old.speaker, priorVoice: old.voice } : {}) };
  if (files.length === 0) return { ...row, status: 'missing', reason: '尚未收到以该 ID 命名的录音。' };
  if (files.length > 1) return { ...row, status: 'duplicate', reason: '同一 ID 收到多个文件，请只保留定稿。' };
  try {
    const file = files[0];
    if (!file.isFile() || file.isSymbolicLink()) throw Error('录音须为普通文件。');
    const ext = path.extname(file.name).toLowerCase();
    const target = targetFor(current, ext);
    const bytes = await regularBytes(path.join(recordings, file.name), maxAudioSize);
    if (!validAudio(bytes, ext)) {
      const container = { '.m4a': 'M4A', '.webm': 'WebM' }[ext];
      throw Error(container ? `${container} 中未识别到有效音轨。` : '录音格式不支持，或文件头与扩展名不一致。');
    }
    return { ...row, status: 'ready', reason: '编号、台词版本与文件格式已核对。', target, sha256: hash(bytes), size: bytes.length };
  } catch (error) {
    return { ...row, status: 'invalid', reason: error.message };
  }
}

export async function reviewVoiceJob(jobDir, currentSheet) {
  const root = await directory(jobDir);
  const job = JSON.parse((await regularBytes(path.join(root, 'voice-job.json'), 64 * 1024 * 1024)).toString('utf8'));
  const issued = indexRows(job);
  const current = indexRows(currentSheet);
  if (job.workspaceId !== currentSheet.workspaceId || job.gameName !== currentSheet.gameName) throw Error('此录音任务属于其他资料库或作品。');
  const recordings = await directory(path.join(root, 'recordings'));
  const files = (await fs.readdir(recordings, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name, 'en'));
  const byId = new Map();
  const rows = [];
  for (const file of files) {
    const id = folded(path.parse(file.name).name);
    if (!issued.has(id)) {
      rows.push({ id: path.parse(file.name).name, filename: file.name, status: 'unknown', reason: '未匹配到任务中的台词 ID。' });
      continue;
    }
    if (!byId.has(id)) byId.set(id, []);
    byId.get(id).push(file);
  }
  for (const [id, old] of issued) rows.push(await auditRow(old, current.get(id), byId.get(id) || [], recordings));
  for (const [id, row] of current) {
    if (!issued.has(id)) rows.push({ ...row, status: 'new', reason: '发单后新增的台词，下次发单时收录。' });
  }

  // A delivery must not replace audio used elsewhere in the current scripts.
  const targets = new Map();
  function register(target, id) {
    const key = folded(target);
    if (!targets.has(key)) targets.set(key, new Set());
    targets.get(key).add(id);
  }
  for (const row of current.values()) if (row.voice && !row.voiceDynamic) register('game/vocal/' + row.voice, row.id);
  for (const target of currentSheet.otherVocalTargets || []) register('game/vocal/' + target, null);
  for (const row of rows) if (row.status === 'ready') register(row.target, row.id);
  const parentTargets = new Set();
  for (const target of targets.keys()) {
    let parent = path.posix.dirname(target);
    while (parent !== '.') { parentTargets.add(parent); parent = path.posix.dirname(parent); }
  }
  for (const row of rows) {
    if (row.status !== 'ready') continue;
    const key = folded(row.target);
    let parent = path.posix.dirname(key);
    while (parent !== '.' && !targets.has(parent)) parent = path.posix.dirname(parent);
    if (targets.get(key).size > 1 || parentTargets.has(key) || targets.has(parent)) {
      row.status = 'conflict';
      row.reason = '原交付路径与其他台词、音效或目录冲突。生成配音版可为本句建立独立绑定；按原路径交付需先拆分目标。';
    }
  }
  return { rows, readyCount: rows.filter(row => row.status === 'ready').length,
    reviewHash: hash(json([root, job.workspaceId, job.gameName, rows])) };
}

export async function exportReviewedVoices(parentDir, jobDir, currentSheet, review, verifySource) {
  const parent = await directory(parentDir);
  const root = await directory(jobDir);
  if (isWithin(root, parent)) throw Error('请选择录音任务以外的交付目录。');
  const fresh = await reviewVoiceJob(root, currentSheet);
  if (fresh.reviewHash !== review?.reviewHash) throw Error('录音或台词核对结果已变化，请刷新预览后再导出。');
  const ready = fresh.rows.filter(row => row.status === 'ready');
  if (!ready.length) throw Error('没有可交付的录音。');
  const destination = await publish(parent, '配音交付', async staging => {
    const entries = [];
    for (const row of ready) {
      const recordingDir = await directory(path.join(root, 'recordings'));
      const bytes = await regularBytes(path.join(recordingDir, row.filename), maxAudioSize);
      if (hash(bytes) !== row.sha256) throw Error(`录音 ${row.filename} 在交付期间改变，请重新核对。`);
      const file = path.join(staging, ...row.target.split('/'));
      await fs.mkdir(path.dirname(file), { recursive: true });
      await directory(path.dirname(file));
      await fs.writeFile(file, bytes, { flag: 'wx' });
      entries.push({ id: row.id, nodeId: row.nodeId, scene: row.scene, line: row.line, speaker: row.speaker,
        text: row.text, fingerprint: row.fingerprint, target: row.target, filename: row.filename, size: bytes.length,
        sha256: row.sha256, needsVoiceBinding: !row.voice });
    }
    await fs.writeFile(path.join(staging, 'voice-delivery.json'), json({ schemaVersion: 1,
      gameName: currentSheet.gameName, workspaceId: currentSheet.workspaceId, reviewHash: fresh.reviewHash, entries }), { flag: 'wx' });
  }, verifySource);
  return { directory: destination, count: ready.length };
}

// A shared delivery target prevents exporting to that path. Each line in a
// voiced edition receives a new file, so those verified takes can still be used.
export function canBindRecording(row) {
  return row.status === 'ready' || row.status === 'conflict';
}

export async function readReviewedRecording(jobDir, review, id) {
  const row = review.rows.find(item => item.id === id && canBindRecording(item));
  if (!row) throw Error('请选择已核对的录音。');
  const recordings = await directory(path.join(jobDir, 'recordings'));
  const bytes = await regularBytes(path.join(recordings, row.filename), maxAudioSize);
  if (hash(bytes) !== row.sha256) throw Error('录音在核对后已变化，请重新核对再试听。');
  return { bytes, type: recordingMimeType(row.filename) };
}

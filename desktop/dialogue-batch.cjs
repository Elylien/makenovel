'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');

const digest = text => createHash('sha256').update(text).digest('hex');
const busy = new Set();
const noHistory = { remaining: 0, batchId: null, query: '', replacement: '' };

async function entries(directory) {
  try { return await fs.readdir(directory); }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
}

async function persist(filename, data) {
  const temporary = filename + '.' + randomUUID() + '.tmp';
  try {
    await fs.writeFile(temporary, JSON.stringify(data), { flag: 'wx', flush: true });
    await fs.rename(temporary, filename);
  } finally { await fs.rm(temporary, { force: true }); }
}

async function latest(directory) {
  const batches = (await entries(directory)).filter(name => /^\d{13}-[a-f0-9-]{36}$/.test(name)).sort().reverse();
  for (const batchId of batches) {
    const folder = path.join(directory, batchId);
    const files = (await entries(folder)).filter(name => /^scene-\d+\.json$/.test(name)).sort().reverse();
    if (files.length) {
      const { query, replacement } = JSON.parse(await fs.readFile(path.join(folder, 'batch.json'), 'utf8'));
      return { folder, files, summary: { remaining: files.length, batchId, query, replacement } };
    }
  }
  return { summary: noHistory };
}

async function removeEmptyBatch(folder) {
  const names = await entries(folder);
  if (names.every(name => name === 'batch.json')) {
    await fs.rm(path.join(folder, 'batch.json'), { force: true });
    await fs.rmdir(folder);
  }
}

class DialogueBatch {
  constructor(run, getRoot) {
    this.run = run;
    this.getRoot = getRoot;
    this.review = null;
    this.generation = 0;
  }
  discard() { this.review = null; this.generation++; }
  async perform(action, value) {
    if (action === 'replace-preview') {
      this.discard();
      const generation = this.generation;
      const report = await this.run('replace-preview', value);
      if (generation !== this.generation) throw new Error('作品已切换，请重新预览。');
      const token = randomUUID();
      this.review = { token, report };
      return { ...report, token };
    }
    const { gameName, workspaceId } = value;
    if (!gameName || !/^[a-f0-9]{64}$/.test(workspaceId)) throw new Error('请先读取作品并确认资料库。');
    const scope = { gameName, workspaceId };
    const directory = path.join(this.getRoot(), digest(JSON.stringify([workspaceId, gameName])));
    if (busy.has(directory)) throw new Error('此作品正在批改或撤销，请稍后重试。');
    if (action === 'replace-history') return (await latest(directory)).summary;
    busy.add(directory);
    try {
      if (action === 'replace-apply') return await this.apply(directory, scope, value);
      if (action === 'replace-undo') return await this.undo(directory, scope, value.batchId);
      throw new Error('未知批改操作。');
    } finally { busy.delete(directory); }
  }
  async apply(directory, scope, { token, indices }) {
    const { report, token: reviewedToken } = this.review || {};
    if (!report || token !== reviewedToken || scope.workspaceId !== report.workspaceId || scope.gameName !== report.gameName) {
      throw new Error('请重新预览对白差异后再应用。');
    }
    if (!Array.isArray(indices) || !indices.length || indices.some(i => !Number.isInteger(i) || i < 0 || i >= report.matches.length) || new Set(indices).size !== indices.length) {
      throw new Error('请选择本次预览中的对白。');
    }
    const { scenes } = await this.run('replace-prepare', { ...scope, matches: indices.map(i => report.matches[i]) });
    if (!scenes.length) throw new Error('选中的对白没有变化。');
    this.discard();
    const last = (await latest(directory)).summary.batchId;
    const stamp = Math.max(Date.now(), last ? Number(last.slice(0, 13)) + 1 : 0);
    const folder = path.join(directory, stamp + '-' + randomUUID());
    await fs.mkdir(folder, { recursive: true });
    await persist(path.join(folder, 'batch.json'), { query: report.query, replacement: report.replacement });
    const issues = [];
    let applied = 0;
    for (const [index, scene] of scenes.entries()) {
      const filename = path.join(folder, 'scene-' + String(index).padStart(4, '0') + '.json');
      const { path: scenePath, before, baseRevision, proposedRevision } = scene;
      try {
        // Record the exact pre-image before issuing a write that may outlive this window.
        await persist(filename, { path: scenePath, before, baseRevision, proposedRevision });
        await this.run('replace-write', { ...scope, path: scenePath, text: scene.after, expectedRevision: baseRevision });
        applied++;
      } catch (error) {
        issues.push(scenePath + '：' + error.message);
        if (error.code === 'REVISION_CONFLICT' || error.code === 'WORKSPACE_CHANGED') {
          await fs.rm(filename, { force: true });
        }
        break;
      }
    }
    await removeEmptyBatch(folder);
    return { applied, issues, ...(await latest(directory)).summary };
  }
  async undo(directory, scope, batchId) {
    const batch = await latest(directory);
    if (!batchId || batchId !== batch.summary.batchId) throw new Error('最近一次批改记录已变化，请重新查看撤销记录。');
    const issues = [];
    let applied = 0;
    for (const filename of batch.files) {
      const file = path.join(batch.folder, filename);
      const scene = JSON.parse(await fs.readFile(file, 'utf8'));
      try {
        if (digest(scene.before) !== scene.baseRevision) throw new Error('撤销记录中的原稿校验失败。');
        const input = { ...scope, path: scene.path };
        const saved = await this.run('source', { gameName: scope.gameName, path: scene.path });
        if (saved.workspaceId !== scope.workspaceId) throw new Error('资料库已变化。');
        if (saved.revision !== scene.baseRevision) {
          if (saved.revision !== scene.proposedRevision) throw new Error('批改后又有编辑，已保留当前场景。');
          await this.run('replace-write', { ...input, text: scene.before, expectedRevision: scene.proposedRevision });
          applied++;
        }
        // At the original revision, a write was interrupted, or undo already completed.
        await fs.unlink(file);
      } catch (error) { issues.push(scene.path + '：' + error.message); }
    }
    await removeEmptyBatch(batch.folder);
    this.discard();
    return { applied, issues, ...(await latest(directory)).summary };
  }
}
module.exports = { DialogueBatch };

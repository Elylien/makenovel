'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');

const manifestName = 'makenovel-asset-credits.json';
const categories = new Set(['background', 'figure', 'bgm', 'se', 'vocal', 'animation', 'video']);
const statuses = new Set(['ready', 'pending', 'placeholder']);
const fields = ['author', 'source', 'license', 'credit'];
const pendingWrites = new Map();
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const digest = value => createHash('sha256').update(value).digest('hex');
const isDigest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const canonicalCase = value => process.platform === 'win32' ? value.toLowerCase() : value;

function categoryOf(assetPath) {
  if (typeof assetPath !== 'string') return null;
  const [game, category, ...parts] = assetPath.split('/');
  if (game !== 'game' || !categories.has(category) || !parts.length) return null;
  if (parts.some(part => !part || part.startsWith('.') || /[<>:"\\|?*%\x00-\x1f\x7f]/u.test(part))) return null;
  return category;
}

function validateEntry(entry) {
  if (!record(entry) || !statuses.has(entry.status) || fields.some(key => typeof entry[key] !== 'string')) {
    throw new Error('素材署名记录格式无效。');
  }
  if (entry.status === 'ready' && ['author', 'source', 'license'].some(key => !entry[key].trim())) {
    throw new Error('登记为已就绪前，请填写作者、来源和许可。');
  }
}

async function readManifest(filename) {
  let stat;
  try { stat = await fs.lstat(filename); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return { signature: null, data: { schemaVersion: 1, entries: {} } };
  }
  if (!stat.isFile()) throw new Error('作品的署名清单必须是普通文件。');
  const bytes = await fs.readFile(filename);
  let data;
  try { data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); }
  catch { throw new Error('作品的署名清单已损坏，请先检查原文件。'); }
  if (!record(data) || data.schemaVersion !== 1 || !record(data.entries)) throw new Error('署名清单格式或版本不受支持。');
  for (const [key, entry] of Object.entries(data.entries)) {
    if (!categoryOf(key) || !record(entry) || !isDigest(entry.revision)) throw new Error('署名清单的素材路径或版本无效。');
    validateEntry(entry);
  }
  return { signature: digest(bytes), data };
}

function makeView(catalog, manifest) {
  const { gameName, workspaceId, assets } = catalog;
  const items = new Map();
  for (const asset of assets) {
    if (asset.category === 'scene') continue;
    if (!categories.has(asset.category) || categoryOf(asset.path) !== asset.category || !isDigest(asset.revision) || items.has(asset.path)) {
      throw new Error('素材目录包含无效的素材记录。');
    }
    const entry = manifest.data.entries[asset.path] ?? null;
    let state = 'unregistered';
    if (entry) state = entry.revision === asset.revision ? entry.status : 'changed';
    items.set(asset.path, { path: asset.path, category: asset.category, revision: asset.revision, state, entry });
  }
  const total = items.size;
  for (const [key, entry] of Object.entries(manifest.data.entries)) {
    if (!items.has(key)) items.set(key, { path: key, category: categoryOf(key), revision: null, state: 'missing', entry });
  }
  const sorted = [...items.keys()].sort().map(key => items.get(key));
  const ready = sorted.filter(item => item.state === 'ready').length;
  const revision = digest(JSON.stringify([workspaceId, gameName, manifest.signature, sorted.map(item => [item.path, item.revision])]));
  return { gameName, revision, items: sorted, summary: { total, ready, issues: total - ready, missing: items.size - total } };
}

function createCreditsStore({ projectDir, readCatalog }) {
  const project = path.resolve(projectDir);
  const filename = path.join(project, manifestName);
  async function snapshot() {
    const gamesRoot = path.dirname(project);
    const [gamesStat, projectStat] = await Promise.all([fs.lstat(gamesRoot), fs.lstat(project)]);
    if (!gamesStat.isDirectory() || !projectStat.isDirectory()) throw new Error('请选择普通作品目录。');
    const [actualRoot, catalog, manifest] = await Promise.all([fs.realpath(gamesRoot), readCatalog(), readManifest(filename)]);
    if (catalog.gameName !== path.basename(project) || catalog.workspaceId !== digest(canonicalCase(actualRoot))
      || !isDigest(catalog.revision) || !Array.isArray(catalog.assets)) throw new Error('素材目录与当前作品资料库不匹配。');
    return { catalog, manifest, view: makeView(catalog, manifest) };
  }
  async function list() { return (await snapshot()).view; }

  async function write({ revision, paths, entry }) {
    validateEntry(entry);
    if (!Array.isArray(paths) || !paths.length) throw new Error('请选择要登记的素材。');
    const current = await snapshot();
    const stale = () => new Error('素材目录或署名清单已改变，请刷新后重新登记。');
    if (revision !== current.view.revision) throw stale();
    const entries = { ...current.manifest.data.entries };
    const selected = new Map(current.view.items.filter(item => item.revision !== null).map(item => [item.path, item.revision]));
    for (const key of new Set(paths)) {
      if (!selected.has(key)) throw new Error('仅可登记当前作品目录中存在的素材。');
      const next = { ...entries[key], status: entry.status, revision: selected.get(key) };
      for (const field of fields) next[field] = entry[field];
      entries[key] = next;
    }
    const data = { ...current.manifest.data, entries };
    const bytes = JSON.stringify(data, null, 2) + '\n';
    const tmp = path.join(project, '.' + manifestName + '.' + randomUUID() + '.tmp');
    const handle = await fs.open(tmp, 'wx');
    try {
      try { await handle.writeFile(bytes, 'utf8'); }
      finally { await handle.close(); }
      if ((await list()).revision !== revision) throw stale();
      await fs.rename(tmp, filename);
    } finally { await fs.rm(tmp, { force: true }); }
    return makeView(current.catalog, { signature: digest(bytes), data });
  }

  function save(input) {
    // A window may construct a new store for every IPC call. Serialize by project across those stores.
    const key = canonicalCase(project);
    const previous = pendingWrites.get(key) ?? Promise.resolve();
    const result = previous.then(() => write(input));
    const settled = result.then(() => {}, () => {});
    pendingWrites.set(key, settled);
    settled.then(() => { if (pendingWrites.get(key) === settled) pendingWrites.delete(key); });
    return result;
  }
  return { list, save };
}

module.exports = { createCreditsStore };

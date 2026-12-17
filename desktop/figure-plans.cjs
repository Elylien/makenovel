'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { validProjectName, validAssetSegment } = require('./config.cjs');

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const validName = name => validProjectName(name) && !name.startsWith('.') && name.length <= 160;

function planItems(items) {
  if (!Array.isArray(items) || items.length < 2 || items.length > 24) throw new Error('每个方案需要 2 至 24 张立绘。');
  const paths = new Set();
  return items.map(item => {
    const { path: file, revision, anchor } = item || {};
    const parts = typeof file === 'string' ? file.split('/') : [];
    if (parts.length < 3 || parts[0] !== 'game' || parts[1] !== 'figure' || !/\.png$/i.test(file)
      || !parts.slice(2).every(validAssetSegment)
      || paths.has(file.toLowerCase()) || typeof revision !== 'string' || !/^[0-9a-f]{64}$/.test(revision)
      || !Number.isSafeInteger(anchor?.x) || anchor.x < 0 || !Number.isSafeInteger(anchor?.y) || anchor.y < 0)
      throw new Error('方案中的立绘路径、版本或锚点无效。');
    paths.add(file.toLowerCase());
    return { path: file, revision, anchor: { x: anchor.x, y: anchor.y } };
  });
}

function createPlanStore(projectDir, validateSelection, projectWrites) {
  const dir = path.join(projectDir, 'makenovel-figure-layouts');
  async function directory(create = false) {
    for (const folder of [path.dirname(projectDir), projectDir])
      if (!(await fs.lstat(folder)).isDirectory()) throw new Error('作品目录不可用。');
    if (create) await fs.mkdir(dir, { recursive: true });
    const stat = await fs.lstat(dir).catch(err => { if (err.code !== 'ENOENT') throw err; });
    if (stat && !stat.isDirectory()) throw new Error('校准方案目录不可用。');
    return !!stat;
  }
  function filename(name) {
    if (!validName(name)) throw new Error('请输入有效的方案名，最多 160 个字符。');
    return path.join(dir, name + '.json');
  }
  async function read(file) {
    const stat = await fs.lstat(file);
    if (!stat.isFile() || stat.size > 2 * 1024 * 1024) throw new Error('方案须为 2 MiB 以内的普通 JSON 文件。');
    return fs.readFile(file);
  }
  async function forImage(source) {
    if (typeof source !== 'string' || !source.startsWith('game/figure/')) throw new Error('请选择当前作品的立绘。');
    if (!await directory()) return { plans: [], unreadable: 0 };
    const plans = [];
    let unreadable = 0;
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith('.json') || entry.name.startsWith('.')) continue;
      try {
        const { name, revision, items } = await load(entry.name.slice(0, -5));
        if (items.some(item => item.path === source)) plans.push({ name, revision, paths: items.map(item => item.path) });
      } catch { unreadable++; }
    }
    return { plans: plans.sort((a,b) => a.name.localeCompare(b.name, 'zh-CN')), unreadable };
  }
  async function marks(query, measure) {
    const { name, revision, paths } = query || {};
    const changed = () => new Error('校准方案已改变，请刷新后重试。');
    const plan = await load(name);
    if (!revision || plan.revision !== revision) throw changed();
    if (!Array.isArray(paths) || paths.length < 1 || paths.length > 2 || new Set(paths).size !== paths.length) {
      throw new Error('请选择一至两张立绘。');
    }
    const result = [];
    for (const key of paths) {
      const item = plan.items.find(i => i.path === key);
      if (!item) throw new Error('立绘不在当前校准方案中。');
      try { result.push(await measure(item)); }
      catch { throw new Error('无法核对立绘，请检查文件并重新校准。'); }
    }
    if ((await load(name)).revision !== revision) throw changed();
    return result;
  }
  async function list() {
    if (!await directory()) return [];
    const plans = [];
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      const name = entry.name.slice(0, -5);
      if (entry.isFile() && entry.name.endsWith('.json') && validName(name))
        plans.push({ name, revision: digest(await read(filename(name))) });
    }
    return plans.sort((a,b) => a.name.localeCompare(b.name,'zh-CN'));
  }
  async function load(name) {
    const file = filename(name);
    await directory();
    const bytes = await read(file);
    let data;
    try { data = JSON.parse(bytes.toString('utf8')); } catch { throw new Error('方案文件损坏，请检查原文件。'); }
    if (data?.schemaVersion !== 1) throw new Error('不支持此方案版本。');
    return { name, revision: digest(bytes), items: planItems(data.items) };
  }
  async function saveLocked({name, revision, items}) {
    const file = filename(name);
    items = planItems(items);
    await validateSelection(items);
    await directory(true);
    const bytes = JSON.stringify({schemaVersion: 1, items}, null, 2) + '\n';
    const tmp = path.join(dir, '.' + randomUUID() + '.tmp');
    await fs.writeFile(tmp, bytes, { flag: 'wx' });
    try {
      if (revision === null) {
        try { await fs.link(tmp, file); }
        catch (err) { if (err.code === 'EEXIST') throw new Error('已有同名方案，请重新打开它或另取名称。'); throw err; }
      } else {
        const previous = await load(name);
        if (previous.revision !== revision) throw new Error('方案已更改，请重新打开或另存。');
        await fs.rename(tmp, file);
      }
    } finally { await fs.rm(tmp,{force:true}); }
    return { name, revision: digest(bytes), items };
  }
  const save = plan => projectWrites.withProjectWrite(path.basename(projectDir), () => saveLocked(plan));
  return { list, load, save, forImage, marks };
}
module.exports = { createPlanStore };

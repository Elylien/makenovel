'use strict';
const { promises: fs, createReadStream, constants } = require('./physical-fs.cjs');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { isWithin } = require('./import-game.cjs');
const { projectNamePrefix } = require('./config.cjs');
const { fileDigest } = require('./delivery-digest.cjs');
const RECEIPT = 'makenovel-export.json';
const INCOMPLETE = 'MAKENOVEL_DELIVERY_INCOMPLETE.txt';
const CREDITS = '素材署名.txt';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const hashPattern = /^[a-f0-9]{64}$/;

// The Windows folder and the streaming ZIP must ship exactly the same
// reviewed text, never a filename supplied by the renderer or the ledger.
function checkCreditName(names) {
  if (names.some(name => name.split('/')[0].toLowerCase() === CREDITS)) {
    throw new Error('素材署名与播放器文件名冲突，请检查播放器模板。');
  }
}

function creditEntry(hashes, credits) {
  if (!credits) return null;
  if (typeof credits.text !== 'string' || !credits.text.trim()) throw new Error('公开署名为空，请重新检查。');
  checkCreditName(Object.keys(hashes));
  const bytes = Buffer.from(credits.text);
  return { name: CREDITS, bytes, hash: sha(bytes) };
}

function safeSegment(name) {
  return typeof name === 'string' && name && name !== '.' && name !== '..'
    && !/[<>:"/\\|?*\u0000-\u001f\u007f]/u.test(name) && !/[. ]$/u.test(name)
    && !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(name);
}

async function plainDirectory(directory) {
  if (!path.isAbsolute(directory)) throw new Error('交付路径必须是绝对路径。');
  let current = path.resolve(directory);
  while (true) {
    const stat = await fs.lstat(current);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error(`不支持链接目录：${current}`);
    const parent = path.dirname(current);
    if (parent === current) return;
    current = parent;
  }
}

async function digest(file, root, index, relative) {
  const stat = await fs.lstat(file);
  if (!stat.isFile() || stat.isSymbolicLink() || !isWithin(root, await fs.realpath(file)))
    throw new Error(`文件类型或位置已改变：${file}`);
  const hash = index ? fileDigest() : createHash('sha256');
  for await (const bytes of createReadStream(file)) hash.update(bytes);
  const after = await fs.lstat(file);
  if (!after.isFile() || after.isSymbolicLink() || stat.ino !== after.ino || stat.size !== after.size || stat.mtimeMs !== after.mtimeMs)
    throw new Error(`读取期间文件已改变：${file}`);
  if (!index) return hash.digest('hex');
  const entry = hash.finish(relative);
  index.push(entry);
  return entry.sha256;
}

async function snapshot(root, ignoreMarker = false, index) {
  await plainDirectory(root);
  const realRoot = await fs.realpath(root);
  const hashes = Object.create(null);
  const folded = new Set();
  async function walk(relative) {
    for (const entry of await fs.readdir(path.join(root, relative), { withFileTypes: true })) {
      const name = relative ? `${relative}/${entry.name}` : entry.name;
      if (ignoreMarker && name === INCOMPLETE) continue;
      if (!safeSegment(entry.name) || folded.has(name.toLowerCase())) throw new Error(`不支持的文件名或大小写冲突：${name}`);
      folded.add(name.toLowerCase());
      if (entry.isSymbolicLink()) throw new Error(`不支持链接文件：${name}`);
      if (entry.isDirectory()) { await plainDirectory(path.join(root, name)); await walk(name); }
      else if (entry.isFile()) hashes[name] = await digest(path.join(root, name), realRoot, index, name);
      else throw new Error(`不支持的文件类型：${name}`);
    }
  }
  await walk('');
  return hashes;
}

function sameHashes(actual, expected, label) {
  const names = Object.keys(expected).sort();
  if (JSON.stringify(Object.keys(actual).sort()) !== JSON.stringify(names)) throw new Error(`${label}的文件集合已改变。`);
  for (const name of names) if (actual[name] !== expected[name]) throw new Error(`${label}的文件内容已改变：${name}`);
}

async function readReceipt(directory) {
  await plainDirectory(directory);
  const filename = path.join(directory, RECEIPT);
  const stat = await fs.lstat(filename);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 65536) throw new Error('导出收据必须是 64 KiB 以内的普通文件。');
  const bytes = await fs.readFile(filename);
  if (bytes.length > 65536) throw new Error('导出收据过大。');
  const receipt = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  if (receipt.schemaVersion !== 1 || receipt.status !== 'success' || !hashPattern.test(receipt.archiveSha256)
    || !hashPattern.test(receipt.manifestHash) || typeof receipt.projectId !== 'string'
    || (receipt.gameName !== undefined && !safeSegment(receipt.gameName))
    || !Number.isSafeInteger(receipt.verifiedArchiveFiles) || receipt.verifiedArchiveFiles < 1
    || typeof receipt.outputDirectory !== 'string' || !path.isAbsolute(receipt.outputDirectory)
    || path.resolve(receipt.outputDirectory) !== path.resolve(directory)
    || receipt.executable !== path.join(receipt.outputDirectory, 'WebGAL.exe')) throw new Error('导出收据无效或不属于此目录。');
  return { receipt, receiptHash: sha(bytes) };
}

// Only a direct, freshly verified export of this sealed version can be delivered.
// The renderer supplies neither a filesystem source nor a destination.
async function findLatestExport({ exportRoot, gameName, seal, shellRoot, asar }) {
  if (!safeSegment(gameName)) throw new Error('作品目录名称无效。');
  if (!seal || !hashPattern.test(seal.manifestHash) || typeof seal.projectId !== 'string') throw new Error('请先保存并封存当前作品。');
  await plainDirectory(exportRoot);
  const candidates = [];
  for (const entry of await fs.readdir(exportRoot, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
    const suffix = /-(\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z-[a-f0-9]{8})$/.exec(entry.name);
    if (!suffix || suffix.index === 0) continue;
    const stem = entry.name.slice(0, suffix.index);
    if (!gameName.startsWith(stem)) continue;
    const source = path.join(exportRoot, entry.name);
    let info;
    try { info = await readReceipt(source); } catch { continue; } // incomplete exports have no usable success receipt
    if ((info.receipt.gameName ?? stem) === gameName && info.receipt.projectId === seal.projectId && info.receipt.manifestHash === seal.manifestHash)
      candidates.push({ source, suffix: suffix[1], ...info });
  }
  candidates.sort((a, b) => b.suffix.localeCompare(a.suffix));
  const selected = candidates[0];
  if (!selected) throw new Error('当前封存版本还没有成功的 Windows 导出，请先在编辑器“导出”中生成 EXE。');
  const hashes = await snapshot(selected.source);
  if (hashes[RECEIPT] !== selected.receiptHash || hashes['resources/app.asar'] !== selected.receipt.archiveSha256)
    throw new Error('最近成功导出的内容已改变，请重新导出后交付。');
  if (!hashes['WebGAL.exe'] || hashes[INCOMPLETE]) throw new Error('导出包不完整，请重新导出。');

  // Recheck the complete shell and unpacked native modules, not just app.asar.
  const shellHashes = await snapshot(shellRoot);
  const expected = Object.fromEntries(Object.entries(shellHashes).filter(([name]) => !name.startsWith('resources/app/')));
  if (hashes['icon.ico']) expected['icon.ico'] = hashes['icon.ico']; // declared custom icon is allowed by the exporter
  expected[RECEIPT] = selected.receiptHash;
  expected['resources/app.asar'] = selected.receipt.archiveSha256;
  const archive = path.join(selected.source, 'resources/app.asar');
  let archiveFiles = 0;
  for (const item of asar.listPackage(archive, { isPack: false })) {
    const name = item.replace(/\\/g, '/').replace(/^\/+/, '');
    const stat = asar.statFile(archive, path.normalize(name), false);
    if ('link' in stat) throw new Error('导出归档包含链接，不能交付。');
    if ('files' in stat) continue;
    archiveFiles++;
    const shellFile = shellHashes[`resources/app/${name}`];
    if (!name.startsWith('public/') && (!shellFile || sha(asar.extractFile(archive, path.normalize(name))) !== shellFile))
      throw new Error(`播放器归档与模板不一致：${name}`);
    if (stat.unpacked) expected[`resources/app.asar.unpacked/${name}`] = sha(asar.extractFile(archive, path.normalize(name)));
    if (name.startsWith('node_modules/steamworks.js/dist/') && !stat.unpacked) throw new Error(`原生依赖未解包：${name}`);
  }
  if (archiveFiles !== selected.receipt.verifiedArchiveFiles) throw new Error('归档文件数量与导出收据不一致。');
  const manifest = JSON.parse(asar.extractFile(archive, path.normalize('public/game/makenovel-manifest.json')).toString('utf8'));
  if (manifest.projectId !== seal.projectId || manifest.manifestHash !== seal.manifestHash) throw new Error('归档作品身份与封存版本不一致。');
  sameHashes(hashes, expected, '导出播放器');
  sameHashes(await snapshot(selected.source), hashes, '导出播放器');
  sameHashes(await snapshot(shellRoot), shellHashes, '播放器模板');
  return { ...selected, hashes, gameName };
}

async function deliverExport({ verified, parent, logRoot, gamesRoot, credits }) {
  const source = verified.source;
  await plainDirectory(parent);
  await plainDirectory(source);
  await plainDirectory(logRoot);
  const realSource = await fs.realpath(source);
  const realParent = await fs.realpath(parent);
  if (gamesRoot && isWithin(await fs.realpath(gamesRoot), realParent)) {
    throw new Error('请选择作品库外的交付文件夹，避免将游戏写入其他作品。');
  }
  if (isWithin(realSource, realParent) || isWithin(realParent, realSource))
    throw new Error('目标文件夹不能是导出包本身、其内部目录或包含导出包的上层目录。');
  sameHashes(await snapshot(source), verified.hashes, '原导出包');
  // The source receipt includes absolute paths from the author's machine.
  // Verify it on both source scans, but never ship it to players.
  const fileHashes = { ...verified.hashes };
  delete fileHashes[RECEIPT];
  const extra = creditEntry(fileHashes, credits);
  const destination = path.join(realParent, `${projectNamePrefix(verified.gameName, 80)}-delivery-${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}`);
  // Exclusive mkdir and COPYFILE_EXCL: never merge, replace or reuse an output.
  await fs.mkdir(destination);
  const marker = path.join(destination, INCOMPLETE);
  const initial = '交付尚未完成，请勿运行或分发此目录。原始导出包未修改。\n';
  await fs.writeFile(marker, initial, { flag: 'wx' });
  try {
    for (const [name, hash] of Object.entries(fileHashes)) {
      await plainDirectory(source); await plainDirectory(destination);
      const input = path.join(source, name), output = path.join(destination, name);
      if (await digest(input, realSource) !== hash) throw new Error(`交付期间源文件已改变：${name}`);
      await fs.mkdir(path.dirname(output), { recursive: true });
      await plainDirectory(path.dirname(output));
      try { await fs.copyFile(input, output, constants.COPYFILE_EXCL); }
      catch (error) {
        if (!['EPERM', 'EACCES'].includes(error.code)) throw error;
        const copyDenial = { stage: 'delivery', at: new Date().toISOString(), code: error.code, file: path.basename(input) };
        const message = `Windows 拒绝复制“${copyDenial.file}”（${error.code}）。请检查写入权限和防护记录。\n${error.message}`;
        throw Object.assign(new Error(message), { copyDenial });
      }
      if (await digest(output, destination) !== hash) throw new Error(`交付副本校验失败：${name}`);
    }
    if (extra) {
      await plainDirectory(destination);
      await fs.writeFile(path.join(destination, extra.name), extra.bytes, { flag: 'wx' });
      fileHashes[extra.name] = extra.hash;
    }
    sameHashes(await snapshot(source), verified.hashes, '原导出包');
    sameHashes(await snapshot(destination, true), fileHashes, '交付副本');
    if (extra) await credits.verify();
    const report = { schemaVersion: 1, status: 'success', checkedAt: new Date().toISOString(), source, destination,
      executable: path.join(destination, 'WebGAL.exe'), projectId: verified.receipt.projectId,
      manifestHash: verified.receipt.manifestHash, fileCount: Object.keys(fileHashes).length,
      originalReceiptUnchanged: true, fileHashes };
    const reportPath = path.join(logRoot, `delivery-${randomUUID()}.json`);
    await fs.unlink(marker);
    await fs.writeFile(reportPath, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
    return { ...report, reportPath };
  } catch (error) {
    // Keep only this fresh directory for diagnosis, including a visible marker.
    // Never clean an old export, another delivery, or any player data.
    await plainDirectory(destination);
    const markerStat = await fs.lstat(marker).catch(() => null);
    const reason = error.copyDenial ? error.copyDenial.at + ' ' + error.message.split('\n', 1)[0] : String(error.message);
    if (!markerStat || (markerStat.isFile() && !markerStat.isSymbolicLink()))
      await fs.writeFile(marker, initial + reason + '\n', { flag: markerStat ? 'w' : 'wx' }).catch(() => {});
    throw Object.assign(new Error(`交付未完成。诊断目录：${destination}\n${error.message}`), { copyDenial: error.copyDenial });
  }
}

module.exports = { findLatestExport, deliverExport, snapshot, sameHashes, plainDirectory, INCOMPLETE,
  CREDITS, creditEntry, checkCreditName };

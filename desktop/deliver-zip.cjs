'use strict';
const nativeFs = 'electron' in process.versions ? require('original-fs') : require('node:fs');
const fs = nativeFs.promises;
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { Readable } = require('node:stream');
const { deliverExport, snapshot, sameHashes } = require('./deliver-export.cjs');
const { fileDigest } = require('./delivery-digest.cjs');

const INSTRUCTIONS = Buffer.from('Windows 游戏使用说明\r\n\r\n1. 将整个 ZIP 解压到一个文件夹。\r\n2. 双击文件夹中的 WebGAL.exe 开始游戏。\r\n3. 保留所有 resources、DLL 和其他随附文件，不要只复制 EXE，也不要直接在压缩包里运行。\r\n\r\n本包包含游戏运行时，无需安装 MakeNovel Studio、Node 或打开浏览器。\r\n本包为 Windows x64 未签名目录版，不是安装器。\r\n存档由播放器保存在本机用户数据目录，分发包不包含作者的玩家存档。\r\n', 'utf8');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

// Stream entries back out of the finished ZIP. This verifies the actual archive,
// including large app.asar files, without loading the game into memory.
function verifyZip(filename, expected, yauzl, directoryFiles) {
  return new Promise((resolve, reject) => {
    yauzl.open(filename, { lazyEntries: true, autoClose: true, validateEntrySizes: true }, (error, zip) => {
      if (error) return reject(error);
      const seen = new Set();
      let settled = false;
      const fail = error => { if (!settled) { settled = true; zip.close(); reject(error); } };
      zip.on('error', fail);
      zip.on('end', () => {
        if (settled) return;
        if (seen.size !== Object.keys(expected).length) return fail(new Error('ZIP 文件集合不完整。'));
        settled = true; resolve(seen.size);
      });
      zip.on('entry', entry => {
        const name = entry.fileName;
        if (!Object.hasOwn(expected, name) || seen.has(name) || entry.isEncrypted())
          return fail(new Error(`ZIP 包含非预期条目：${name}`));
        seen.add(name);
        zip.openReadStream(entry, (error, stream) => {
          if (error) return fail(error);
          const hash = fileDigest();
          stream.on('data', data => hash.update(data));
          stream.on('error', fail);
          stream.on('end', () => {
            if (settled) return;
            // Each publication has one outer directory. A recipient may rename it.
            const file = hash.finish(name.slice(name.indexOf('/') + 1));
            if (file.sha256 !== expected[name]) return fail(new Error(`ZIP 内容核验失败：${name}`));
            directoryFiles?.push(file);
            zip.readEntry();
          });
        });
      });
      zip.readEntry();
    });
  });
}

async function createZip({ directory, hashes, output, prefix, archiver, readEntry }) {
  const archive = archiver('zip', { zlib: { level: 6 } });
  const target = nativeFs.createWriteStream(output, { flags: 'wx' });
  const streams = [];
  const completed = new Promise((resolve, reject) => {
    const fail = error => { archive.abort(); target.destroy(); for (const stream of streams) stream.destroy(); reject(error); };
    target.on('error', fail); archive.on('error', fail); archive.on('warning', fail);
    target.on('close', resolve);
    archive.pipe(target);
    for (const name of Object.keys(hashes).sort()) {
      const stream = Readable.from((async function* () {
        yield* (readEntry ? readEntry(name) : nativeFs.createReadStream(path.join(directory, name)));
      })());
      streams.push(stream); stream.on('error', fail);
      archive.append(stream, { name: `${prefix}/${name}` });
    }
    archive.append(INSTRUCTIONS, { name: `${prefix}/开始游戏.txt` });
  });
  // Attach the rejection handler before finalize can emit an asynchronous error.
  const finalizing = archive.finalize();
  await Promise.all([completed, finalizing]);
}

async function deliverZip({ verified, parent, logRoot, gamesRoot, archiver, yauzl, credits }) {
  // Reuse the exact sealed-export checks and exclusive complete-directory copy.
  // A ZIP failure leaves this usable directory and a .partial file for diagnosis.
  const copy = await deliverExport({ verified, parent, logRoot, gamesRoot, credits });
  const filename = `${copy.destination}.zip`;
  const partial = `${filename}.${randomUUID()}.partial`;
  const prefix = path.basename(copy.destination);
  const expected = Object.fromEntries(Object.entries(copy.fileHashes).map(([name, hash]) => [`${prefix}/${name}`, hash]));
  if (Object.hasOwn(copy.fileHashes, '开始游戏.txt')) throw new Error('游戏包已有同名使用说明，无法添加 ZIP 说明。');
  expected[`${prefix}/开始游戏.txt`] = digest(INSTRUCTIONS);
  try {
    await createZip({ directory: copy.destination, hashes: copy.fileHashes, output: partial, prefix, archiver });
    sameHashes(await snapshot(copy.destination), copy.fileHashes, 'ZIP 交付副本');
    sameHashes(await snapshot(verified.source), verified.hashes, '原导出包');
    const directoryFiles = [];
    const entryCount = await verifyZip(partial, expected, yauzl, directoryFiles);
    const hash = createHash('sha256');
    for await (const bytes of nativeFs.createReadStream(partial)) hash.update(bytes);
    const zipSha256 = hash.digest('hex');
    if (credits) await credits.verify();
    // Hard-link publication is exclusive even when an unexpected path appears.
    await fs.link(partial, filename);
    await fs.unlink(partial);
    const report = { schemaVersion: 1, status: 'success', format: 'windows-portable-zip', checkedAt: new Date().toISOString(),
      zip: filename, zipSha256, bytes: (await fs.stat(filename)).size, entryCount, fileCount: copy.fileCount,
      directory: copy.destination, source: verified.source, projectId: copy.projectId, manifestHash: copy.manifestHash,
      directoryReport: copy.reportPath, entryHashes: expected, instructions: '解压完整文件夹后运行 WebGAL.exe' };
    const reportPath = path.join(logRoot, `delivery-zip-${randomUUID()}.json`);
    await fs.writeFile(reportPath, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
    return { ...report, reportPath, directoryFiles };
  } catch (error) {
    throw new Error(`ZIP 未完成，不能分发 .partial 文件。已核验的目录副本：${copy.destination}\n${error.message}`);
  }
}

module.exports = { deliverZip, verifyZip, createZip, INSTRUCTIONS };

// Build a single portable ZIP from the reviewed game and the installed player.
// Only the ZIP is written at the destination. No secondary game or export directory.
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, promises as fs } from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import config from './config.cjs';
import delivery from './deliver-export.cjs';
import { changed, desktopRevision, sha } from './release-review.mjs';

const archive = 'resources/app.asar';
const instructions = '开始游戏.txt';
const native = 'node_modules/steamworks.js/dist/';

function asset(files, locations, name) {
  if (name === 'public/manifest.json') return Buffer.from(files.exportManifest);
  if (name.startsWith('public/')) {
    const file = name.slice(7);
    if (file.startsWith('game/')) return path.join(locations.sourceRoot, file);
    if (Object.hasOwn(files.engineSnapshot, file)) return path.join(files.engineRoot, file);
  }
  return path.join(locations.shellRoot, files.appPrefix, name);
}

// Verify the bytes on both reads. A version check before and after the build
// alone would miss a file briefly replaced during compression.
async function* checked(source, expected, manifest) {
  if (Buffer.isBuffer(source)) {
    if (sha(source) !== expected) throw changed();
    yield source;
    return;
  }
  await manifest.assertPlainDirectory(path.dirname(source));
  const stat = await fs.lstat(source);
  if (!stat.isFile() || stat.isSymbolicLink()) throw changed();
  const hash = createHash('sha256');
  for await (const bytes of createReadStream(source)) {
    hash.update(bytes);
    yield bytes;
  }
  if (hash.digest('hex') !== expected) throw changed();
}

// @electron/asar 3.4's public packer writes a separate directory of native
// modules. Use its own index, integrity blocks and Pickle encoding to stream
// the same layout into archiver. The native entries stay beside app.asar.
async function prepareEntries({ require, manifest }, locations, files, credits) {
  const { Filesystem } = require('@electron/asar/lib/filesystem');
  const { Pickle } = require('@electron/asar/lib/pickle');
  const base = path.join(locations.shellRoot, files.appPrefix);
  const tree = new Filesystem(base);
  const readers = new Map(), names = new Set();
  const hashes = Object.create(null);
  function add(name, expected, read) {
    const key = name.toLowerCase();
    if (names.has(key) || key === instructions || name.split('/').some(part => !part || part === '.' || part === '..' || /[\\:]/.test(part))) {
      throw new Error('ZIP 文件名冲突或路径无效。');
    }
    names.add(key);
    hashes[name] = expected;
    readers.set(name, read);
  }
  for (const [name, hash] of Object.entries(files.shell)) {
    if (name.startsWith(files.appPrefix) || (name === 'icon.ico' && files.source['icons/electron/icon.ico'])) continue;
    add(name, hash, () => checked(path.join(locations.shellRoot, name), hash, manifest));
  }
  const icon = files.source['icons/electron/icon.ico'];
  if (icon) add('icon.ico', icon, () => checked(path.join(locations.sourceRoot, 'icons/electron/icon.ico'), icon, manifest));
  const extra = delivery.creditEntry(hashes, credits);
  if (extra) add(extra.name, extra.hash, () => checked(extra.bytes, extra.hash, manifest));

  const body = [];
  for (const name of Object.keys(files.expected).sort()) {
    const source = asset(files, locations, name);
    const hash = files.expected[name];
    const stat = Buffer.isBuffer(source) ? { size: source.length, mode: 0 } : await fs.lstat(source);
    const read = () => checked(source, hash, manifest);
    const unpacked = name.startsWith(native);
    await tree.insertFile(path.join(base, name), () => Readable.from(read()), unpacked, { type: 'file', stat });
    const entry = tree.getFile(path.normalize(name), false);
    if (entry.integrity.hash !== hash || entry.size !== stat.size) throw changed();
    if (unpacked) add(archive + '.unpacked/' + name, hash, read);
    else body.push(read);
  }
  const header = Pickle.createEmpty();
  header.writeString(JSON.stringify(tree.getHeader()));
  const data = header.toBuffer();
  const length = Pickle.createEmpty();
  length.writeUInt32(data.length);
  add(archive, null, async function* () {
    const hash = createHash('sha256');
    for (const bytes of [length.toBuffer(), data]) {
      hash.update(bytes);
      yield bytes;
    }
    for (const read of body) {
      for await (const bytes of read()) {
        hash.update(bytes);
        yield bytes;
      }
    }
    hashes[archive] = hash.digest('hex');
  });
  return { hashes, readEntry: name => readers.get(name)() };
}

async function identity(file) {
  const stat = await fs.lstat(file, { bigint: true });
  if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1n) throw changed();
  return [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join('/');
}

export async function publishZipOnly(context, windows, parent, verifySeal, credits) {
  const { gameName, exporter, manifest, logRoot, require, zip } = context;
  const { locations, revision } = windows;
  const inspect = async () => {
    const files = await exporter.inspectDesktopFiles(locations);
    if (desktopRevision(files) !== revision) throw changed();
    return files;
  };
  const sealed = await verifySeal();
  const files = await inspect();
  const { hashes, readEntry } = await prepareEntries(context, locations, files, credits);
  const prefix = config.projectNamePrefix(gameName, 80) + '-' + sealed.manifestHash.slice(0, 8) + '-' + randomUUID().slice(0, 8);
  const location = path.join(parent, prefix + '.zip');
  const partial = location + '.' + randomUUID() + '.partial';
  await manifest.assertPlainDirectory(logRoot);
  await manifest.assertPlainDirectory(parent);
  await zip.createZip({ hashes, readEntry, output: partial, prefix, archiver: require('archiver') });
  const before = await identity(partial);
  if (!hashes[archive]) throw changed();
  const expected = Object.fromEntries(Object.entries(hashes).map(([name, hash]) => [prefix + '/' + name, hash]));
  expected[prefix + '/' + instructions] = sha(zip.INSTRUCTIONS);
  const directoryFiles = [];
  const fileCount = await zip.verifyZip(partial, expected, require('yauzl'), directoryFiles);
  const digest = createHash('sha256');
  for await (const chunk of createReadStream(partial)) digest.update(chunk);
  const sha256 = digest.digest('hex');
  const latest = await inspect();
  exporter.assertDesktopHashes(latest.source, files.source, '作者作品');
  await verifySeal();
  if (credits) await credits.verify();
  await manifest.assertPlainDirectory(parent);
  if (before !== await identity(partial)) throw changed();
  // Exclusive publication. Leave failed partials for diagnosis. No keys,
  // internal paths or build receipts are added to the portable archive.
  try { await fs.link(partial, location); }
  catch (error) { throw context.writer.publicationError(error); }
  await fs.unlink(partial);
  const bytes = (await fs.stat(location)).size;
  const report = { schemaVersion: 1, status: 'success', format: 'windows-portable-zip', checkedAt: new Date().toISOString(),
    zip: location, zipSha256: sha256, bytes, entryCount: fileCount, fileCount: fileCount - 1, ...sealed,
    archiveSha256: hashes[archive], verifiedArchiveFiles: Object.keys(files.expected).length,
    entryHashes: expected, directory: null };
  const reportPath = path.join(logRoot, 'delivery-zip-' + randomUUID() + '.json');
  await fs.writeFile(reportPath, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  // Keep the trusted inventory in the main process, outside the renderer.
  return { location, sha256, bytes, fileCount, directory: null, directoryFiles,
    fileHashes: { ...hashes, [instructions]: sha(zip.INSTRUCTIONS) } };
}

import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { changed, desktopRevision, reviewRelease, sha, webRevision } from './release-review.mjs';
import config from './config.cjs';
import { isWithin } from './import-game.cjs';
import delivery from './deliver-export.cjs';
import zip from './deliver-zip.cjs';
import { publishZipOnly } from './release-zip.mjs';

const load = filename => import(pathToFileURL(filename).href);
export async function releaseContext({ gameName, kind, origin, authorRoot, toolsRoot, manifestCli, backend, backupRoot, logRoot }) {
  if (!config.validProjectName(gameName) || !['pack', 'directory', 'zip', 'web'].includes(kind)) throw new Error('请选择作品和交付方式。');
  const directory = path.dirname(manifestCli);
  const [tools, manifest, offline, reader, writer] = await Promise.all([
    load(path.join(toolsRoot, 'author-tools.mjs')), load(path.join(directory, 'manifest.mjs')),
    load(path.join(directory, 'offline-branches.mjs')), load(path.join(directory, 'pack-reader.mjs')), load(path.join(directory, 'pack-writer.mjs')),
  ]);
  const gamesRoot = path.join(authorRoot, 'games'), root = path.join(gamesRoot, gameName);
  const require = createRequire(path.join(backend, 'package.json'));
  const exporter = kind === 'pack' ? null : require(path.join(backend, 'dist/src/Modules/manage-game',
    kind === 'web' ? 'web-export.js' : 'desktop-export.js'));
  const client = tools.createClient({ origin, timeoutMs: 60000 });
  return { gameName, kind, tools, client, manifest, offline, reader, writer, backend, backupRoot, logRoot, exporter,
    require, zip, gamesRoot, root, exportRoot: path.join(authorRoot, 'Exported_Games') };
}

async function buildPlatform(context, platform, parent, sealed, keepDirectory, credits) {
  const { gameName, kind, require, root, exporter, logRoot, exportRoot, gamesRoot, manifest } = context;
  const verifySeal = async () => {
    await context.writer.assertMovesSettled(root);
    const seal = await manifest.verifyGame(root);
    if (seal.projectId !== sealed.projectId || seal.manifestHash !== sealed.manifestHash) throw changed();
    return { projectId: seal.projectId, manifestHash: seal.manifestHash };
  };
  if (kind === 'web') {
    const { outputDirectory, fileCount, fileHashes } = await exporter.exportWebGame({
      ...platform.locations, exportRoot: parent, verifySeal,
      assertPreview(files) { if (webRevision(files) !== platform.revision) throw changed(); },
    });
    return { location: outputDirectory, directory: outputDirectory, fileCount, fileHashes };
  }
  const windows = platform;
  const asar = require('@electron/asar');
  const { shellRoot } = windows.locations;
  if (kind === 'zip' && !keepDirectory) {
    return publishZipOnly(context, windows, parent, verifySeal, credits);
  }
  await manifest.assertPlainDirectory(path.dirname(exportRoot));
  await fs.mkdir(exportRoot).catch(error => { if (error.code !== 'EEXIST') throw error; });
  await manifest.assertPlainDirectory(exportRoot);
  const receipt = await exporter.exportDesktopGame({
    ...windows.locations, exportRoot, verifySeal,
    assertPreview(inputs) {
      if (desktopRevision(inputs) !== windows.revision) throw changed();
    },
    async pack(directory, archive) {
      // The native exporter creates a new exclusive output folder. Only its
      // generated resources/app may be removed after ASAR packing succeeds.
      const target = path.resolve(directory);
      const output = path.dirname(path.dirname(target));
      if (path.dirname(output) !== path.resolve(exportRoot) || target !== path.join(output, 'resources/app')
        || path.resolve(archive) !== target + '.asar') throw new Error('导出暂存路径无效。');
      await manifest.assertPlainDirectory(target);
      await asar.createPackageWithOptions(target, archive, { unpackDir: path.join('node_modules', 'steamworks.js', 'dist') });
      await manifest.assertPlainDirectory(target);
      await fs.rm(target, { recursive: true });
    },
  });
  const verified = await delivery.findLatestExport({ exportRoot, gameName, seal: await verifySeal(), shellRoot, asar });
  if (path.resolve(verified.source) !== path.resolve(receipt.outputDirectory) ||
      verified.receipt.archiveSha256 !== receipt.archiveSha256) throw changed();
  const options = { verified, parent, logRoot, gamesRoot, credits };
  if (kind === 'zip') {
    const sent = await zip.deliverZip({ ...options, archiver: require('archiver'), yauzl: require('yauzl') });
    const fileHashes = Object.fromEntries(Object.entries(sent.entryHashes).map(([name, hash]) => [name.slice(name.indexOf('/') + 1), hash])
      .filter(([name]) => name !== '开始游戏.txt'));
    return { location: sent.zip, directory: sent.directory, fileCount: sent.entryCount, sha256: sent.zipSha256, bytes: sent.bytes,
      fileHashes, directoryFiles: sent.directoryFiles };
  }
  const sent = await delivery.deliverExport(options);
  return { location: sent.destination, directory: sent.destination, fileCount: sent.fileCount, fileHashes: sent.fileHashes };
}

export async function publishRelease(context, input) {
  const { root, gameName, kind, gamesRoot, manifest, writer, backupRoot } = context;
  const { token, destination, includeCredits = false, keepDirectory = false } = input;
  if (typeof includeCredits !== 'boolean' || typeof keepDirectory !== 'boolean'
      || (keepDirectory && kind !== 'zip')) throw new Error('交付选项无效。');
  await manifest.assertPlainDirectory(destination);
  const parent = await writer.checkDeliveryDirectory(destination, gamesRoot);
  if (kind === 'directory' || keepDirectory) {
    // The final copy may not contain its own intermediate export. Resolve
    // this conflict before sealing, even on the very first publication.
    const workspace = path.dirname(context.exportRoot);
    await manifest.assertPlainDirectory(workspace);
    const intermediate = path.join(await fs.realpath(workspace), path.basename(context.exportRoot));
    if (isWithin(parent, intermediate)) throw new Error('请在 Exported_Games 及其上层目录以外选择交付位置。');
    const exists = await fs.lstat(intermediate).catch(error => { if (error.code !== 'ENOENT') throw error; });
    if (exists) await manifest.assertPlainDirectory(intermediate);
    await writer.probeDeliveryDirectory(exists ? intermediate : workspace, false);
  }
  const { source, report, platform, ledger, creditsRevision } = await reviewRelease(context);
  if (report.token !== token) throw changed();
  if (report.counts.error || (kind !== 'pack' && !platform)) throw new Error('请先处理发布检查中的错误。');
  if (includeCredits && !report.creditText) throw new Error('请先完成素材审核，再选择附带公开署名。');
  const credits = includeCredits ? {
    text: report.creditText,
    async verify() {
      if ((await ledger.list()).revision !== creditsRevision) throw changed();
    },
  } : null;
  const bundle = credits && report.creditEntry;
  if (bundle) delivery.checkCreditName(platform.rows.filter(row => row.scope === 'runtime').map(row => row.path));
  if (kind === 'pack') await writer.requireSharedEngine(root);
  await writer.assertMovesSettled(root);
  await writer.probeDeliveryDirectory(parent, kind === 'pack' || kind === 'zip');
  const sealed = source.sealAction ? (await manifest.sealGame(root, {
    [source.sealAction]: true, expectedRevision: source.revision, backupRoot,
  })).manifest : await manifest.verifyGame(root);
  if (!source.sealAction && sealed.manifestHash !== source.manifestHash) throw changed();
  const manifestHash = sealed.manifestHash;
  let output;
  if (kind === 'pack') {
    const name = config.projectNamePrefix(gameName, 80) + '-' + manifestHash.slice(0, 8) + '-' + randomUUID().slice(0, 8) + '.mnpkg';
    const result = await writer.writePack({ gameRoot: root, output: path.join(parent, name), gamesRoot, expectedHash: manifestHash });
    output = { location: result.filename, fileCount: result.fileCount, sha256: result.sha256, bytes: result.bytes };
  } else output = await buildPlatform(context, platform, parent, sealed, keepDirectory, bundle ? credits : null);
  const result = { ...output, kind, manifestHash };
  if (bundle) result.bundledCredits = delivery.CREDITS;
  else if (credits) {
    try {
      // This optional sibling contains only the exact text previewed by the
      // author. Never put the internal audit ledger in the delivery.
      await credits.verify();
      const file = output.location + '-署名.txt';
      await manifest.assertPlainDirectory(parent);
      await fs.writeFile(file, report.creditText, { flag: 'wx' });
      if (sha(await fs.readFile(file)) !== sha(report.creditText)) throw changed();
      result.creditsFile = file;
      result.creditsSha256 = sha(report.creditText);
    } catch (error) {
      result.creditsWarning = '成品已完成，署名文件未核验。请从素材署名工具另行导出。' + error.message;
    }
  }
  return result;
}

import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { generateIntegratedStory } from '../integrated-story-demo/generate.mjs';
import { assertPlainDirectory, verifyGame } from '../game-manifest/manifest.mjs';

// Create an isolated author library. Old authored scenes and player profiles are
// never inputs. The audio project is the sole byte-copy source.
const root = fileURLToPath(new URL('../../', import.meta.url));
const usage = `Usage: node integrations/native-author-fixtures/generate.mjs [options]
  --author DIRECTORY            New isolated author library (default: .local/round24-author)
  --receipt NEW_FILE            Precise source/file mapping; existing output is refused
  --audio-source DIRECTORY      Sealed audio project to copy byte for byte
  --help                        Print help without creating fixtures

Existing audio, branch, or receipt paths are never overwritten. Old authored
branch scenes and player profiles are not read.`;
const failUsage = message => { console.error(`${message}\n\n${usage}`); process.exit(2); };
if (process.argv.length === 3 && process.argv[2] === '--help') { console.log(usage); process.exit(0); }
const options = {
  author: '.local/round24-author',
  receipt: 'docs/evidence/local/round24/fixtures-before-native.json',
  'audio-source': '.local/round23-author/games/audio-recovery',
};
const supplied = new Set();
for (let i = 2; i < process.argv.length; i += 2) {
  const argument = process.argv[i];
  const key = argument.slice(2);
  if (!argument.startsWith('--') || !Object.hasOwn(options, key)) failUsage(`Unknown option: ${argument}`);
  if (!process.argv[i + 1] || process.argv[i + 1].startsWith('--')) failUsage(`Missing value for ${argument}`);
  if (supplied.has(key)) failUsage(`Repeated option: ${argument}`);
  supplied.add(key);
  options[key] = process.argv[i + 1];
}
const author = path.resolve(root, options.author);
const games = path.join(author, 'games');
const branch = path.join(games, 'branch-workshop');
const audio = path.join(games, 'audio-recovery');
const sourceAudio = path.resolve(root, options['audio-source']);
const receiptPath = path.resolve(root, options.receipt);
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const relative = filename => path.relative(root, filename).replaceAll('\\', '/');
async function requireMissing(filename) {
  try { await fs.lstat(filename); }
  catch (error) { if (error.code === 'ENOENT') return; throw error; }
  throw new Error(`OUTPUT_EXISTS: Refusing to replace existing path: ${filename}`);
}
async function prepareParent(directory) {
  let ancestor = directory;
  while (true) {
    try { await fs.lstat(ancestor); break; }
    catch (error) { if (error.code !== 'ENOENT') throw error; ancestor = path.dirname(ancestor); }
  }
  await assertPlainDirectory(ancestor);
  await fs.mkdir(directory, { recursive: true });
  await assertPlainDirectory(directory);
}
async function filesAt(directory) {
  await assertPlainDirectory(directory);
  const files = [];
  async function walk(current) {
    const names = (await fs.readdir(current)).sort();
    for (const name of names) {
      const filename = path.join(current, name);
      const stat = await fs.lstat(filename);
      assert.equal(stat.isSymbolicLink(), false, `Linked entry is forbidden: ${filename}`);
      if (stat.isDirectory()) await walk(filename);
      else {
        assert.ok(stat.isFile(), `Only ordinary files may be copied: ${filename}`);
        const bytes = await fs.readFile(filename);
        files.push({ file: path.relative(directory, filename).replaceAll('\\', '/'), bytes: bytes.length, sha256: hash(bytes) });
      }
    }
  }
  await walk(directory);
  return files;
}

// All collision checks precede any output creation.
await Promise.all([branch, audio, receiptPath].map(requireMissing));
const audioBefore = await filesAt(sourceAudio);
const audioManifest = await verifyGame(sourceAudio);
await prepareParent(games);
await prepareParent(path.dirname(receiptPath));
await fs.cp(sourceAudio, audio, { recursive: true, force: false, errorOnExist: true });
assert.deepEqual(await filesAt(audio), audioBefore, 'Audio source and destination must match byte for byte.');
assert.deepEqual(await verifyGame(audio), audioManifest);

const generatedReceipt = await generateIntegratedStory(branch);
const generatedFiles = await filesAt(branch);
assert.notEqual(generatedReceipt.projectId, audioManifest.projectId);
assert.notEqual(generatedReceipt.projectId, '122685fc-f21d-408d-b68d-68c307e38ca6', 'The Round23 branch identity must not be reused.');
const configFile = path.join(branch, 'game/config.txt');
const generatedConfig = await fs.readFile(configFile, 'utf8');
assert.ok(generatedConfig.includes('Game_name:末班车后的来信;'));
await fs.writeFile(configFile, generatedConfig.replace('Game_name:末班车后的来信;', 'Game_name:分支创作工坊;'));
// Keep the exact historical blank-scene bytes. "Round23" is the original comment,
// not a copied or previously authored scene. This is intentionally only a comment.
const blankScene = Buffer.from('\uFEFF; Round23 branch authoring starts with an empty editable scene.\r\n', 'utf8');
assert.equal(blankScene.length, 68);
assert.equal(hash(blankScene), '8f29690139ee9a8a04a15696ab93ba6eda28a41accbdde92083c26be5f09428f');
await fs.writeFile(path.join(branch, 'game/scene/start.txt'), blankScene);
const branchFiles = await filesAt(branch);
const changed = branchFiles.filter(file => generatedFiles.find(before => before.file === file.file)?.sha256 !== file.sha256);
assert.deepEqual(changed.map(file => file.file), ['game/config.txt', 'game/scene/start.txt']);
let branchVerification;
try { await verifyGame(branch); throw new Error('The blank author fixture must require explicit resealing.'); }
catch (error) {
  assert.equal(error.code, 'UNSEALED_CHANGES');
  branchVerification = { accepted: false, code: error.code, message: error.message };
}
const branchManifestBytes = await fs.readFile(path.join(branch, 'game/makenovel-manifest.json'));
const branchManifest = JSON.parse(branchManifestBytes);
assert.equal(branchManifest.projectId, generatedReceipt.projectId);
assert.equal(branchManifest.manifestHash, generatedReceipt.manifestHash);
assert.deepEqual(await filesAt(sourceAudio), audioBefore, 'Source audio bytes must remain unchanged.');
const sourceGenerators = [];
for (const filename of [fileURLToPath(import.meta.url), path.join(root, 'integrations/integrated-story-demo/generate.mjs'),
  path.join(root, 'integrations/stage-demo/generate.mjs'), path.join(root, 'integrations/game-manifest/manifest.mjs')]) {
  sourceGenerators.push({ file: relative(filename), sha256: hash(await fs.readFile(filename)) });
}
const receipt = {
  schemaVersion: 1, generatedAt: new Date().toISOString(), generator: relative(fileURLToPath(import.meta.url)),
  author, audio, branch, outputPolicy: 'Refuses existing audio, branch, or receipt paths; never deletes or replaces old work.',
  audioProjectId: audioManifest.projectId, audioManifestHash: audioManifest.manifestHash,
  audioSource: relative(sourceAudio), audioVerification: 'production verifyGame passed before and after exact copy',
  audioSourceUnchanged: true,
  audioFiles: audioBefore.map(file => ({ ...file, source: relative(path.join(sourceAudio, file.file)),
    target: relative(path.join(audio, file.file)), copiedByteForByte: true })),
  branchProjectId: branchManifest.projectId, branchGameKey: branchManifest.gameKey,
  branchSourceReceipt: generatedReceipt,
  branchState: 'identity initialized; current editable content is UNSEALED_CHANGES and must be explicitly resealed after native authoring',
  branchVerification,
  branchHistoricalManifestHash: branchManifest.manifestHash,
  branchHistoricalManifestNote: 'This manifest and integrated-story-receipt.json describe the fresh generated source before the deliberate blank-scene edit; they do not seal the current blank scene.',
  branchInitialScene: { file: relative(path.join(branch, 'game/scene/start.txt')), bytes: blankScene.length,
    sha256: hash(blankScene), bom: true, lineEndings: 'CRLF', executableStatements: 0,
    source: 'Exact literal from the prior Round23 fixture recipe, freshly written; no old authored scene was copied.' },
  branchInitialSceneSha256: hash(blankScene),
  branchFiles: branchFiles.map(file => {
    const before = generatedFiles.find(previous => previous.file === file.file);
    return { ...file, target: relative(path.join(branch, file.file)), generatedSourceSha256: before.sha256,
      generatedSourceBytes: before.bytes, changedAfterGeneration: before.sha256 !== file.sha256,
      origin: file.file === 'game/scene/start.txt' ? 'original 68-byte blank-scene literal'
        : file.file === 'game/config.txt' ? 'fresh integrated-story generation; display title changed'
          : 'fresh integrated-story generation; exact generated bytes retained' };
  }),
  branchChangedGeneratedFiles: changed.map(file => file.file),
  assetsAndCreditsPreserved: ['ASSET-CREDITS.txt', 'WEBGAL-LICENSE.txt', 'game/background/day.svg', 'game/background/night.svg',
    'game/figure/lin-neutral.svg', 'game/figure/yu-neutral.svg'].every(file => {
    const before = generatedFiles.find(record => record.file === file);
    return before && branchFiles.some(after => after.file === file && after.sha256 === before.sha256);
  }),
  sourceGenerators,
  boundaries: ['No native GUI actions', 'No player profile access', 'No old authored branch scene used',
    'Audio copy retains exact identity/version for historical backup import',
    'Blank branch requires native authoring and explicit resealing; this receipt is not gameplay acceptance'],
};
assert.equal(receipt.assetsAndCreditsPreserved, true);
await fs.writeFile(receiptPath, JSON.stringify(receipt, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify({ receipt: relative(receiptPath), author: relative(author), branchProjectId: receipt.branchProjectId,
  branchInitialBytes: blankScene.length, branchInitialSceneSha256: hash(blankScene), branchVerification,
  branchFiles: branchFiles.length, audioFiles: audioBefore.length, audioProjectId: audioManifest.projectId,
  audioManifestHash: audioManifest.manifestHash, assetsAndCreditsPreserved: receipt.assetsAndCreditsPreserved }, null, 2));

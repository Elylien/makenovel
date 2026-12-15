'use strict';
const { app } = require('electron');
const fs = require('original-fs').promises;
const assert = require('node:assert/strict');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { importGame } = require('../../desktop/import-game.cjs');
const { createRecoveryStore } = require('../../desktop/project-recovery.cjs');

const temp = process.argv[2];
app.setPath('userData', path.join(temp, 'profile'));
app.disableHardwareAcceleration();
const hash = value => createHash('sha256').update(value).digest('hex');

async function run() {
  const authorRoot = path.join(temp, 'author');
  const library = path.join(authorRoot, 'games');
  const incoming = path.join(temp, 'incoming', 'story');
  const vaultRoot = path.join(temp, 'vault');
  const scene = 'game/scene/start.txt';
  const text = '晓:开门; @makenovel-node gate\n';
  const attachment = '附件/tools.asar';
  await fs.mkdir(path.join(incoming, 'game', 'scene'), { recursive: true });
  await fs.mkdir(path.join(incoming, '附件'));
  await fs.writeFile(path.join(incoming, scene), text);
  await fs.writeFile(path.join(incoming, 'game/config.txt'), 'Game_name:旧作;\r\n');
  const original = await fs.readFile(path.join(process.resourcesPath, 'default_app.asar'));
  await fs.writeFile(path.join(incoming, attachment), original);
  // Verify Electron's virtual ASAR handling is active for this fixture.
  assert.ok((await require('node:fs/promises').lstat(path.join(incoming, attachment))).isDirectory());
  const hashes = [];
  async function checkArchive(project) {
    const file = path.join(project, attachment);
    assert.ok((await fs.lstat(file)).isFile(), file);
    const digest = hash(await fs.readFile(file));
    assert.equal(digest, hash(original), file);
    hashes.push(digest);
  }

  const imported = await importGame(incoming, library);
  await checkArchive(imported.destination);
  const store = createRecoveryStore({ authorRoot, vaultRoot });
  const point = await store.create(imported.name);
  await checkArchive(path.join(vaultRoot, point.id, 'project'));
  const sourceAttachment = path.join(imported.destination, attachment);
  await fs.appendFile(sourceAttachment, 'changed archive bytes');
  assert.deepEqual((await store.preview(point.id)).changed, [attachment]);
  const restored = await store.restore(point.id, 'restored');
  await checkArchive(path.join(library, restored.name));

  const { loadNative } = await import('../author-tools/load-native.mjs');
  const native = await loadNative();
  const { sceneRows } = await import('../../desktop/voice-script.mjs');
  const { exportVoiceJob, reviewVoiceJob } = await import('../../desktop/voice-delivery.mjs');
  const { createVoicedEdition } = await import('../../desktop/voiced-edition.mjs');
  const realLibrary = await fs.realpath(library);
  const workspaceId = hash(process.platform === 'win32' ? realLibrary.toLowerCase() : realLibrary);
  const rows = sceneRows(native, { text }, scene);
  const sheet = { schemaVersion: 1, gameName: restored.name, workspaceId, rows };
  const { directory: jobDir } = await exportVoiceJob(temp, sheet, '录音台本');
  await fs.writeFile(path.join(jobDir, 'recordings', rows[0].id + '.wav'), 'RIFF1234WAVEtest');
  const review = await reviewVoiceJob(jobDir, sheet);
  const edition = await createVoicedEdition({ authorRoot, gameName: restored.name, jobDir, sheet, review, native });
  await checkArchive(path.join(library, edition.name));
  await fs.writeFile(path.join(temp, 'result.json'), JSON.stringify({ runtime: process.versions.electron, originalHash: hash(original), hashes }));
}

app.whenReady().then(run).then(() => app.exit(0), error => {
  console.error(error);
  app.exit(1);
});

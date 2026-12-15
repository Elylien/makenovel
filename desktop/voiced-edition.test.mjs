import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { loadNative } from '../integrations/author-tools/load-native.mjs';
import { sceneRows, sceneVoiceData } from './voice-script.mjs';
import { canBindRecording, exportVoiceJob, reviewVoiceJob } from './voice-delivery.mjs';
import { createVoicedEdition } from './voiced-edition.mjs';
import { copyProjectTree } from './import-game.cjs';

const native = process.env.MAKENOVEL_VOICE_TEST_NATIVE
  ? await import(pathToFileURL(process.env.MAKENOVEL_VOICE_TEST_NATIVE).href) : await loadNative();
const gate = 'game/scene/start.txt';
const last = 'game/scene/晚潮/end.txt';
const originalScene = '\uFEFF; 保留注释\r\n晓:开门 -vocal=old.wav; @makenovel-node gate\r\n晓:到了。; @makenovel-node room\r\nplayEffect:old.wav; @makenovel-node fx\r\n';
const ending = '晓:晚安。; @makenovel-node night\n';
const config = '\uFEFF; 作者注释\r\nGame_name:渡口; 展示名\r\nGame_key:old-id; 作者备注\r\nCustom:extra;\r\n';
const wav = Buffer.from('RIFF1234WAVEtest');
const sourceGame = 'ferry';

async function fixture(t) {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'voiced-edition-'));
  t.after(() => fs.rm(temp, { recursive: true, force: true }));
  const authorRoot = path.join(temp, 'author');
  const library = path.join(authorRoot, 'games'), source = path.join(library, sourceGame);
  for (const dir of ['game/scene/晚潮', 'game/vocal', 'game/figure', 'templates/custom']) {
    await fs.mkdir(path.join(source, dir), { recursive: true });
  }
  for (const [relative, value] of [[gate, originalScene], [last, ending],
    ['game/config.txt', config], ['game/makenovel-manifest.json', 'previous seal'],
    ['game/vocal/old.wav', 'old audio'], ['templates/custom/license.txt', 'credit']]) {
    await fs.writeFile(path.join(source, relative), value);
  }
  const real = await fs.realpath(library);
  const workspaceId = createHash('sha256').update(process.platform === 'win32' ? real.toLowerCase() : real).digest('hex');
  const scene = sceneVoiceData(native, { text: originalScene }, gate);
  const rows = [...scene.rows, ...sceneRows(native, { text: ending }, last)];
  const sheet = { schemaVersion: 1, workspaceId, gameName: sourceGame, rows, otherVocalTargets: [...scene.otherVocalTargets] };
  const { directory: jobDir } = await exportVoiceJob(temp, sheet, '录音台本');
  for (const row of rows) await fs.writeFile(path.join(jobDir, 'recordings', row.id + '.wav'), wav);
  const review = await reviewVoiceJob(jobDir, sheet);
  assert.equal(review.readyCount, 2);
  assert.equal(review.rows[0].status, 'conflict');
  return { source, library, rows, authorRoot, jobDir, sheet, review, gameName: sourceGame, native };
}

test('publishes a separate voiced project, binds only selected lines and preserves original assets and identity', async t => {
  const f = await fixture(t);
  const selectedIds = [f.rows[0].id, f.rows[2].id];
  const edition = await createVoicedEdition({ ...f, selectedIds });
  assert.deepEqual(edition, { name: 'ferry-配音版', count: 2, sceneCount: 2 });
  const copy = path.join(f.library, edition.name);
  const read = (root, relative) => fs.readFile(path.join(root, relative), 'utf8');
  const revisedConfig = await read(copy, 'game/config.txt');
  assert.match(revisedConfig, /Game_name:渡口（配音版）; 展示名\r\nGame_key:makenovel-[\da-f-]{36}; 作者备注/);
  assert.ok(revisedConfig.startsWith('\uFEFF; 作者注释\r\n'));
  assert.ok(revisedConfig.endsWith('Custom:extra;\r\n'));
  assert.equal(await read(f.source, 'game/config.txt'), config);
  assert.equal(await read(f.source, gate), originalScene);
  assert.equal(await read(f.source, last), ending);
  assert.equal(await read(f.source, 'game/makenovel-manifest.json'), 'previous seal');
  await assert.rejects(fs.access(path.join(copy, 'game/makenovel-manifest.json')), { code: 'ENOENT' });
  assert.equal(await read(copy, 'game/vocal/old.wav'), 'old audio');
  assert.equal(await read(copy, 'templates/custom/license.txt'), 'credit');
  assert.deepEqual(await fs.readdir(path.join(copy, 'game/figure')), []);
  const first = await read(copy, gate);
  assert.ok(first.includes('晓:到了。; @makenovel-node room\r\nplayEffect:old.wav; @makenovel-node fx\r\n'));
  const bound = [...sceneRows(native, { text: first }, gate), ...sceneRows(native, { text: await read(copy, last) }, last)];
  assert.equal(bound[1].voice, '');
  for (const index of [0, 2]) {
    assert.match(bound[index].voice, /^voice-edition-[\w-]+\/v-[a-f0-9]+\.wav$/);
    assert.deepEqual(await fs.readFile(path.join(copy, 'game/vocal', bound[index].voice)), wav);
  }
});

test('shared voice paths can receive independent takes while sound effects keep their original file', async t => {
  const f = await fixture(t);
  const source = originalScene.replace('晓:到了。;', '晓:到了。 -vocal=old.wav;');
  await fs.writeFile(path.join(f.source, gate), source);
  const rows = [...sceneRows(native, { text: source }, gate), f.rows[2]];
  const sheet = { ...f.sheet, rows };
  const { directory: jobDir } = await exportVoiceJob(path.dirname(f.jobDir), sheet, '台本');
  for (const row of rows.slice(0, 2)) await fs.writeFile(path.join(jobDir, 'recordings', row.id + '.wav'), Buffer.concat([wav, Buffer.from(row.id)]));
  const review = await reviewVoiceJob(jobDir, sheet);
  assert.equal(review.readyCount, 0);
  assert.deepEqual(review.rows.map(row => row.status), ['conflict', 'conflict', 'missing']);
  const edition = await createVoicedEdition({ ...f, sheet, jobDir, review });
  const copy = path.join(f.library, edition.name);
  const revised = await fs.readFile(path.join(copy, gate), 'utf8');
  assert.ok(revised.includes('playEffect:old.wav;'));
  for (const row of sceneRows(native, { text: revised }, gate)) {
    assert.notEqual(row.voice, 'old.wav');
    assert.deepEqual(await fs.readFile(path.join(copy, 'game/vocal', row.voice)), Buffer.concat([wav, Buffer.from(row.id)]));
  }
  assert.equal(await fs.readFile(path.join(copy, 'game/vocal/old.wav'), 'utf8'), 'old audio');
});

test('repeated and concurrent creates keep unique project names and independent player keys', async t => {
  const f = await fixture(t);
  const editions = await Promise.all([createVoicedEdition(f), createVoicedEdition(f)]);
  assert.deepEqual(editions.map(e => e.name).sort(), ['ferry-配音版', 'ferry-配音版-2']);
  const keys = new Set();
  for (const e of editions) {
    assert.equal(e.count, 3);
    const text = await fs.readFile(path.join(f.library, e.name, 'game/config.txt'), 'utf8');
    keys.add(native.inspectAuthorConfig(text).fields.Game_key);
  }
  assert.equal(keys.size, 2);
});

test('ambiguous takes are excluded from the default edition and their existing voice files remain reserved', async t => {
  const f = await fixture(t);
  const edited = '晓:开门 -old.wav -vocal=other.wav; @makenovel-node gate\n晓:到了。 -vocal=other.wav; @makenovel-node room';
  await fs.writeFile(path.join(f.source, gate), edited);
  const { rows, otherVocalTargets } = sceneVoiceData(native, { text: edited }, gate);
  const sheet = { ...f.sheet, rows: [...rows, f.rows[2]], otherVocalTargets: [...otherVocalTargets] };
  const { directory: jobDir } = await exportVoiceJob(path.dirname(f.jobDir), sheet, '台本');
  for (const row of sheet.rows) await fs.writeFile(path.join(jobDir, 'recordings', row.id + '.wav'), wav);
  const review = await reviewVoiceJob(jobDir, sheet);
  assert.deepEqual(review.rows.map(row => row.status), ['ambiguous', 'conflict', 'ready']);
  assert.deepEqual(review.rows.filter(canBindRecording).map(row => row.nodeId), ['room', 'night']);
  assert.match(review.rows[0].reason, /多个配音参数/);
  const edition = await createVoicedEdition({ ...f, sheet, jobDir, review });
  assert.equal(edition.count, 2);
  const result = await fs.readFile(path.join(f.library, edition.name, gate), 'utf8');
  assert.equal(result.split('\n')[0], edited.split('\n')[0]);
});

test('a legacy project without Game_key gets a new player identity only in the voiced copy', async t => {
  const f = await fixture(t);
  const legacy = '\uFEFF; 初版\r\nGame_name:旧作; 显示名\r\nCustom:保留;';
  const file = path.join('game', 'config.txt');
  await fs.writeFile(path.join(f.source, file), legacy);
  const edition = await createVoicedEdition({ ...f, selectedIds: [f.rows[0].id] });
  const copy = await fs.readFile(path.join(f.library, edition.name, file), 'utf8');
  assert.match(copy, /^\uFEFF; 初版\r\nGame_name:旧作（配音版）; 显示名\r\nCustom:保留;\r\nGame_key:makenovel-[\da-f-]{36};\r\n$/);
  assert.equal(await fs.readFile(path.join(f.source, file), 'utf8'), legacy);
});

test('stale source, changed audio, unknown or duplicate selections never publish a partial edition', async t => {
  const f = await fixture(t);
  for (const selectedIds of [[], [f.rows[0].id, f.rows[0].id], ['other']]) {
    await assert.rejects(createVoicedEdition({ ...f, selectedIds }), /录音/);
  }
  await fs.writeFile(path.join(f.source, gate), originalScene.replace('开门', '关门'));
  await assert.rejects(createVoicedEdition(f), /重新核对/);
  await fs.writeFile(path.join(f.source, gate), originalScene);
  await fs.appendFile(path.join(f.jobDir, 'recordings', f.rows[0].id + '.wav'), 'new take');
  await assert.rejects(createVoicedEdition(f), /重新核对/);
  assert.deepEqual(await fs.readdir(f.authorRoot), ['games']);
  assert.deepEqual(await fs.readdir(f.library), ['ferry']);
});

test('invalid config, redirected project, and a different workspace never modify the library', async t => {
  const f = await fixture(t);
  await fs.appendFile(path.join(f.source, 'game/config.txt'), 'Game_key:duplicate;\n');
  await assert.rejects(createVoicedEdition(f), /Game_key/);
  await assert.rejects(createVoicedEdition({ ...f, sheet: { ...f.sheet, workspaceId: 'other' } }), /作品库/);
  await fs.symlink(f.jobDir, path.join(f.source, 'redirect'), process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(createVoicedEdition(f), /链接/);
  assert.deepEqual(await fs.readdir(f.authorRoot), ['games']);
  assert.deepEqual(await fs.readdir(f.library), ['ferry']);
});

test('the source recheck catches changes after initial copy including unknown assets and empty directories', async t => {
  const f = await fixture(t);
  const stage = await fs.mkdtemp(path.join(f.authorRoot, 'test-stage-'));
  const { verifySource } = await copyProjectTree(f.source, stage);
  await fs.writeFile(path.join(f.source, 'templates/custom/license.txt'), 'updated');
  await assert.rejects(verifySource(), /已改变/);
  await fs.writeFile(path.join(f.source, 'templates/custom/license.txt'), 'credit');
  await fs.mkdir(path.join(f.source, 'new-empty'));
  await assert.rejects(verifySource(), /文件列表已改变/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { canBindRecording, exportVoiceJob, reviewVoiceJob, exportReviewedVoices, readReviewedRecording } from './voice-delivery.mjs';

function line(id, properties = {}) {
  return { id, nodeId: id, scene: 'game/scene/序章.txt', line: 3, speaker: '阿林', text: '天快亮了。',
    voice: '', fingerprint: createHash('sha256').update(id).digest('hex'), stable: true, ...properties };
}
const sheet = rows => ({ schemaVersion: 1, gameName: 'tide', workspaceId: 'test-workspace', rows });
function wav(payload = 'one') {
  const pcm = Buffer.from(payload);
  const bytes = Buffer.alloc(44 + pcm.length);
  bytes.write('RIFF'); bytes.writeUInt32LE(bytes.length - 8, 4); bytes.write('WAVEfmt ', 8);
  bytes.writeUInt32LE(16, 16); bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(16000, 24); bytes.writeUInt32LE(16000, 28); bytes.writeUInt16LE(1, 32);
  bytes.writeUInt16LE(8, 34); bytes.write('data', 36); bytes.writeUInt32LE(pcm.length, 40); pcm.copy(bytes, 44);
  return bytes;
}

async function setup(t, rows) {
  const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'makenovel-voice-job-'));
  t.after(() => fs.rm(parent, { recursive: true, force: true }));
  const current = sheet(rows);
  const csv = '\uFEFF编号,台词\r\n';
  const { directory: job, count } = await exportVoiceJob(parent, current, csv);
  assert.equal(count, rows.length);
  const recordings = path.join(job, 'recordings');
  return { parent, job, csv, current, recordings,
    record: (filename, bytes = wav()) => fs.writeFile(path.join(recordings, filename), bytes) };
}
test('exports the reviewed recordings and a node map with existing and suggested targets', async t => {
  const { parent, job, current, csv, record } = await setup(t, [line('cue1', {voice:'海岸/开场.WAV'}), line('cue2'), line('cue3')]);
  assert.equal(await fs.readFile(path.join(job, 'script.csv'), 'utf8'), csv);
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(job, 'voice-job.json'), 'utf8')), current);
  await record('cue1.wav'); await record('CUE2.WAV');
  current.rows[0].line = 17;
  const reviewed = await reviewVoiceJob(job, current);
  assert.equal(reviewed.readyCount, 2);
  assert.equal(reviewed.rows.find(r => r.id === 'cue3').status, 'missing');
  const delivered = await exportReviewedVoices(parent, job, current, reviewed);
  assert.equal(delivered.count, 2);
  assert.deepEqual(await fs.readFile(path.join(delivered.directory, 'game/vocal/海岸/开场.WAV')), wav());
  assert.deepEqual(await fs.readFile(path.join(delivered.directory, 'game/vocal/cue2.wav')), wav());
  const manifest = JSON.parse(await fs.readFile(path.join(delivered.directory, 'voice-delivery.json'), 'utf8'));
  assert.deepEqual(manifest.entries.map(r => [r.nodeId, r.needsVoiceBinding, r.line]), [['cue1',false,17],['cue2',true,3]]);
  assert.equal(manifest.entries[0].sha256, reviewed.rows.find(r=>r.id === 'cue1').sha256);
});
test('foreign works and libraries cannot use a job', async t => {
  const { job, current } = await setup(t, []);
  for (const change of [{ gameName:'other' }, { workspaceId:'other' }]) {
    await assert.rejects(reviewVoiceJob(job, { ...current, ...change }), /其他资料库或作品/);
  }
});
test('Opus and AAC takes pass review, audition and original-path delivery with the same extension', async t => {
  const samples = [
    ['opus', 'audio/ogg', Buffer.concat([Buffer.from('OggS'), Buffer.alloc(24), Buffer.from('OpusHead')])],
    ['aac', 'audio/aac', Buffer.from([0xff, 0xf1, 0x50, 0x80, 0x01, 0x7f, 0xfc, 0x22])],
  ];
  const { parent, job, current, record } = await setup(t, samples.map(([ext]) => line(ext, { voice: '对白/开场.' + ext })));
  for (const [ext, , bytes] of samples) await record(ext + '.' + ext, bytes);
  const reviewed = await reviewVoiceJob(job, current);
  assert.equal(reviewed.readyCount, samples.length);
  const output = await exportReviewedVoices(parent, job, current, reviewed);
  for (const [ext, type, bytes] of samples) {
    assert.deepEqual(await readReviewedRecording(job, reviewed, ext), { type, bytes });
    assert.deepEqual(await fs.readFile(path.join(output.directory, 'game/vocal/对白/开场.' + ext)), bytes);
    await record(ext + '.' + ext, wav());
  }
  assert.ok((await reviewVoiceJob(job, current)).rows.every(row => row.status === 'invalid'));
});
test('only WebM takes with a declared audio track can be auditioned, bound and delivered', async t => {
  const fixture = JSON.parse(await fs.readFile(new URL('../vendor/WebGAL_Terre/packages/terre2/test/fixtures/webm-tracks.json', import.meta.url)));
  const video = Buffer.from(fixture.videoOnly, 'base64');
  const audio = Buffer.from(fixture.audioOnly, 'base64');
  const mixed = Buffer.from(fixture.audioVideo, 'base64');
  const finite = Buffer.from(audio);
  const sizeAt = finite.indexOf(Buffer.from('18538067', 'hex')) + 4;
  assert.equal(finite.readBigUInt64BE(sizeAt), 0x01ffffffffffffffn);
  finite.writeBigUInt64BE((1n << 56n) + BigInt(finite.length - sizeAt - 8), sizeAt);
  const samples = {audio, mixed, finite, video, disguised: Buffer.concat([video, audio]), truncated: audio.subarray(0, audio.indexOf('A_OPUS') + 2)};
  const { parent, job, current, record } = await setup(t,
    Object.keys(samples).map(id => line(id, { voice: '对白/' + id + '.webm' })));
  for (const [id, bytes] of Object.entries(samples)) await record(id + '.webm', bytes);
  const review = await reviewVoiceJob(job, current);
  const output = await exportReviewedVoices(parent, job, current, review);
  assert.equal(output.count, 3);
  for (const id of ['audio', 'mixed', 'finite']) {
    assert.deepEqual(await readReviewedRecording(job, review, id), {type: 'audio/webm', bytes: samples[id]});
    assert.deepEqual(await fs.readFile(path.join(output.directory, 'game/vocal/对白', id + '.webm')), samples[id]);
  }
  for (const id of ['video', 'disguised', 'truncated']) {
    const row = review.rows.find(item => item.id === id);
    assert.equal(row.status, 'invalid');
    assert.equal(canBindRecording(row), false);
    assert.match(row.reason, /音轨/);
    await assert.rejects(readReviewedRecording(job, review, id), /已核对/);
    await assert.rejects(fs.access(path.join(output.directory, 'game/vocal/对白', id + '.webm')), {code: 'ENOENT'});
  }
});
test('M4A delivery accepts AAC audio and excludes a video-only MP4 with the same extension', async t => {
  const fixture = JSON.parse(await fs.readFile(new URL('../vendor/WebGAL_Terre/packages/terre2/test/fixtures/mp4-tracks.json', import.meta.url)));
  const audio = Buffer.from(fixture.audioOnly, 'base64');
  const video = Buffer.from(fixture.videoOnly, 'base64');
  const samples = { audio, video, truncated: audio.subarray(0, audio.indexOf('soun') + 2),
    embedded: Buffer.concat([video, audio]) };
  const { parent, job, current, record } = await setup(t, Object.keys(samples).map(id => line(id)));
  for (const [id, bytes] of Object.entries(samples)) await record(id + '.m4a', bytes);

  const review = await reviewVoiceJob(job, current);
  assert.equal(review.readyCount, 1);
  assert.equal(canBindRecording(review.rows.find(row => row.id === 'audio')), true);
  assert.deepEqual(await readReviewedRecording(job, review, 'audio'), { type: 'audio/mp4', bytes: audio });
  const output = await exportReviewedVoices(parent, job, current, review);
  assert.equal(output.count, 1);
  assert.deepEqual(await fs.readdir(path.join(output.directory, 'game/vocal')), ['audio.m4a']);
  assert.deepEqual(await fs.readFile(path.join(output.directory, 'game/vocal/audio.m4a')), audio);
  for (const id of ['video', 'truncated', 'embedded']) {
    const row = review.rows.find(item => item.id === id);
    assert.equal(row.status, 'invalid');
    assert.equal(canBindRecording(row), false);
    assert.match(row.reason, /M4A.*音轨/);
    await assert.rejects(readReviewedRecording(job, review, id), /已核对/);
  }
});
test('audition uses the reviewed bytes and detects replaced or unapproved recordings', async t => {
  const { job, current, record } = await setup(t, [line('cue'), line('missing')]);
  await record('cue.wav');
  const review = await reviewVoiceJob(job, current);
  const audio = await readReviewedRecording(job, review, 'cue');
  assert.equal(audio.type, 'audio/wav');
  assert.deepEqual(audio.bytes, wav());
  await assert.rejects(readReviewedRecording(job, review, 'missing'), /已核对/);
  await record('cue.wav', wav('two'));
  await assert.rejects(readReviewedRecording(job, review, 'cue'), /重新核对/);
});
test('classifies missing, changed, removed, unknown, dynamic, duplicate and new lines', async t => {
  const { job, current, record } = await setup(t, [
    line('a'),line('b'),line('c'),line('d',{voiceDynamic:true}),line('e',{stable:false}),line('f'),line('g'),line('h',{voice:'h.mp3'}),
  ]);
  current.rows = current.rows.filter(r => r.id !== 'b');
  current.rows.find(r => r.id === 'a').text += '。';
  current.rows.push(line('new'));
  await record('a.wav'); await record('f.wav'); await record('f.mp3'); await record('mistake.wav');
  await record('g.wav', Buffer.from('not audio')); await record('h.wav');
  const { rows, readyCount } = await reviewVoiceJob(job, current);
  assert.equal(readyCount, 0);
  assert.deepEqual(Object.fromEntries(rows.map(r => [r.id, r.status])), {
    a:'changed', b:'removed', c:'missing', d:'dynamic', e:'unstable', f:'duplicate',
    g:'invalid', h:'invalid', mistake:'unknown', new:'new',
  });
});
test('shared destinations, target directory collisions and unsafe paths never qualify', async t => {
  const { job, current, record } = await setup(t, [
    line('a',{voice:'shared.wav'}),line('b',{voice:'SHARED.wav'}),
    line('c',{voice:'../escape.wav'}),line('d',{voice:'AUX.wav'}),
    line('e',{voice:'folder.wav/one.wav'}),line('f',{voice:'folder.wav'}),
  ]);
  for (const id of ['a','c','d','e','f']) await record(id + '.wav');
  const result = await reviewVoiceJob(job, current);
  assert.equal(result.readyCount, 0);
  assert.deepEqual(result.rows.map(r=>r.status), ['conflict','missing','invalid','invalid','conflict','conflict']);
});
test('rejects stale preview after bytes change and never delivers user-injected paths', async t => {
  const { parent, job, current, record } = await setup(t, [line('voice')]);
  await record('voice.wav');
  const first = await reviewVoiceJob(job, current);
  await record('voice.wav', wav('two'));
  await assert.rejects(exportReviewedVoices(parent, job, current, first), /刷新预览/);
  assert.deepEqual(await fs.readdir(parent), [path.basename(job)]);
  const second = await reviewVoiceJob(job, current);
  second.rows[0].target = '../../outside.wav';
  const delivered = await exportReviewedVoices(parent, job, current, second);
  assert.deepEqual(await fs.readFile(path.join(delivered.directory, 'game/vocal/voice.wav')), wav('two'));
  await assert.rejects(fs.access(path.join(parent, 'outside.wav')), {code:'ENOENT'});
  await assert.rejects(exportReviewedVoices(path.join(job, 'recordings'), job, current, second), /以外/);
});

test('an effect added after review blocks delivery to its file even for an older issued worksheet', async t => {
  const { parent, job, current, record } = await setup(t, [line('cue', { voice: '提示.WAV' })]);
  await record('cue.wav');
  const before = await reviewVoiceJob(job, current);
  assert.equal(before.readyCount, 1);
  current.otherVocalTargets = ['提示.wav'];
  await assert.rejects(exportReviewedVoices(parent, job, current, before), /刷新预览/);
  const after = await reviewVoiceJob(job, current);
  assert.equal(after.readyCount, 0);
  assert.equal(after.rows[0].status, 'conflict');
  assert.match(after.rows[0].reason, /音效/);
  await assert.rejects(exportReviewedVoices(parent, job, current, after), /没有可交付/);
  assert.deepEqual(await fs.readdir(parent), [path.basename(job)]);
});
test('rejects linked recordings and redirected recording directories', async t => {
  const { parent, job, current, recordings } = await setup(t, [line('voice')]);
  const elsewhere = path.join(parent, 'elsewhere');
  await fs.mkdir(elsewhere);
  const elsewhereFile = path.join(elsewhere, 'source.wav');
  await fs.writeFile(elsewhereFile, wav());
  await fs.link(elsewhereFile, path.join(recordings, 'voice.wav'));
  assert.equal((await reviewVoiceJob(job, current)).rows[0].status, 'invalid');
  await fs.rename(recordings, path.join(job, 'moved'));
  await fs.symlink(elsewhere, recordings, process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(reviewVoiceJob(job, current), /链接/);
});
test('two issues of the same worksheet use different directories', async t => {
  const { parent, job, current, csv } = await setup(t, [line('one')]);
  const next = await exportVoiceJob(parent, current, csv);
  assert.notEqual(next.directory, job);
});

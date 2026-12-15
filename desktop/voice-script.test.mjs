import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { collectVoiceScript, readVoiceScript, scriptCsv } from './voice-script.mjs';
import { exportVoiceJob, reviewVoiceJob, exportReviewedVoices } from './voice-delivery.mjs';
import { loadNative } from '../integrations/author-tools/load-native.mjs';

const native = process.env.MAKENOVEL_VOICE_TEST_NATIVE
  ? await import(pathToFileURL(process.env.MAKENOVEL_VOICE_TEST_NATIVE).href) : await loadNative();
const gameName = '配音样片';
const workspaceId = '8'.repeat(64);
const start = 'game/scene/start.txt';

function sourceInputs(scripts, workspace = workspaceId, onRead = () => {}) {
  const tools = {
    getWorkspace: async () => ({ workspaceId }),
    listScenes: async () => ({ scenes: Object.keys(scripts).map(path => ({ path })) }),
    readSceneSnapshot: async (_client, { gameName: selected, path }) => {
      assert.equal(selected, gameName);
      onRead(path);
      const text = scripts[path];
      return { workspaceId: workspace, text, revision: createHash('sha256').update(text).digest('hex') };
    },
  };
  return { client: {}, gameName, tools, native };
}
function collect(scripts, workspace) {
  return collectVoiceScript(sourceInputs(scripts, workspace));
}

test('native named, explicit, inherited and narrator lines retain real coordinates and relative vocal targets', async () => {
  const script = ['; 录音场次', '岚:欢迎回来 -audio/arrival.ogg; @makenovel-node welcome',
    '接下来的路还长。; @makenovel-node road', 'say:灯亮了 -clear; @makenovel-node light',
    'say:等一下 -speaker=时雨 -vocal=桥上/等一下.wav; @makenovel-node wait'].join('\r\n');
  const sheet = await collect({[start]: script});
  assert.deepEqual(sheet.rows.map(row => [row.line, row.speaker, row.text, row.voice]), [
    [2, '岚', '欢迎回来', 'audio/arrival.ogg'], [3, '岚', '接下来的路还长。', ''],
    [4, '旁白', '灯亮了', ''], [5, '时雨', '等一下', '桥上/等一下.wav'],
  ]);
  assert(sheet.rows.every(row => row.stable && /^v-[a-f0-9]{24}$/.test(row.id)));
});

test('IDs survive relocation within a scene; corrected dialogue, inferred speaker and vocal target require another take review', async () => {
  const sheet = async (character, text, voice, prefix = '') => (await collect({
    [start]: prefix + character + ':先说一句; @makenovel-node intro\n' +
      text + ' -vocal=' + voice + '; @makenovel-node line',
  })).rows.at(-1);
  const base = await sheet('春', '晚安', 'a.wav');
  const shifted = await sheet('春', '晚安', 'a.wav', '; 新注释\n');
  assert.equal(base.id, shifted.id);
  assert.equal(base.fingerprint, shifted.fingerprint);
  assert.equal(shifted.line, base.line + 1);
  for (const variant of [await sheet('冬', '晚安', 'a.wav'), await sheet('春', '早安', 'a.wav'), await sheet('春', '晚安', 'b.wav')]) {
    assert.equal(variant.id, base.id);
    assert.notEqual(variant.fingerprint, base.fingerprint);
  }
});

test('scene-scoped identity remains unique across files and duplicate IDs become independent manual rows', async () => {
  const line = '晴:继续; @makenovel-node repeat';
  const other = 'game/scene/岔路/下一站.txt';
  const stable = await collect({ [start]: line, [other]: line });
  assert(stable.rows.every(row => row.stable));
  assert.notEqual(stable.rows[0].id, stable.rows[1].id);
  const result = await collect({ [start]: [line, line, '晴:未登记;'].join('\n') });
  assert.equal(new Set(result.rows.map(row => row.id)).size, 3);
  assert(result.rows.every(row => !row.stable && row.id.startsWith('u-')));
});

test('static collection leaves route-dependent speakers and dynamic text for manual review', async () => {
  const sheet = await collect({ [start]: [
    '前一句是谁？; @makenovel-node opening', '风:我来带路; @makenovel-node one',
    'label:交汇; @makenovel-node merge', '到这里了。; @makenovel-node two',
    '风:未必会说 -when=ready; @makenovel-node conditional', '接着说。; @makenovel-node three',
    '风:你叫{player}。; @makenovel-node four',
  ].join('\n') });
  assert.deepEqual(sheet.rows.map(row => row.stable), [false, true, false, true, false, false]);
  assert.match(sheet.rows.at(-1).reason, /变量/);
});

test('literal braces can be recorded and returned while a real interpolation stays in manual review', async t => {
  const scripts = { [start]: [
    String.raw`say:请输入左花括号 \{ 继续。 -speaker=林; @makenovel-node brace`,
    String.raw`say:请写 \{代号\}。 -speaker=林\{老师\}; @makenovel-node pair`,
    'say:右边是 }。; @makenovel-node inherited',
    String.raw`say:请写 \{ 后输入 {player}。; @makenovel-node variable`,
    'end;',
  ].join('\n') };
  const sheet = await collect(scripts);
  assert.deepEqual(sheet.rows.map(row => [row.text, row.speaker, row.stable]), [
    ['请输入左花括号 { 继续。', '林', true], ['请写 {代号}。', '林{老师}', true],
    ['右边是 }。', '林{老师}', true], ['请写 { 后输入 {player}。', '林{老师}', false],
  ]);
  assert.match(sheet.rows[3].reason, /变量/);
  const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'voice-literal-brace-'));
  t.after(() => fs.rm(parent, { recursive: true, force: true }));
  const { directory } = await exportVoiceJob(parent, sheet, scriptCsv(sheet.rows));
  assert.match(await fs.readFile(path.join(directory, 'script.csv'), 'utf8'), /"请输入左花括号 \{ 继续。"/);
  const take = Buffer.from('524946462600000057415645666d74201000000001000100401f0000401f00000100080064617461020000008080', 'hex');
  await fs.writeFile(path.join(directory, 'recordings', sheet.rows[0].id + '.wav'), take);
  const review = await reviewVoiceJob(directory, await collect(scripts));
  assert.equal(review.readyCount, 1);
  assert.equal(review.rows.find(row => row.id === sheet.rows[0].id).status, 'ready');
});

test('dynamic, external and unsafe vocal locations never become delivery paths', async () => {
  const values = ['{speaker}/001.wav', '../other.wav', 'C:/take.wav', 'https://host/take.mp3', 'parts/AUX.wav', '%2e%2e/test.wav'];
  // The native parser treats the first colon as the command delimiter and leaves the voice parameter intact.
  const rows = (await collect({ [start]: values.map((v, i) => '晴:准备 -vocal=' + v + '; @makenovel-node line.' + i).join('\n') })).rows;
  for (const row of rows) {
    assert.equal(row.voice, '');
    assert.equal(row.voiceDynamic, true);
    assert.equal(row.stable, false);
  }
});

test('an empty scene catalogue retains its workspace and a switch during reading aborts export', async () => {
  assert.deepEqual(await collect({}), { schemaVersion: 1, gameName, workspaceId, rows: [], otherVocalTargets: [] });
  await assert.rejects(collect({[start]: '晴:你好;'}, '4'.repeat(64)), /作品库/);
});

test('a save to the first scene during the second read cancels the delivery before publication', async t => {
  const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'voice-scene-change-'));
  t.after(() => fs.rm(parent, { recursive: true, force: true }));
  const next = 'game/scene/等待.txt';
  const scripts = { [start]: '岚:采购车票; @makenovel-node ticket', [next]: '岚:车到了; @makenovel-node bus' };
  const issued = await collect(scripts);
  const job = (await exportVoiceJob(parent, issued, scriptCsv(issued.rows))).directory;
  // Two silent samples, mono 8-bit PCM at 8000 Hz.
  const take = Buffer.from('524946462600000057415645666d74201000000001000100401f0000401f00000100080064617461020000008080', 'hex');
  await fs.writeFile(path.join(job, 'recordings', issued.rows[0].id + '.wav'), take);
  const review = await reviewVoiceJob(job, issued);
  assert.equal(review.readyCount, 1);
  const { sheet, verifySource } = await readVoiceScript(sourceInputs(scripts, workspaceId, scene => {
    if (scene === next) scripts[start] = '岚:放弃车票; @makenovel-node ticket';
  }));
  await assert.rejects(exportReviewedVoices(parent, job, sheet, review, verifySource), /start\.txt.*已修改/);
  assert.deepEqual(await fs.readdir(parent), [path.basename(job)]);
  assert.equal((await reviewVoiceJob(job, await collect(scripts))).rows[0].status, 'changed');
});

test('a scene added between issuing the worksheet and publishing it cancels the job', async t => {
  const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'voice-catalog-change-'));
  t.after(() => fs.rm(parent, { recursive: true, force: true }));
  const scripts = { [start]: '岚:在这里; @makenovel-node here' };
  const { sheet, verifySource } = await readVoiceScript(sourceInputs(scripts));
  scripts['game/scene/arrival.txt'] = '岚:到了; @makenovel-node arrived';
  await assert.rejects(exportVoiceJob(parent, sheet, scriptCsv(sheet.rows), verifySource), /场景目录/);
  assert.deepEqual(await fs.readdir(parent), []);
});

test('collects static vocal dependencies from effects and noncanonical dialogue paths in other scenes', async () => {
  const sheet = await collect({
    [start]: '晓:开门 -vocal=提示.wav; @makenovel-node gate',
    'game/scene/旁厅.txt': 'playEffect:./%E6%8F%90%E7%A4%BA.wav;\nplayEffect:https://example.com/外部.wav;\n晓:到了 -vocal=./提示2.wav;',
  });
  assert.deepEqual(sheet.otherVocalTargets, ['提示.wav', '提示2.wav']);
});

test('CSV keeps Unicode, quotes and physical newlines and neutralizes spreadsheet formulas', () => {
  const csv = scriptCsv([{id: 'v-001', scene: start, line: 2, nodeId: 'normal', stable: true,
    speaker: '=1+1', text: '  @SUM(1,2)\r\n她说"好"。', voice: '开场.wav'}]);
  assert(csv.startsWith('\uFEFF'));
  assert(csv.endsWith('\r\n'));
  assert(csv.includes('"\'=1+1"'));
  assert(csv.includes('"\'  @SUM(1,2)\r\n她说""好""。"'));
  assert(csv.includes('"开场.wav"'));
});

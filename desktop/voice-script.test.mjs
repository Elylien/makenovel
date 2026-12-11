import assert from 'node:assert/strict';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { collectVoiceScript, scriptCsv } from './voice-script.mjs';
import { loadNative } from '../integrations/author-tools/load-native.mjs';

const native = process.env.MAKENOVEL_VOICE_TEST_NATIVE
  ? await import(pathToFileURL(process.env.MAKENOVEL_VOICE_TEST_NATIVE).href) : await loadNative();
const gameName = '配音样片';
const workspaceId = '8'.repeat(64);
const start = 'game/scene/start.txt';

function collect(scripts, workspace = workspaceId) {
  const tools = {
    getWorkspace: async () => ({ workspaceId }),
    listScenes: async () => ({ scenes: Object.keys(scripts).map(path => ({ path })) }),
    readScene: async (_client, { gameName: selected, path }) => {
      assert.equal(selected, gameName);
      return { workspaceId: workspace, text: scripts[path] };
    },
  };
  return collectVoiceScript({ client: {}, gameName, tools, native });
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

'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { formatCreditsFile, exportCreditsFile } = require('./asset-credits-export.cjs');

function snapshot() {
  const names = ['game/background/渡口.png', 'game/background/河灯.png', 'game/bgm/夜航.ogg', 'game/se/旧.wav'];
  const items = names.map((file, i) => ({ path: file, state: i < 3 ? 'ready' : 'missing',
    entry: { author: i === 2 ? '作曲甲' : '插画乙', credit: i === 2 ? '  ' : '灯影系列 © 插画乙',
      license: '内部许可备注', source: '审阅单据', status: 'ready' } }));
  return { gameName: '渡口', revision: 'seen', items, summary: { total: 3, ready: 3, issues: 0, missing: 1 } };
}

test('public text deduplicates requested credit lines and keeps internal evidence in the report', () => {
  const list = snapshot();
  assert.equal(formatCreditsFile('credits', list), '渡口\r\n素材署名\r\n\r\n灯影系列 © 插画乙\r\n作曲甲\r\n');
  const internal = JSON.parse(formatCreditsFile('report', list));
  assert.deepEqual(internal.items, list.items);
  assert.equal(internal.revision, list.revision);
  list.summary.issues = 1;
  assert.throws(() => formatCreditsFile('credits', list), /审核/);
  assert.equal(JSON.parse(formatCreditsFile('report', list)).summary.issues, 1);
});

test('rechecks after destination selection, preserves existing output on conflict and writes the reviewed version', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mn-credit-export-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const gamesRoot = path.join(root, 'games');
  await fs.mkdir(gamesRoot);
  const filename = path.join(root, '片尾.txt');
  await fs.writeFile(filename, '旧交付');
  const options = { gamesRoot, choose: async () => filename, list: async () => snapshot() };
  await assert.rejects(exportCreditsFile({ kind: 'credits', revision: 'stale' }, options), /刷新/);
  assert.equal(await fs.readFile(filename, 'utf8'), '旧交付');
  assert.deepEqual(await exportCreditsFile({ kind: 'credits', revision: 'seen' }, options), { canceled: false, filename });
  assert.equal(await fs.readFile(filename, 'utf8'), formatCreditsFile('credits', snapshot()));
  await assert.rejects(exportCreditsFile({ kind: 'report', revision: 'seen' },
    { ...options, choose: async () => path.join(gamesRoot, 'ledger.json') }), /作品库外/);
  assert.deepEqual(await fs.readdir(gamesRoot), []);
  const other = path.join(root, '另一资料库/games/第二部');
  await fs.mkdir(path.join(other, 'game'), { recursive: true });
  await fs.writeFile(path.join(other, 'game/config.txt'), 'Game_key:keep;');
  for (const name of ['导出.json', 'game/config.txt']) {
    await assert.rejects(exportCreditsFile({ kind: 'report', revision: 'seen' },
      { ...options, choose: async () => path.join(other, name) }), /作品库外/);
  }
  assert.deepEqual(await fs.readdir(other), ['game']);
  assert.equal(await fs.readFile(path.join(other, 'game/config.txt'), 'utf8'), 'Game_key:keep;');
  assert.deepEqual(await exportCreditsFile({ kind: 'report', revision: 'seen' },
    { ...options, choose: async () => null, list: () => assert.fail('canceled dialog should not scan') }), { canceled: true });
});

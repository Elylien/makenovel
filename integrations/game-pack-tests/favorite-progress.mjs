import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { makeToneWav } from '../stage-demo/generate.mjs';
import { savedLineDigest, settledAutomaticSave, waitForPageState, waitForSavedLine } from './browser-state.mjs';

const line = i => ({
  speaker: i < 1000 ? '分组甲' : '分组乙',
  text: 'CHECKPOINT_' + String(i).padStart(4, '0'),
  voiced: i % 2 === 0,
});

export async function createFavoritesFixture(gameRoot) {
  await fs.mkdir(path.join(gameRoot, 'game/vocal'));
  await fs.writeFile(path.join(gameRoot, 'game/vocal/probe.wav'), makeToneWav([330, 440], 3, { gain: 0.04 }));
  const lines = Array.from({ length: 2001 }, (_, i) => {
    const { speaker, text, voiced } = line(i);
    return `${speaker}:${text}${voiced ? ' -vocal=probe.wav' : ''};`;
  });
  return { 'start.txt': [...lines, 'end;', ''] };
}

// Seed only the new, isolated test profile, using a favorite created through
// the UI as a template. Every synthetic entry refers to a real line in start.txt.
// Leave the second line (index 1) out to try adding one more at capacity.
function atCapacity({ namespace, entries: [first] }) {
  assert.equal(first.identity, 'revision-position');
  assert.equal(first.text, line(0).text);
  assert.equal(first.sentenceIndex, 0);
  assert.match(first.voice, /probe\.wav$/);
  const entries = Array.from({ length: 2000 }, (_, n) => {
    const index = n ? n + 1 : 0;
    const { speaker, text, voiced } = line(index);
    const voice = voiced ? first.voice : '';
    const id = createHash('sha256').update(JSON.stringify([namespace, first.sceneUrl, index, speaker, text, voice, ''])).digest('hex');
    return { ...first, id, speaker, text, voice, sentenceIndex: index, createdAt: new Date(Date.parse(first.createdAt) + index).toISOString() };
  });
  assert.deepEqual(entries[0], first);
  return entries;
}

async function favoriteRecord(seed) {
  const get = request => new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const db = await get(indexedDB.open('localforage'));
  try {
    const store = () => db.transaction('keyvaluepairs').objectStore('keyvaluepairs');
    const keys = (await get(store().getAllKeys())).filter(k => String(k).endsWith('-favorites'));
    if (keys.length !== 1) throw new Error('Expected one favorites namespace');
    const current = await get(store().get(keys[0]));
    if (!seed) return current;
    if (current.entries.length !== 1 || current.entries[0].id !== seed[0]?.id) throw new Error('Expected the original fixture favorite');
    const tx = db.transaction('keyvaluepairs', 'readwrite');
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error);
      tx.objectStore('keyvaluepairs').put({ ...current, entries: seed }, keys[0]);
    });
  } finally { db.close(); }
}

// Track real blob playback without replacing HTMLMediaElement.play or the decoder.
function trackVoice() {
  if (window.trackingAuditions) return;
  window.trackingAuditions = true;
  const OriginalAudio = window.Audio;
  window.Audio = class extends OriginalAudio {
    constructor(url) {
      super(url);
      if (url?.startsWith('blob:')) window.audition = this;
    }
  };
}

// Alter only the audition response, after the game version was verified.
// Never modify a packaged asset, the decoder or the saved snapshots.
function faultVoiceResponse(missing) {
  const original = window.fetch;
  let hits = 0;
  window.fetch = async (...args) => {
    const response = await original(...args);
    if (!String(args[0]).endsWith('/game/vocal/probe.wav') || !response.ok) return response;
    hits++;
    if (missing) return new Response(null, { status: 404 });
    const bytes = new Uint8Array(await response.arrayBuffer());
    bytes[bytes.length - 1] ^= 1;
    return new Response(bytes, { headers: { 'Content-Type': 'audio/wav' } });
  };
  return () => { window.fetch = original; return hits; };
}

export async function checkFavoriteProgress({ page, launch, advance, marker, text, finish, closeWindow, exitWithoutClose, step, backupTools, file }) {
  const { button, download, screenshot, commitAndContinue } = backupTools();
  const read = () => page().evaluate(favoriteRecord);
  const openHistory = async () => {
    await text(/^(回想|Backlog)$/i).click();
    await button('历史记录').click();
  };
  const list = () => page().getByRole('region', { name: '收藏列表' });
  const openList = async () => {
    await button('收藏列表').click();
    await list().getByRole('article').first().waitFor();
  };
  const closeHistory = async () => {
    await button('历史记录').focus();
    await page().keyboard.press('Escape');
    await page().getByRole('button', { name: /^(已收藏|收藏)$/ }).first().waitFor({ state: 'hidden' });
    await list().waitFor({ state: 'hidden' });
  };
  const audition = async () => {
    await page().evaluate(trackVoice);
    await list().getByRole('button', { name: '试听语音' }).first().click();
    await button('停止试听').waitFor();
    await page().waitForFunction(() => window.audition?.currentTime > 0.05 && !window.audition.paused);
  };
  const stopped = () => page().waitForFunction(() => window.audition?.paused && !window.audition.getAttribute('src'));
  const search = () => list().getByRole('searchbox');
  const voiceCheck = () => list().getByRole('checkbox', { name: '仅有语音' });

  // Hold the same origin lock as another window until the caller has either
  // closed the history panel or requested a real desktop window close.
  async function withQueuedWrite(target, namespace, whileHeld) {
    const key = `makenovel-favorites:${namespace}-favorites`;
    const release = await page().evaluateHandle(name => new Promise((ready, reject) => {
      navigator.locks.request(name, () => new Promise(unlock => ready(unlock))).catch(reject);
    }), key);
    try {
      await target.click();
      await waitForPageState(page(), async name => (await navigator.locks.query()).pending.some(lock => lock.name === name),
        key, 'a queued favorite write');
      await page().getByText('正在保存收藏…', { exact: true }).waitFor();
      assert(await button('收藏列表').isDisabled());
      await button('关闭回想').click();
      await button('关闭回想').waitFor({ state: 'hidden' });
      await whileHeld();
    } finally {
      if (!page().isClosed()) await release.evaluate(unlock => unlock());
      await release.dispose();
    }
    return key;
  }
  async function writeAcrossClose(target, namespace, reopen) {
    const key = await withQueuedWrite(target, namespace, async () => {
      if (reopen) {
        await text(/^(回想|Backlog)$/i).click();
        await page().getByText('正在保存收藏…', { exact: true }).waitFor();
        assert(await button('收藏列表').isDisabled());
      }
    });
    await waitForPageState(page(), async name => {
      const { pending, held } = await navigator.locks.query();
      return ![...pending, ...held].some(lock => lock.name === name);
    }, key, 'the favorite write lock to clear');
    if (!reopen) await openHistory();
    await page().waitForFunction(() => document.querySelector('#backlog_item_0 button:enabled'));
    assert(await button('收藏列表').isEnabled());
  }

  await launch('start', '0000');
  await openHistory();
  const history = () => page().getByRole('region', { name: '历史记录' });
  const nativeVoice = () => page().locator('#currentVocal').evaluate(el => ({
    muted: el.muted, time: el.currentTime, src: el.getAttribute('src'),
  }));
  await page().evaluate(trackVoice);
  const before = await nativeVoice();
  await history().getByRole('button', { name: '试听语音' }).press('Enter');
  await history().getByRole('button', { name: '停止试听' }).waitFor();
  await page().waitForFunction(() => window.audition?.currentTime > 0.05 && !window.audition.paused);
  assert.equal((await nativeVoice()).muted, true);
  await screenshot('history-audition');
  await button('收藏列表').click();
  await stopped();
  const after = await nativeVoice();
  assert.equal(after.muted, before.muted);
  assert.equal(after.src, before.src);
  assert(after.time >= before.time);
  await button('历史记录').click();
  step('Played verified history audio with Enter and stopped it on tab change without resetting the main voice.');
  await button('收藏').click();
  await button('已收藏').waitFor();
  const original = await read();
  const all = atCapacity(original);
  await closeHistory();
  await advance(marker('0001'));
  await page().evaluate(favoriteRecord, all);
  await finish();
  step('Saved one voiced line through history. Seeded 1999 more snapshots for other lines in the same scene.');

  await launch('continue', '0001');
  await openHistory();
  await button('收藏').press('Enter');
  await page().getByRole('alert').filter({ hasText: /收藏已满.*2000/ }).waitFor();
  assert.equal(await page().getByRole('alert').count(), 1);
  // A visible alert can still be mid-fade. Capture it once readable and
  // confirm that the keyboard focus survives the opening animation.
  await page().waitForFunction(() => {
    const alert = document.querySelector('[role="alert"]');
    if (!alert) return false;
    for (let node = alert; node; node = node.parentElement) {
      if (Number(getComputedStyle(node).opacity) < 1) return false;
    }
    return true;
  });
  assert(await button('整理收藏').evaluate(node => document.activeElement === node));
  await screenshot('capacity');
  assert.deepEqual((await read()).entries, all);
  await page().keyboard.press('Enter');
  const articles = list().getByRole('article');
  await button('退出管理').waitFor();
  assert(await search().evaluate(input => input === document.activeElement));
  await button('退出管理').click();
  await button('显示更多（剩余 1960 条）').waitFor();
  assert.equal(await articles.count(), 40);
  await button('显示更多（剩余 1960 条）').click();
  await button('显示更多（剩余 1920 条）').waitFor();
  assert.equal(await articles.count(), 80);
  await audition();
  await list().getByRole('combobox').selectOption('oldest');
  await stopped();
  await button('显示更多（剩余 1960 条）').waitFor();
  assert.match(await articles.first().innerText(), /分组甲/);
  await screenshot('capacity-list');
  await closeHistory();
  await finish();
  step('Refused the 2001st favorite without changing any records. Checked pagination and reversed sorting.');

  await launch('settings');
  await download('导出完整备份', file);
  const backup = JSON.parse(await fs.readFile(file, 'utf8')).payload;
  assert.equal(backup.records.filter(entry => entry.key.endsWith('-favorites')).length, 1);
  await finish();
  await launch('continue', '0001');
  await openHistory();
  await openList();
  await search().fill('分组甲');
  await voiceCheck().check();
  await list().getByText('500 / 2000 条', { exact: true }).waitFor();
  await button('显示更多（剩余 460 条）').waitFor();
  await audition();
  await search().fill('分组乙');
  await stopped();
  await search().fill('分组甲');
  await button('批量管理').click();
  await button('选中全部匹配项（500）').click();
  await button('移除所选…').click();
  await list().getByText('从收藏列表移除选中的 500 条台词？').waitFor();
  await screenshot('filtered');
  await button('返回选择').click();
  assert.deepEqual((await read()).entries, all);
  await button('移除所选…').click();
  await button('确认移除').click();
  await list().getByText('没有符合筛选条件的收藏。').waitFor();
  const kept = all.filter(entry => entry.speaker !== '分组甲' || !entry.voice);
  assert.equal(kept.length, 1500);
  assert.deepEqual((await read()).entries, kept);
  await button('清除筛选').click();
  await list().getByText(/共 1500 条/).waitFor();
  assert.equal(await search().inputValue(), '');
  assert.equal(await voiceCheck().isChecked(), false);
  await button('历史记录').click();
  await writeAcrossClose(page().getByRole('button', { name: '收藏', exact: true }).first(), original.namespace, false);
  await button('已收藏').waitFor();
  assert.equal((await read()).entries.length, 1501);
  await writeAcrossClose(button('已收藏'), original.namespace, true);
  await button('已收藏').waitFor({ state: 'hidden' });
  assert.deepEqual((await read()).entries, kept);
  await button('关闭回想').press('Enter');
  await page().getByRole('button', { name: '收藏列表' }).waitFor({ state: 'hidden' });
  await finish();
  step('Stopped playback on sort and filter changes. Cancelled then removed 500 matches. Closed history during two pending writes and kept 1500 others.');

  await launch('settings');
  assert.deepEqual((await read()).entries, kept);
  const [chooser] = await Promise.all([page().waitForEvent('filechooser'), button('从备份恢复此版本').click()]);
  await chooser.setFiles(file);
  await commitAndContinue('0001');
  await launch('continue', '0001');
  assert.deepEqual(await read(), { ...original, entries: all });
  await openHistory();
  await openList();
  await search().fill('CHECKPOINT_0000');
  await voiceCheck().check();
  assert.equal(await list().getByRole('article').count(), 1);
  await page().evaluate(trackVoice);
  for (const missing of [true, false]) {
    const restore = await page().evaluateHandle(faultVoiceResponse, missing);
    try {
      await button('试听语音').click();
      const error = missing ? /无法读取作品文件.*probe\.wav/ : /收藏语音内容已经改变.*保留文字快照/;
      await list().getByRole('alert').filter({ hasText: error }).waitFor();
      assert.equal(await page().getByRole('alert').count(), 1, 'An audition must not also raise a save warning');
      assert.match(await list().getByRole('article').getByRole('alert').innerText(), error);
      assert(!await page().evaluate(() => !!window.audition));
      assert.match(await list().getByRole('article').innerText(), /CHECKPOINT_0000/);
      assert.deepEqual((await read()).entries, all);
      await screenshot(missing ? 'voice-missing' : 'voice-changed');
    } finally {
      const hits = await restore.evaluate(reset => reset());
      await restore.dispose();
      assert.equal(hits, 1);
    }
  }
  await audition();
  assert.equal(await page().getByRole('alert').count(), 0);
  step('Rejected a missing voice and a changed byte without starting audio or losing text. Retried successfully.');
  await screenshot('restored-voice');
  await button('停止试听').click();
  await stopped();
  await closeHistory();
  step('Restored the full backup, restarted, verified all 2000 entries, and replayed the original line.');

  for (let i = 2; i <= 24; i++) await advance(marker(String(i).padStart(4, '0')));
  await openHistory();
  await page().locator('#backlog_item_19').waitFor();
  await openList();
  await button('历史记录').click();
  assert.equal(await page().locator('#backlog_item_20').count(), 0);
  await page().locator('#backlog_item_15').scrollIntoViewIfNeeded();
  await page().locator('#backlog_item_21').waitFor();
  await screenshot('older-history');
  const filter = page().getByRole('searchbox', { name: '搜索历史记录' });
  await filter.fill('checkpoint_0002');
  await history().getByText('CHECKPOINT_0002', { exact: true }).waitFor();
  assert.equal(await history().getByRole('article').count(), 1);
  await screenshot('filtered-history');
  await filter.clear();
  await page().locator('#backlog_item_19').waitFor();
  assert.deepEqual((await read()).entries, all);
  step('Loaded older history past the first 20 lines after switching tabs without changing favorites.');

  const lastLine = page().locator('#backlog_item_0');
  assert.match(await lastLine.innerText(), /CHECKPOINT_0024/);
  await finish(() => withQueuedWrite(lastLine.getByRole('button', { name: '已收藏' }), original.namespace, async () => {
    // The slot transaction may finish before the favorite lock is granted.
    // Observe the real transaction and receipt. Do not delay the close hook.
    await page().evaluate(() => {
      const flush = window.__makenovelFlushPlayerProgress;
      window.__makenovelFlushPlayerProgress = id => {
        const store = IDBObjectStore.prototype;
        const put = store.put;
        store.put = function(value, key) {
          if (String(key).endsWith('-saves-fast')) {
            this.transaction.addEventListener('complete', () => { window.autoSaved = true; });
          }
          return put.apply(this, arguments);
        };
        const pending = flush(id);
        pending.then(receipt => { window.closeReceipt = receipt; });
        return pending;
      };
    });
    await closeWindow();
    await page().waitForFunction(() => window.autoSaved || window.closeReceipt);
    const state = await page().evaluate(() => [window.autoSaved, window.closeReceipt?.status]);
    assert.deepEqual(state, [true, undefined], 'close must wait beyond the automatic save for the favorite lock');
  }));
  await launch('continue', '0024');
  const afterClose = (await read()).entries;
  assert.equal(afterClose.length, 1999);
  assert.deepEqual(afterClose, all.filter(entry => entry.sentenceIndex !== 24));
  step('Closed the player while a removal waited on its Web Lock. Reopened at line 24 and verified all 1999 remaining favorites.');

  // Advancing creates its own automatic save. Compare that complete record at
  // the next title screen, before continuing can start another checkpoint.
  await advance(marker('0025'));
  await waitForSavedLine(page(), '-saves-fast', 'CHECKPOINT_0025');
  async function checkRestart(saved, entries) {
    await launch('title');
    assert.deepEqual(await savedLineDigest(page(), '-saves-fast'), saved);
    assert.deepEqual((await read()).entries, entries);
    await page().getByRole('button', { name: /^(继续游戏|Continue)$/i }).click();
    await marker('0025').waitFor();
  }
  await openHistory();
  const row = page().locator('#backlog_item_0');
  assert.match(await row.innerText(), /CHECKPOINT_0025/);
  const saved = await settledAutomaticSave(page(), 'CHECKPOINT_0025');
  await withQueuedWrite(row.getByRole('button', { name: '已收藏' }), original.namespace, async () => {
    assert.deepEqual(await savedLineDigest(page(), '-saves-fast'), saved);
    await exitWithoutClose();
  });
  await checkRestart(saved, afterClose);
  step('Exited before the removal acquired its lock. The last automatic save and all 1999 favorites survived restart.');

  await openHistory();
  await openList();
  await search().fill('CHECKPOINT_0025');
  await list().getByRole('button', { name: /^取消收藏：/ }).click();
  await list().getByText('没有符合筛选条件的收藏。').waitFor();
  const committed = afterClose.filter(entry => entry.sentenceIndex !== 25);
  assert.equal(committed.length, 1998);
  assert.deepEqual((await read()).entries, committed);
  const beforeExit = await settledAutomaticSave(page(), 'CHECKPOINT_0025');
  await exitWithoutClose();
  await checkRestart(beforeExit, committed);
  await finish();
  step('Exited after the removal committed. Reopened at the prior automatic save with exactly 1998 favorites.');
}

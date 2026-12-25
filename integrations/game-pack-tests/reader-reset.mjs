/** Same-profile, packaged Player only. All data below belongs to the generated route fixture. */
import assert from 'node:assert/strict';
import { settledAutomaticSave } from './browser-state.mjs';

export async function editionOnDisk(page, namespace) {
  return page.evaluate(async scope => {
    const request = query => new Promise((resolve, reject) => {
      query.onsuccess = () => resolve(query.result);
      query.onerror = () => reject(query.error);
    });
    const db = await request(indexedDB.open('localforage'));
    try {
      // Backup encoding sorts object fields. Keep array order and holes,
      // undefined, negative zero and every field, independent of insertion order.
      function ordered(value) {
        if (value === undefined) return ['undefined'];
        if (Object.is(value, -0)) return ['negative-zero'];
        if (value === null || typeof value !== 'object') return value;
        const array = Array.isArray(value);
        if (!array && Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) {
          throw Error('Unexpected test record type');
        }
        const fields = Object.keys(value).sort().map(k => [k, ordered(value[k])]);
        return array ? ['array', value.length, fields] : ['object', fields];
      }
      const store = db.transaction('keyvaluepairs').objectStore('keyvaluepairs');
      const [keys, values] = await Promise.all([request(store.getAllKeys()), request(store.getAll())]);
      if (!scope) {
        const active = keys.filter(k => /^makenovel-v1:[\da-f-]{36}:[\da-f]{64}$/.test(k));
        if (active.length !== 1) throw Error('Expected one isolated game version');
        scope = active[0];
      }
      const rows = [];
      const undo = [];
      const prefix = 'makenovel-backup-v1:' + scope.split(':')[1] + ':';
      for (const [i, key] of keys.entries()) {
        if (key.startsWith(prefix) && key.slice(-36)[14] === '8') undo.push(key);
        if (key !== scope && !key.startsWith(scope + '-')) continue;
        const bytes = new TextEncoder().encode(JSON.stringify(ordered(values[i])));
        const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
        rows.push([key.slice(scope.length), [...hash].map(n => n.toString(16).padStart(2, '0')).join('')]);
      }
      return { rows, undo };
    } finally { db.close(); }
  }, namespace);
}

export async function checkPlayerResets({ page, snap, step, button, result, until, stageText, slotOnDisk }) {
  const dialog = name => page.getByRole('dialog', { name, exact: true });
  const settings = page.getByRole('region', { name: '系统', exact: true });
  const settingsButton = name => button(settings, name);
  const clear = '清除所有存档';
  const all = '重置本版数据';
  const openReview = async (name = clear) => {
    await settingsButton(name).click();
    const view = dialog(name);
    await view.waitFor();
    assert.equal(await button(view, '取消').evaluate(el => document.activeElement === el), true);
    return view;
  };
  const restart = async notice => {
    await Promise.all([
      page.waitForEvent('domcontentloaded'),
      button(dialog(notice), '重新启动游戏').click(),
    ]);
    await page.locator('.html-body__title-enter').click({ timeout: 25000 });
    await page.getByText('游戏选项', { exact: true }).first().locator('..').click();
    await settingsButton(clear).waitFor();
  };
  const undo = async (name, expected) => {
    await settingsButton('本机副本').click();
    const copy = dialog('本机副本').getByRole('listitem').filter({ hasText: '操作前' }).first();
    await copy.waitFor();
    await snap(page, 'menu-reset-copies-' + name);
    await button(copy, '查看并恢复').click();
    await button(dialog('确认恢复当前版本'), '保留副本并恢复').click();
    await dialog('备份恢复完成').waitFor();
    assert.deepEqual((await read()).rows, expected.rows);
    await restart('备份恢复完成');
    assert.equal(Number(await settings.getByRole('slider', { name: '自动播放速度' }).inputValue()), result.slots.reopened.speed);
  };

  const openHistory = () => page.getByText('回想', { exact: true }).first().locator('..').click();
  await openHistory();
  const history = page.getByRole('region', { name: '历史记录' });
  await history.getByText('起始段落。', { exact: true }).waitFor();
  assert.equal(await history.getByRole('article').count(), 1);
  const filter = page.getByRole('searchbox', { name: '搜索历史记录' });
  await filter.fill('无匹配记录');
  await history.getByText('无匹配台词').waitFor();
  await filter.fill('起始');
  await button(history, '回到此句').press('Enter');
  await history.waitFor({ state: 'hidden' });
  await stageText(page, '起始段落。').waitFor();
  await openHistory();
  assert.equal(await filter.inputValue(), '');
  assert.equal(await history.getByRole('article').count(), 1);
  step('Restored only the displayed line from the chart, filtered history and returned to it with Enter.');
  await button(page, '收藏').first().click();
  await button(page, '已收藏').first().waitFor();
  await snap(page, 'menu-reset-favorite');
  await button(page, '关闭回想').click();
  await page.getByText('快速存档', { exact: true }).first().locator('..').click();
  await until(() => slotOnDisk(page, { index: 0 }), 'manual quick slot');
  await page.getByText('选项', { exact: true }).first().locator('..').click();
  await settingsButton(clear).waitFor();
  const scope = await slotOnDisk(page, { index: 200, scope: true });
  assert.match(scope, /^makenovel-v1:[\da-f-]{36}:[\da-f]{64}$/);
  const read = () => editionOnDisk(page, scope);
  await settledAutomaticSave(page, '起始段落。');
  const origin = await read();
  for (const key of ['', '-saves0', '-saves1', '-saves2', '-saves3', '-saves200', '-saves-fast', '-flowchart', '-favorites']) {
    assert(origin.rows.some(row => row[0] === key), 'missing initial record ' + key);
  }
  const review = await openReview();
  assert.match(await review.innerText(), /普通 4，快速 1，续玩点 1/);
  await snap(page, 'menu-reset-review');
  await page.keyboard.press('Escape');
  await review.waitFor({ state: 'hidden' });
  assert.deepEqual(await read(), origin);
  step('Reviewed a full set of numbered, quick, continue and flowchart records, cancelled and compared every stored value.');

  const failures = ['backup', 'delete', 'changed', 'occupied'];
  for (const fault of failures) {
    const before = await read();
    const view = await openReview();
    if (fault === 'occupied') {
      await page.evaluate(ns => new Promise((resolve, reject) => {
        navigator.locks.request('makenovel-player-storage:' + ns, { mode: 'shared' },
          () => new Promise(release => {
            window.releaseOtherPlayer = release;
            resolve();
          })).catch(reject);
      }), scope);
    } else if (fault === 'changed') {
      const actual = await slotOnDisk(page, { source: 1, index: 3, label: '确认清除时的新存档' });
      assert(actual);
    } else {
      await page.evaluate(({ scope, fault }) => {
        const proto = IDBObjectStore.prototype;
        const add = proto.add;
        const remove = proto.delete;
        window.injected = [];
        const stop = () => { throw new DOMException('测试写入失败', 'QuotaExceededError'); };
        proto.add = function (value, key) {
          if (String(key).startsWith('makenovel-backup-v1:')) {
            window.injected.push('backup');
            if (fault === 'backup') stop();
          }
          return add.call(this, value, key);
        };
        proto.delete = function (key) {
          if (String(key).startsWith(scope + '-saves')) {
            window.injected.push('delete');
            if (fault === 'delete' && window.injected.length === 3) stop();
          }
          return remove.call(this, key);
        };
      }, { scope, fault });
    }
    const expected = await read();
    if (fault === 'changed') assert.notDeepEqual(expected.rows, before.rows);
    await button(view, '保留副本并清除').click();
    const failed = dialog('未清除数据');
    await failed.waitFor();
    if (fault === 'changed') assert.match(await failed.innerText(), /玩家数据发生变化/);
    else if (fault === 'occupied') {
      await page.evaluate(() => { window.releaseOtherPlayer(); delete window.releaseOtherPlayer; });
      assert.match(await failed.innerText(), /其他游戏窗口/);
    } else {
      assert.match(await failed.innerText(), /存储空间不足/);
      assert.deepEqual(await page.evaluate(() => window.injected),
        fault === 'backup' ? ['backup'] : ['backup', 'delete', 'delete']);
    }
    assert.deepEqual(await read(), expected);
    await snap(page, 'menu-reset-' + fault);
    await restart('未清除数据');
    assert.deepEqual(await read(), expected);
    step('Cancelled reset on ' + fault + ' and compared all saved records and operation copies before and after restart.');
  }

  const beforeSlots = await read();
  await button(await openReview(), '保留副本并清除').click();
  await dialog('存档已清除').waitFor();
  const afterSlots = await read();
  assert.deepEqual(afterSlots.rows, beforeSlots.rows.filter(([suffix]) => !suffix.startsWith('-saves')));
  assert.equal(afterSlots.undo.length, beforeSlots.undo.length + 1);
  await snap(page, 'menu-reset-done');
  await restart('存档已清除');
  assert.deepEqual((await read()).rows, afterSlots.rows);
  await undo('saves', beforeSlots);
  step('Cleared only save positions, rebooted, restored the operation copy and compared all records with the originals.');

  const beforeAll = await read();
  const reset = await openReview(all);
  await snap(page, 'menu-reset-all');
  await button(reset, '保留副本并重置').click();
  await dialog('本版数据已重置').waitFor();
  const afterAll = await read();
  assert.deepEqual(afterAll.rows, []);
  assert.equal(afterAll.undo.length, beforeAll.undo.length + 1);
  for (const key of beforeAll.undo) assert(afterAll.undo.includes(key));
  await restart('本版数据已重置');
  const defaults = await read();
  assert(!defaults.rows.some(([suffix]) => suffix.startsWith('-saves') || suffix.startsWith('-flowchart-')));
  assert.equal(Number(await settings.getByRole('slider', { name: '自动播放速度' }).inputValue()), 50);
  await undo('all', beforeAll);
  await button(page, '返回').click();
  await page.getByText('读取存档', { exact: true }).first().locator('..').click();
  const last = page.locator('#Load_content_page_20');
  await last.getByText('起始段落。', { exact: true }).waitFor();
  await last.getByRole('button', { name: /^读档 200 / }).click();
  await stageText(page, '起始段落。').waitFor();
  await openHistory();
  await button(page, '已收藏').first().waitFor();
  await button(page, '收藏列表').click();
  const favorites = page.getByRole('region', { name: '收藏列表' });
  await favorites.getByText('起始段落。', { exact: true }).waitFor();
  await snap(page, 'menu-reset-favorite-restored');
  await button(page, '关闭回想').click();
  result.reset = { records: origin.rows.length, failures, recovered: ['saves', 'all'], favorites: 1 };
  step('Reset this edition, preserved earlier copies, restored settings, resumed in slot 200 and verified the displayed line.');
}

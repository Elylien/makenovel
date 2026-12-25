/** The application gets its own profile. Simulate competing slot writes in
 * that profile without changing the version, timestamp or displayed index. */
import assert from 'node:assert/strict';
import { checkPlayerResets } from './reader-reset.mjs';

async function slotOnDisk(page, input) {
  return page.evaluate(async ({ index, source, label, hold, scope }) => {
    const read = request => new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const db = await read(indexedDB.open('localforage'));
    try {
      const transaction = db.transaction('keyvaluepairs', source ? 'readwrite' : 'readonly');
      const store = transaction.objectStore('keyvaluepairs');
      const keys = await read(store.getAllKeys());
      const id = keys.find(key => String(key).endsWith('-saves' + (source ?? index)));
      if (!id) return null;
      if (scope) return id.slice(0, -('-saves' + index).length);
      if (hold) {
        const name = 'makenovel-save-slot:' + id.slice(0, -String(index).length) + hold;
        // Deliberately keep the other writer in the critical section. The game
        // must read the latest value after acquiring this lock, not before it.
        return await new Promise((acquired, reject) => {
          navigator.locks.request(name, () => new Promise(release => {
            window.releaseTestWriter = release;
            acquired(name);
          })).catch(reject);
        });
      }
      const slot = await read(store.get(id));
      if (!slot) return null;
      if (source) {
        slot.index = index;
        slot.nowStageState.showText = label;
        await read(store.put(slot, id.slice(0, -String(source).length) + index));
      }
      return { text: slot.nowStageState?.showText, time: slot.saveTime, index: slot.index };
    } finally { db.close(); }
  }, input);
}

export async function checkPlayerMenus({ page, snap, step, button, until, result, stageText, reopen }) {
  const slots = number => page.locator('#Save_content_page_' + number);
  const saveSlot = n => slots(Math.ceil(n / 10)).locator(':scope > div > button').nth((n - 1) % 10);
  const choose = label => button(page, label).click();
  await choose('返回');
  await stageText(page, '起始段落。').waitFor();
  await page.getByText('存档', { exact: true }).first().locator('..').click();
  await slots(1).waitFor();
  await until(() => saveSlot(2).isEnabled(), 'initial slots read');
  assert.equal(await slots(1).getByRole('button').count(), 10);
  await snap(page, 'menu-save-empty');
  await saveSlot(2).press('Enter');
  await saveSlot(2).getByText('起始段落。', { exact: true }).waitFor();
  const seen = await slotOnDisk(page, { source: 2, index: 1, label: '另一窗口的进度' });
  assert.equal(seen.index, 1);
  await saveSlot(1).click();
  const alert = page.getByRole('alert').filter({ hasText: '存档 1 已变化' });
  await alert.waitFor();
  assert.deepEqual(await slotOnDisk(page, { index: 1 }), seen);
  await saveSlot(1).getByText(seen.text, { exact: true }).waitFor();
  const warning = await alert.boundingBox();
  const pageOne = await button(page, '页码 1').boundingBox();
  assert(warning.y + warning.height <= pageOne.y, 'a save warning must not obscure pagination');
  await button(page, '页码 20').click({ trial: true });
  await snap(page, 'menu-save-stale');
  await button(alert, '知道了').click();
  await saveSlot(1).press('Enter');
  const dialog = page.getByRole('dialog', { name: '覆盖存档 1？', exact: true });
  await dialog.waitFor();
  const focused = item => item.evaluate(el => el === document.activeElement);
  assert.equal(await focused(button(dialog, '取消')), true);
  await snap(page, 'menu-save-confirm');
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  await slots(1).waitFor();
  assert.equal(await focused(saveSlot(1)), true);
  assert.deepEqual(await slotOnDisk(page, { index: 1 }), seen);
  await saveSlot(1).click();
  await dialog.waitFor();
  const changed = await slotOnDisk(page, { source: 2, index: 1, label: '确认期间的新进度' });
  assert.equal(changed.time, seen.time);
  await button(dialog, '覆盖').click();
  await alert.waitFor();
  assert.deepEqual(await slotOnDisk(page, { index: 1 }), changed);
  await button(alert, '知道了').click();
  await saveSlot(1).click();
  await dialog.waitFor();
  await page.keyboard.press('Tab');
  assert.equal(await focused(button(dialog, '覆盖')), true);
  await page.keyboard.press('Enter');
  await saveSlot(1).getByText('起始段落。', { exact: true }).waitFor();
  assert.equal(await focused(saveSlot(1)), true);
  const saved = await slotOnDisk(page, { index: 1 });
  assert.equal(saved.text, '起始段落。');
  await snap(page, 'menu-save-populated');
  step('Stopped writes to a stale empty slot and a changed confirmation, cancelled with Escape and saved the reviewed version by keyboard.');

  const lock = await slotOnDisk(page, { index: 2, hold: 3 });
  assert(lock);
  let competing;
  try {
    await saveSlot(3).click();
    await until(() => page.evaluate(async key =>
      (await navigator.locks.query()).pending.some(item => item.name === key), lock), 'queued save writer');
    assert.equal(await saveSlot(3).getAttribute('aria-disabled'), 'true');
    assert.equal(await slotOnDisk(page, { index: 3 }), null);
    competing = await slotOnDisk(page, { source: 2, index: 3, label: '等待期间写入的新进度' });
  } finally {
    await page.evaluate(() => { window.releaseTestWriter(); delete window.releaseTestWriter; });
  }
  const blocked = page.getByRole('alert').filter({ hasText: '存档 3 已变化' });
  await blocked.waitFor();
  await saveSlot(3).getByText(competing.text, { exact: true }).waitFor();
  assert.deepEqual(await slotOnDisk(page, { index: 3 }), competing);
  await snap(page, 'menu-save-competing');
  await button(blocked, '知道了').click();
  step('Queued the game behind a held Web Lock, changed the empty slot before releasing it and preserved the competing write.');

  // A failed read must never be confused with ten empty slots.
  await page.evaluate(() => {
    const original = IDBObjectStore.prototype.get;
    IDBObjectStore.prototype.get = function (key) {
      if (String(key).endsWith('-saves11')) {
        IDBObjectStore.prototype.get = original;
        throw new DOMException('测试档位读取失败', 'InvalidStateError');
      }
      return original.call(this, key);
    };
  });
  await choose('页码 2');
  await page.getByText('读取存档失败', { exact: true }).waitFor();
  assert.equal(await slots(2).count(), 0);
  await snap(page, 'menu-save-read-failure');
  await choose('知道了');
  await choose('重试');
  await slots(2).waitFor();
  await until(() => saveSlot(11).isEnabled(), 'retry loaded the page');
  await choose('页码 20');
  await slots(20).waitFor();
  await saveSlot(200).click();
  await saveSlot(200).getByText('起始段落。', { exact: true }).waitFor();
  await choose('读档');
  const last = page.locator('#Load_content_page_20');
  await last.getByText('起始段落。', { exact: true }).waitFor();
  assert.equal(await last.getByRole('button', { disabled: true }).count(), 9);
  await snap(page, 'menu-load-last');
  await last.getByRole('button', { name: /^读档 200 / }).click();
  await last.waitFor({ state: 'hidden' });
  await stageText(page, '起始段落。').waitFor();
  result.slots = { stale: seen, duringReview: changed, competing, final: saved, last: await slotOnDisk(page, { index: 200 }) };
  assert.equal(result.slots.last.index, 200);
  step('Injected a failed read, retried, saved in slot 200 and loaded it from the last page. All nine empty slots were disabled.');

  await page.getByText('选项', { exact: true }).first().locator('..').click();
  const options = page.getByRole('region', { name: '选项', exact: true });
  await button(options, '系统').waitFor();
  const speed = options.getByRole('slider', { name: '自动播放速度' });
  const previous = Number(await speed.inputValue());
  await speed.press('ArrowRight');
  assert.equal(Number(await speed.inputValue()), previous + 1);
  await button(options, '全部').click();
  assert.equal(await button(options, '全部').getAttribute('aria-pressed'), 'true');
  await button(options, '已读').click();
  await snap(page, 'menu-system');
  await options.getByRole('combobox', { name: '语言' }).selectOption({ label: 'English' });
  await page.getByRole('combobox').selectOption({ label: '简体中文' });
  await button(options, '显示').click();
  const preview = options.getByRole('button', { name: '文本显示预览' });
  const display = options.getByRole('region', { name: '显示', exact: true });
  const screen = await display.boundingBox();
  const sample = await preview.boundingBox();
  assert(sample.y + sample.height <= screen.y + screen.height + 1, 'preview below the fold');
  await preview.press('Enter');
  // WebGAL groups terminal punctuation with the preceding character.
  await until(() => preview.evaluate(el => {
    const fills = [...el.querySelectorAll('[id="textBoxMain"] > div:last-child span[id] > span > span:first-of-type')];
    return fills.filter(node => node.getBoundingClientRect().width > 0 && getComputedStyle(node.closest('span[id]')).opacity === '1')
      .map(node => node.textContent).join('') === '当前字体与字号。点击重播。';
  }), 'display preview');
  await snap(page, 'menu-display');
  await button(options, '音频').click();
  assert.equal(await options.getByRole('slider').count(), 5);
  await snap(page, 'menu-sound');
  await button(options, '键位').click();
  await options.getByRole('region', { name: '玩家键位' }).waitFor();
  await snap(page, 'menu-keys');
  await button(options, '系统').click();
  assert.equal(Number(await speed.inputValue()), previous + 1);
  await button(options, '关于 WebGAL').click();
  await button(options, '返回').click();
  await button(options, '导出完整备份').waitFor();
  await choose('返回');
  await options.waitFor({ state: 'hidden' });
  await stageText(page, '起始段落。').waitFor();
  step('Changed speed and language, reviewed display, audio, keys and backup controls, and returned to the same line.');

  const fresh = await reopen();
  await fresh.locator('.html-body__title-enter').click({ timeout: 25000 });
  await fresh.getByText('读取存档', { exact: true }).first().locator('..').click();
  const restored = fresh.locator('#Load_content_page_20');
  await restored.getByText('起始段落。', { exact: true }).waitFor();
  assert.deepEqual(await slotOnDisk(fresh, { index: 200 }), result.slots.last);
  assert.deepEqual(await slotOnDisk(fresh, { index: 3 }), competing);
  await snap(fresh, 'menu-reopen-last');
  await restored.getByRole('button', { name: /^读档 200 / }).press('Enter');
  await stageText(fresh, '起始段落。').waitFor();
  await fresh.getByText('选项', { exact: true }).first().locator('..').click();
  const stored = fresh.getByRole('slider', { name: '自动播放速度' });
  assert.equal(Number(await stored.inputValue()), previous + 1);
  result.slots.reopened = { index: 200, page: 20, speed: previous + 1 };
  await button(fresh, '返回').click();
  await stageText(fresh, '起始段落。').waitFor();
  step('Restarted Player in the same isolated profile. Page 20, slot 200, the competing save and the exact playback speed survived.');
  await checkPlayerResets({ page: fresh, snap, step, button, result, until, stageText, slotOnDisk });
}

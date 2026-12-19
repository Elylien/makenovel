import assert from 'node:assert/strict';

// Three scopes intentionally reuse a variable name. Only the return values
// cross back into the parent. A replay at the wrong line changes the total.
export const callScenes = {
  'start.txt': [
    'setVar:hold=11 -local;',
    'say:CHECKPOINT_ROOT_{hold};',
    'callScene:outer.txt -amount={hold} -writeReturnTo=answer;',
    'say:CHECKPOINT_DONE_{hold}_{answer};',
    'end;', '',
  ],
  'outer.txt': [
    'setVar:hold=amount+10 -local;',
    'say:CHECKPOINT_OUTER_{hold};',
    'callScene:inner.txt -amount={hold} -writeReturnTo=subtotal;',
    'say:CHECKPOINT_BACK_{hold}_{subtotal};',
    'setVar:combined=hold+subtotal -local;',
    'return:combined;', '',
  ],
  'inner.txt': [
    'setVar:hold=amount+10 -local;',
    'say:CHECKPOINT_INNER_{hold};',
    'setVar:hold=hold+1 -local;',
    'say:CHECKPOINT_CHANGED_{hold};',
    'return:hold;', '',
  ],
};

async function readSlot(page, index) {
  return page.evaluate(async index => {
    const read = req => new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const db = await read(indexedDB.open('localforage'));
    try {
      const store = () => db.transaction('keyvaluepairs').objectStore('keyvaluepairs');
      const key = (await read(store().getAllKeys())).find(k => String(k).endsWith('-saves' + index));
      const record = await read(store().get(key));
      const bytes = new TextEncoder().encode(JSON.stringify(record));
      const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
      const { currentLocals, sceneStack } = record.sceneData;
      return {
        hash, hold: currentLocals.hold, amount: currentLocals.amount,
        frames: sceneStack.map(f => [f.locals.hold, f.writeReturnTo]),
      };
    } finally { db.close(); }
  }, index);
}

export async function checkNestedProgress({ page, launch, advance, marker, persisted, show, text, finish, step, screenshot }) {
  const next = id => advance(marker(id));
  const slots = () => page().locator('#Save_content_page_1 > div');
  const saveMenu = async () => {
    await text(/^(存档|Save)$/i).click();
    await slots().first().waitFor();
  };
  const leave = async () => {
    await page().mouse.click(80, 80, { button: 'right' });
    await slots().first().waitFor({ state: 'hidden' });
  };
  const store = async (index, id) => {
    await saveMenu();
    await slots().nth(index - 1).click();
    await persisted('-saves' + index, id);
    await slots().nth(index - 1).getByText('CHECKPOINT_' + id).first().waitFor();
    await leave();
    await show(id);
  };
  const recorded = async () => Promise.all([0, 1, 2].map(index => readSlot(page(), index)));
  const inner = [[11, 'answer'], [21, 'subtotal']];
  await launch('start', 'ROOT_11');
  await next('OUTER_21');
  await store(1, 'OUTER_21');
  await next('INNER_31');
  await text(/^(快速保存|快速存档|Quick Save)$/i).click();
  await persisted('-saves0', 'INNER_31');
  await next('CHANGED_32');
  await store(2, 'CHANGED_32');
  const before = await recorded();
  assert.deepEqual(before.map(({ hold, amount, frames }) => [hold, amount, frames]), [
    [31, 21, inner], [21, 11, [[11, 'answer']]], [32, 21, inner],
  ]);
  await finish();
  step('Saved outer and inner frames in two regular slots, plus a different inner quick save.');

  await launch('continue', 'CHANGED_32');
  await persisted('-saves-fast', 'CHANGED_32');
  assert.deepEqual((await readSlot(page(), '-fast')).frames, inner);
  await next('BACK_21_32');
  await saveMenu();
  await screenshot('two-slots');
  // Deny only the second manual slot, after its first successful write.
  await page().evaluate(() => {
    const original = IDBObjectStore.prototype.put;
    window.slotFailures = 0;
    IDBObjectStore.prototype.put = function (...args) {
      if (String(args[1]).endsWith('-saves2')) {
        window.slotFailures++;
        throw new DOMException('测试存档空间不足', 'QuotaExceededError');
      }
      return original.apply(this, args);
    };
  });
  await slots().nth(1).click();
  await text(/^(是|Yes)$/i).click();
  await page().waitForFunction(() => window.slotFailures > 0);
  const dismiss = page().getByRole('button', { name: '知道了', exact: true });
  await dismiss.waitFor();
  await screenshot('failed-overwrite');
  await dismiss.click();
  assert.equal(await page().evaluate(() => window.slotFailures), 1);
  assert.match(await slots().nth(1).innerText(), /CHECKPOINT_CHANGED_32/);
  assert.deepEqual(await recorded(), before);
  await leave();
  await next('DONE_11_53');
  await finish();
  step('Continue restored both parents. Quota failure on overwrite left all three manual records unchanged.');

  await launch('continue', 'DONE_11_53');
  await persisted('-saves-fast', 'DONE_11_53');
  assert.deepEqual((await readSlot(page(), '-fast')).frames, []);
  await text(/^(快速读档|Quick Load)$/i).click();
  await show('INNER_31');
  await next('CHANGED_32');
  await next('BACK_21_32');
  await next('DONE_11_53');
  await finish();
  step('After restart, quick load returned to the earlier inner line, then unwound both calls.');

  await launch('slot', 'OUTER_21', 1);
  await next('INNER_31');
  await next('CHANGED_32');
  await next('BACK_21_32');
  await next('DONE_11_53');
  await finish();
  await launch('slot', 'CHANGED_32', 2);
  await next('BACK_21_32');
  await next('DONE_11_53');
  assert.deepEqual(await recorded(), before);
  await screenshot('returned');
  await finish();
  step('Both regular slots reloaded separately after restart and reached the correct result without replaying an extra call.');
}

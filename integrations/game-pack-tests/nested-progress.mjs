import assert from 'node:assert/strict';

const branch = JSON.stringify({
  scope: '选择增量', context: '在内层计算返回值', clarify: '加一还是加二？',
  routes: [{ id: 'one', intent: '加一', target: 'one' }, { id: 'two', intent: '加二', target: 'two' }],
});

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
    // Neither caller's hold may leak into option visibility after loading.
    'choose:(hold==11)->隐藏路线:hidden|[hold==21]->尚未解锁:locked|加一:one|(amount==21)[hold==31]->加二:two -aiBranch=' + branch + ';',
    'label:one;',
    'setVar:hold=hold+1 -local;',
    'jumpLabel:joined;',
    'label:two;',
    'setVar:hold=hold+2 -local;',
    'label:joined;',
    'say:CHECKPOINT_CHANGED_{hold};',
    'return:hold;',
    'label:hidden;', 'label:locked;', 'say:CHECKPOINT_WRONG_SCOPE;', 'end;', '',
  ],
};

async function readSlot(page, index, raw = false) {
  return page.evaluate(async ({ index, raw }) => {
    const read = req => new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const db = await read(indexedDB.open('localforage'));
    try {
      const store = () => db.transaction('keyvaluepairs').objectStore('keyvaluepairs');
      const key = (await read(store().getAllKeys())).find(k => String(k).endsWith('-saves' + index));
      if (key === undefined) return undefined;
      const record = await read(store().get(key));
      if (raw) return record;
      const bytes = new TextEncoder().encode(JSON.stringify(record));
      const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
      const { currentLocals, sceneStack } = record.sceneData;
      return {
        hash, hold: currentLocals.hold, amount: currentLocals.amount,
        frames: sceneStack.map(f => [f.locals.hold, f.writeReturnTo]),
      };
    } finally { db.close(); }
  }, { index, raw });
}

export async function checkNestedProgress({ page, launch, advance, marker, persisted, show, text, finish, step, screenshot,
  openBranch, cancelBranchClose, backupTools, file }) {
  const next = id => advance(marker(id));
  const decide = async alternate => {
    const menu = await openBranch();
    const one = menu.getByText('加一', { exact: true });
    const two = menu.getByText('加二', { exact: true });
    await two.waitFor();
    assert(await one.isEnabled() && await two.isEnabled());
    if (alternate) {
      await cancelBranchClose();
      await screenshot('inner-choice');
    }
    await (alternate ? two : one).click();
    await show(alternate ? 'CHANGED_33' : 'CHANGED_32');
  };
  const slots = () => page().locator('#Save_content_page_1').getByRole('button');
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
  await decide(false);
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
  const confirm = page().getByRole('dialog', { name: '覆盖存档 2？', exact: true });
  const cancel = confirm.getByRole('button', { name: '取消', exact: true });
  await cancel.waitFor();
  assert(await cancel.evaluate(el => el === document.activeElement));
  assert.equal(await page().evaluate(() => window.slotFailures), 0);
  assert.deepEqual(await recorded(), before);
  await confirm.getByRole('button', { name: '覆盖', exact: true }).click();
  await confirm.waitFor({ state: 'hidden' });
  await page().waitForFunction(() => window.slotFailures > 0);
  const dismiss = page().getByRole('alert').getByRole('button', { name: '知道了', exact: true });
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
  await decide(true);
  assert.deepEqual(await recorded(), before);
  await finish();
  await launch('continue', 'CHANGED_33');
  const resumed = await readSlot(page(), '-fast');
  assert.deepEqual([resumed.hold, resumed.amount, resumed.frames], [33, 21, inner]);
  await next('BACK_21_33');
  await next('DONE_11_54');
  await finish();
  step('Quick load restored local option conditions. Returned from the close prompt, chose the other branch, restarted and returned 54.');

  await launch('slot', 'OUTER_21', 1);
  await next('INNER_31');
  await decide(false);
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

  // Roll back a real multi-record restore from the settings UI. The file
  // predates slot 3, so a successful import must both remove a slot and
  // replace the automatic checkpoint. Only this test profile is used.
  const { button, modal, download, commitAndContinue } = backupTools();
  await launch('settings');
  await persisted('-saves-fast', 'DONE_11_53');
  await download('导出完整备份', file);
  await finish();
  await launch('slot', 'CHANGED_32', 2);
  await store(3, 'CHANGED_32');
  const third = await readSlot(page(), 3);
  const thirdRecord = await readSlot(page(), 3, true);
  assert.deepEqual(third.frames, inner);
  await finish();

  async function review() {
    await launch('settings');
    await persisted('-saves-fast', 'CHANGED_32');
    assert.deepEqual(await readSlot(page(), 3), third);
    assert.deepEqual(await recorded(), before);
    const [picker] = await Promise.all([page().waitForEvent('filechooser'), button('从备份恢复此版本').click()]);
    await picker.setFiles(file);
    await modal('确认恢复当前版本').waitFor();
  }

  for (const fault of ['busy', 'abort']) {
    await review();
    const original = await snapshotEdition(page());
    if (fault === 'busy') {
      // Simulate a second game window retaining its own shared lease.
      await page().evaluate(namespace => new Promise((resolve, reject) => {
        navigator.locks.request('makenovel-player-storage:' + namespace, { mode: 'shared', ifAvailable: true }, lock => {
          if (!lock) throw new Error('Missing competing lease');
          return new Promise(release => { window.releaseLease = release; resolve(); });
        }).catch(reject);
      }), original.namespace);
    } else {
      await page().evaluate(interruptImport, original.namespace);
    }
    await button('保留副本并恢复').click();
    const stopped = modal('恢复已停止');
    await stopped.waitFor();
    const message = await stopped.getByRole('alert').innerText();
    if (fault === 'busy') {
      await page().evaluate(() => window.releaseLease());
      assert.match(message, /其他游戏窗口/);
    } else {
      assert.deepEqual(await page().evaluate(() => window.importEvents), ['add', 'delete', 'put', 'abort']);
      assert.match(message, /写入中止/);
    }
    assert.deepEqual(await snapshotEdition(page()), original);
    await screenshot('restore-' + fault);
    await finish();
    step(fault === 'busy'
      ? 'A second shared lock stopped restoration. All slots and local copies were unchanged.'
      : 'Aborted after the undo archive, slot removal and checkpoint requests succeeded. The full transaction rolled back.');
  }

  await review();
  await commitAndContinue('DONE_11_53');
  await launch('settings');
  assert.deepEqual(await recorded(), before);
  assert.equal(await readSlot(page(), 3), undefined);
  await button('本机副本').click();
  const prior = modal('本机副本').getByRole('listitem').filter({ hasText: '操作前' });
  await prior.getByText(/CHECKPOINT_CHANGED_32/).waitFor();
  await prior.getByRole('button', { name: '查看并恢复' }).click();
  await commitAndContinue('CHANGED_32');
  await launch('slot', 'CHANGED_32', 3);
  // The backup encoder sorts object keys. Compare the whole re-created
  // record by value, including the preview, command history and stack.
  assert.deepEqual(await readSlot(page(), 3, true), thirdRecord);
  assert.deepEqual(await recorded(), before);
  await next('BACK_21_32');
  await next('DONE_11_53');
  await finish();
  step('Retried the import, restored the pre-import copy and reloaded the third slot with both parents intact.');
}

async function snapshotEdition(page) {
  return page.evaluate(async () => {
    const request = req => new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const db = await request(indexedDB.open('localforage'));
    try {
      const store = db.transaction('keyvaluepairs').objectStore('keyvaluepairs');
      const [keys, values] = await Promise.all([request(store.getAllKeys()), request(store.getAll())]);
      const slots = keys.filter(key => String(key).endsWith('-saves3'));
      if (slots.length !== 1) throw new Error('Expected exactly one third slot');
      const namespace = slots[0].slice(0, -'-saves3'.length);
      const rows = keys.flatMap((key, i) => String(key).startsWith(namespace) || String(key).startsWith('makenovel-backup-v1:')
        ? [[key, values[i]]] : []);
      const bytes = new TextEncoder().encode(JSON.stringify(rows));
      return { namespace, hash: Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))) };
    } finally { db.close(); }
  });
}

function interruptImport(namespace) {
  const events = window.importEvents = [];
  const proto = IDBObjectStore.prototype;
  for (const name of ['add', 'delete', 'put']) {
    const original = proto[name];
    proto[name] = function (...args) {
      const key = name === 'delete' ? args[0] : args[1];
      const req = original.apply(this, args);
      if (name === 'add' ? String(key).startsWith('makenovel-backup-v1:')
        : key === namespace + (name === 'delete' ? '-saves3' : '-saves-fast')) {
        proto[name] = original;
        req.addEventListener('success', () => {
          events.push(name);
          if (name === 'put') {
            const tx = req.transaction;
            tx.addEventListener('abort', () => events.push('abort'), { once: true });
            tx.abort();
          }
        }, { once: true });
      }
      return req;
    };
  }
}

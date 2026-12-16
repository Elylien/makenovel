/** Run against isolated, real Windows binaries. Never use an author's project or player profile. */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { setTimeout as wait } from 'node:timers/promises';
import { REPO_ROOT, sealGame } from '../game-manifest/manifest.mjs';
import { reviewOfflineBranches } from '../game-manifest/offline-branches.mjs';
import { writePack } from '../game-manifest/pack-writer.mjs';

const [action, fixturePath, playerPath, gamePath] = process.argv.slice(2);
const base = path.join(REPO_ROOT, '.scratch', 'close-windows');
const branch = JSON.stringify({
  scope: '留在渡口或者离开', context: '雨停了', clarify: '要上船，还是等下一班？',
  routes: [{ id: 'stay', intent: '留下', target: 'stay' }, { id: 'leave', intent: '离开', target: 'leave' }],
});
const packName = '离岸.mnpkg';

async function prepare() {
  await fs.mkdir(base, { recursive: true });
  const dir = await fs.mkdtemp(path.join(base, 'story-'));
  const gameRoot = path.join(dir, 'story');
  await fs.mkdir(path.join(gameRoot, 'game/scene'), { recursive: true });
  await fs.mkdir(path.join(gameRoot, 'game/background'));
  await fs.copyFile(path.join(REPO_ROOT, 'desktop/tests/fixtures/display-p3.png'), path.join(gameRoot, 'game/background/船.png'));
  await fs.writeFile(path.join(gameRoot, 'game/config.txt'), [
    'Game_name:离岸;', 'Game_key:progress-fixture;', 'Title_img:船.png;', 'Description:退出与续玩测试;',
    'Default_Language:zh_CN;', 'Enable_Continue:true;', 'Enable_flowchart:false;', '',
  ].join('\n'));
  await fs.writeFile(path.join(gameRoot, 'game/scene/start.txt'), [
    '林:CHECKPOINT_A;', '林:CHECKPOINT_B;', 'setVar:trust=0;',
    'choose:(trust>1)->隐藏路线:hidden|[trust>1]->尚未解锁:locked|留下:stay|离开:leave -aiBranch=' + branch + ';',
    'label:stay;', '林:CHECKPOINT_C;', '林:还会有下一班船。;', 'end;',
    'label:leave;', '林:CHECKPOINT_D;', '林:下一站是哪里？;', 'end;',
    'label:hidden;', 'label:locked;', 'end;', '',
  ].join('\n'));
  const preflight = await reviewOfflineBranches(gameRoot);
  assert.equal(preflight.total, 1);
  assert.match(preflight.locations[0], /start\.txt 第 4 行/);
  await sealGame(gameRoot, { init: true, backupRoot: path.join(dir, 'backups') });
  const summary = await writePack({ gameRoot, output: path.join(dir, packName) });
  console.log(JSON.stringify({ dir, gameRoot, preflight, summary }, null, 2));
  return dir;
}

if (action === 'prepare') await prepare();
else if (action === 'player' && fixturePath && !playerPath) await run(await prepare(), fixturePath);
else if (action === 'run' && fixturePath && playerPath) await run(fixturePath, playerPath, gamePath);
else throw new Error('Expected: prepare | player <player-folder> | run <prepared-folder> <player-folder> [standalone-folder]');

async function run(fixturePath, playerPath, gamePath) {
  const require = createRequire(import.meta.url);
  const { _electron } = require(process.env.MAKENOVEL_PLAYWRIGHT_CORE || 'playwright-core');
  const dir = await fs.realpath(fixturePath);
  assert.equal(path.dirname(dir), await fs.realpath(base));
  const test = await fs.mkdtemp(path.join(dir, 'run-'));
  console.log(test);
  const result = { run: test, steps: [], errors: [], requests: [] };
  const env = { ...process.env, APPDATA: path.join(test, 'roaming'), LOCALAPPDATA: path.join(test, 'local') };
  for (const key of ['ELECTRON_RUN_AS_NODE', 'NODE_OPTIONS', 'MAKENOVEL_REPO_ROOT', 'MAKENOVEL_NODE_PATH']) delete env[key];
  for (const root of [env.APPDATA, env.LOCALAPPDATA]) await fs.mkdir(root);
  let app, page, win, host, packed;
  const step = name => { result.steps.push(host + ': ' + name); console.log(result.steps.at(-1)); };
  const text = regex => page.getByText(regex).first();
  const marker = id => page.locator('#FullScreenClick').locator('..').getByText('CHECKPOINT_' + id).first();
  const show = id => marker(id).waitFor({ state: 'visible' });
  async function launch(action, checkpoint) {
    const profile = path.join(test, host);
    const cwd = path.resolve(packed ? playerPath : gamePath);
    app = await _electron.launch({
      executablePath: path.join(cwd, packed ? 'MakeNovel Player.exe' : 'WebGAL.exe'), cwd, env,
      args: ['--user-data-dir=' + profile, '--proxy-server=http://127.0.0.1:9', ...(packed ? [path.join(dir, packName)] : [])],
      timeout: 45000,
    });
    assert.equal(await app.evaluate(({ app }) => app.getPath('userData')), profile);
    const first = await app.firstWindow();
    page = packed ? app.windows().find(w => w !== first) || await app.waitForEvent('window', { timeout: 18000 }) : first;
    win = await app.browserWindow(page);
    page.setDefaultTimeout(12000);
    page.on('pageerror', error => result.errors.push(host + ': ' + error.message));
    page.on('request', request => {
      if (/^https?:/.test(request.url())) result.requests.push(host + ': ' + new URL(request.url()).origin);
    });
    await app.evaluate(({ dialog }) => {
      globalThis.decisions = [];
      dialog.showMessageBox = async (_, options) => {
        globalThis.decisions.push(options);
        return new Promise(resolve => { globalThis.answer = response => resolve({ response }); });
      };
    });
    await page.waitForFunction(() => typeof window.__makenovelFlushPlayerProgress === 'function');
    assert.equal(new URL(page.url()).protocol, packed ? 'mnplay:' : 'file:');
    await page.locator('.html-body__title-enter').click();
    await text(/^(开始游戏|Start Game)$/i).locator('..').waitFor();
    if (action === 'slot') {
      await text(/^(读取存档|Load Game)$/i).locator('..').click();
      const slot = page.locator('#Load_content_page_1 > div').first();
      await slot.getByText(/CHECKPOINT_A/).first().waitFor();
      await slot.click();
    } else {
      const button = text(action === 'start' ? /^(开始游戏|Start Game)$/i : /^(继续游戏|Continue)$/i).locator('..');
      if (action === 'continue') {
        assert.equal(await page.getByRole('button', { name: /^(继续游戏|Continue)$/i }).getAttribute('aria-disabled'), 'false');
      }
      await button.click();
    }
    await show(checkpoint);
  }

  async function advance(target) {
    for (let i = 0; i < 4; ++i) {
      await page.locator('#FullScreenClick').click({ position: { x: 300, y: 270 } });
      if (await target.waitFor({ timeout: 650 }).then(() => true, () => false)) return;
    }
    await target.waitFor();
  }

  async function persisted(suffix, id) {
    await page.waitForFunction(async ({ suffix, id }) => {
      const read = request => new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const db = await read(indexedDB.open('localforage'));
      try {
        if (!db.objectStoreNames.contains('keyvaluepairs')) return false;
        const store = () => db.transaction('keyvaluepairs').objectStore('keyvaluepairs');
        const key = (await read(store().getAllKeys())).find(value => String(value).endsWith(suffix));
        if (!key) return false;
        return (await read(store().get(key)))?.nowStageState?.showText?.includes('CHECKPOINT_' + id);
      } finally { db.close(); }
    }, { suffix, id }, { timeout: 8000, polling: 100 });
  }

  // Fail only the real automatic checkpoint write, before IndexedDB can replace the old record.
  async function quota(fail) {
    await page.evaluate(fail => {
      const store = IDBObjectStore.prototype;
      window.originalPut ??= store.put;
      store.put = fail ? function(value, key) {
        if (String(key).endsWith('-saves-fast')) throw new DOMException('fixture full', 'QuotaExceededError');
        return window.originalPut.apply(this, arguments);
      } : window.originalPut;
    }, fail);
  }

  async function closeWindow(duplicate = false) {
    await win.evaluate((w, twice) => {
      setTimeout(() => {
        if (!w.isDestroyed()) w.close();
        if (twice && !w.isDestroyed()) w.close();
      }, 0);
    }, duplicate);
  }

  async function prompt(count, detail, duplicate = false) {
    await closeWindow(duplicate);
    const until = Date.now() + 22000;
    let dialogs = [];
    while (Date.now() < until && dialogs.length < count) {
      await wait(90);
      dialogs = await app.evaluate(() => globalThis.decisions);
    }
    assert.equal(dialogs.length, count, JSON.stringify(dialogs));
    const box = dialogs.at(-1);
    assert.equal(box.cancelId, 0);
    assert.equal(box.defaultId, 0);
    assert.match(box.detail, detail);
    assert.match(box.buttons[0], /返回游戏/);
    assert.match(box.buttons[2], /仍然/);
    assert.equal(page.isClosed(), false);
    return box;
  }

  const answer = response => app.evaluate((_, response) => globalThis.answer(response), response);
  async function finish(operation = () => closeWindow()) {
    const gone = (packed ? page : app).waitForEvent('close', { timeout: 25000 });
    await operation();
    await gone;
    if (packed) {
      await app.firstWindow().then(shelf => shelf.locator('#pick').waitFor());
      await app.close();
    }
    app = undefined;
  }

  async function exercise() {
    await launch('start', 'A');
    const opening = app.waitForEvent('window', { timeout: 10000 });
    await win.evaluate(w => {
      w.focus();
      for (const type of ['keyDown', 'keyUp']) w.webContents.sendInputEvent({ type, keyCode: 'F1' });
    });
    const help = await opening;
    await help.waitForURL(url => url.protocol === 'file:' && url.searchParams.get('host') === host);
    await help.locator('main').waitFor();
    assert.equal(await help.evaluate(() => !!(window.require || window.shelf || window.makenovelDesktop || window.electronFuncs)), false);
    const closed = help.waitForEvent('close');
    await (await app.browserWindow(help)).evaluate(w => {
      w.focus();
      for (const type of ['keyDown', 'keyUp']) w.webContents.sendInputEvent({ type, keyCode: 'W', modifiers: ['control'] });
    });
    await closed;
    await show('A');
    step('F1 opens local help without access to the game bridge; Ctrl+W returns to A');
    await text(/^(快速保存|快速存档|Quick Save)$/i).click();
    await persisted('-saves0', 'A');
    await text(/^(存档|Save)$/i).click();
    await page.locator('#Save_content_page_1 > div').first().click();
    await persisted('-saves1', 'A');
    await finish();
    step('manual quick and regular slot 1 saved at A, normal close');

    await launch('continue', 'A');
    await persisted('-saves-fast', 'A');
    await quota(true);
    await advance(marker('B'));
    await prompt(1, /空间不足/, true);
    await answer(0);
    await show('B');
    await persisted('-saves-fast', 'A');
    await prompt(2, /空间不足/);
    await finish(() => answer(2));
    step('failed B, duplicate close, return, explicit discard');

    await launch('continue', 'A');
    await quota(true);
    await advance(marker('B'));
    await prompt(1, /空间不足/);
    await quota(false);
    await finish(() => answer(1));
    await launch('continue', 'B');
    await persisted('-saves0', 'A');
    await persisted('-saves1', 'A');
    step('retry after quota restored, restarted at B, both manual slots remain A');
    await advance(page.locator('#chooseContainer button').first());
    const branchUI = page.locator('#chooseContainer');
    assert.equal(await branchUI.getByText('隐藏路线', { exact: true }).count(), 0);
    assert.ok(await branchUI.getByText('尚未解锁', { exact: true }).isDisabled());
    if (packed) {
      assert.match(await branchUI.innerText(), /离线游玩/);
      assert.doesNotMatch(await branchUI.textContent(), /密钥|测试连接|自由表达|接口地址/);
      assert.equal(await branchUI.locator('textarea,input').count(), 0);
    } else {
      await branchUI.locator('textarea').waitFor();
      assert.match(await branchUI.textContent(), /测试连接/);
    }
    await page.screenshot({ path: path.join(test, host + '-branch.png') });
    await prompt(1, /演出|选择/);
    await answer(0);
    await branchUI.getByText('留下', { exact: true }).click();
    await show('C');
    await finish();
    await launch('continue', 'C');
    await text(/^(快速读档|Quick Load)$/i).click();
    await show('A');
    await finish();
    await launch('slot', 'A');
    await page.evaluate(() => {
      const save = window.__makenovelFlushPlayerProgress;
      window.__makenovelFlushPlayerProgress = id => {
        window.pendingCount = (window.pendingCount || 0) + 1;
        return new Promise(resolve => { window.releaseReply = () => resolve(save(id)); });
      };
    });
    const waiting = await prompt(1, /仍在等待/, true);
    assert.equal(waiting.buttons[1], '继续等待');
    await answer(1);
    assert.equal(await page.evaluate(() => window.pendingCount), 1);
    await finish(() => page.evaluate(() => { window.releaseReply(); }));
    step('native deadline offered to wait, then used one delayed receipt');
    await launch('continue', 'A');
    await finish();
    step('branch close blocked, return and fixed route C, title Continue C, quick and regular load A');
  }

  try {
    for (const mode of gamePath ? ['player', 'standalone'] : ['player']) {
      host = mode;
      packed = host === 'player';
      await exercise();
    }
    assert.deepEqual(result.requests, []);
    assert.deepEqual(result.errors, []);
    result.verified = true;
    result.passed = true;
  } catch (error) {
    result.error = error.stack;
    if (app) result.windows = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()
      .map(w => ({ title: w.getTitle(), location: w.webContents.getURL() }))).catch(() => []);
    if (page && !page.isClosed()) {
      result.visible = (await page.locator('body').innerText({ timeout: 2000 }).catch(() => '')).slice(0, 900);
      await page.screenshot({ path: path.join(test, 'failure.png'), timeout: 3000 }).catch(() => {});
    }
    throw error;
  } finally {
    if (app) await app.evaluate(({ app }) => { setTimeout(() => app.exit(0), 0); }).catch(() => {});
    await fs.writeFile(path.join(test, 'result.json'), JSON.stringify(result, null, 2) + '\n');
  }
}

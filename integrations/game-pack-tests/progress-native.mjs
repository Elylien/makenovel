/** Run against isolated, real Windows binaries. Never use an author's project or player profile. */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { setTimeout as wait } from 'node:timers/promises';
import { REPO_ROOT, sealGame } from '../game-manifest/manifest.mjs';
import { reviewOfflineBranches } from '../game-manifest/offline-branches.mjs';
import { writePack } from '../game-manifest/pack-writer.mjs';
import { callScenes, checkNestedProgress } from './nested-progress.mjs';
import { createFavoritesFixture, checkFavoriteProgress } from './favorite-progress.mjs';
import { stageText } from './stage-text.mjs';
import { captureEvidence, enterTitleMenu, waitForSavedLine } from './browser-state.mjs';
import { checkTestExport, exportTestGame } from './export-fixture.mjs';

const args = process.argv.slice(2);
const nested = args.at(-1) === '--calls';
const favorites = args.at(-1) === '--favorites';
if (nested || favorites) args.pop();
const withExport = args.at(-1) === '--export';
if (withExport) args.pop();
const [action, fixturePath, playerPath, gamePath, ...extra] = args;
if (extra.length || (withExport && action !== 'player')) throw new Error('Unexpected arguments');
const base = path.join(REPO_ROOT, '.scratch', 'close-windows');
const branch = JSON.stringify({
  scope: '留在渡口或者离开', context: '雨停了', clarify: '要上船，还是等下一班？',
  routes: [{ id: 'stay', intent: '留下', target: 'stay' }, { id: 'leave', intent: '离开', target: 'leave' }],
});
const name = nested ? '场景调用' : favorites ? '收藏测试' : '离岸';
const scenario = nested ? 'calls' : favorites ? 'favorites' : 'progress';
const prefix = scenario === 'progress' ? 'story' : scenario;
const packName = name + '.mnpkg';

async function prepare() {
  await fs.mkdir(base, { recursive: true });
  const dir = await fs.mkdtemp(path.join(base, prefix + '-'));
  const gameRoot = path.join(dir, 'story');
  await fs.mkdir(path.join(gameRoot, 'game/scene'), { recursive: true });
  await fs.mkdir(path.join(gameRoot, 'game/background'));
  await fs.copyFile(path.join(REPO_ROOT, 'desktop/tests/fixtures/display-p3.png'), path.join(gameRoot, 'game/background/船.png'));
  await fs.writeFile(path.join(gameRoot, 'game/config.txt'), [
    `Game_name:${name};`, `Game_key:${scenario}-fixture;`,
    'Title_img:船.png;', 'Description:退出与续玩测试;',
    'Default_Language:zh_CN;', 'Enable_Continue:true;', 'Enable_flowchart:false;', '',
  ].join('\n'));
  const scenes = nested ? callScenes : favorites ? await createFavoritesFixture(gameRoot) : { 'start.txt': [
    '林:CHECKPOINT_A;', '林:CHECKPOINT_B;', 'setVar:trust=0;',
    'choose:(trust>1)->隐藏路线:hidden|[trust>1]->尚未解锁:locked|留下:stay|离开:leave -aiBranch=' + branch + ';',
    'label:stay;', '林:CHECKPOINT_C;', '林:还会有下一班船。;', 'end;',
    'label:leave;', '林:CHECKPOINT_D;', '林:下一站是哪里？;', 'end;',
    'label:hidden;', 'label:locked;', 'end;', '',
  ] };
  for (const [name, lines] of Object.entries(scenes)) {
    await fs.writeFile(path.join(gameRoot, 'game/scene', name), lines.join('\n'));
  }
  const preflight = await reviewOfflineBranches(gameRoot);
  assert.equal(preflight.total, favorites ? 0 : 1);
  if (scenario === 'progress') assert.match(preflight.locations[0], /start\.txt 第 4 行/);
  if (nested) {
    assert.equal(preflight.uncertain, 1);
    assert.match(preflight.locations[0], /inner\.txt 第 3 行.*固定可选 1.*条件或路径待试玩 3/);
  }
  await sealGame(gameRoot, { init: true, backupRoot: path.join(dir, 'backups') });
  const summary = await writePack({ gameRoot, output: path.join(dir, packName) });
  console.log(JSON.stringify({ dir, gameRoot, preflight, summary }, null, 2));
  return dir;
}

if (action === 'prepare' && !fixturePath) await prepare();
else if (action === 'player' && fixturePath && !playerPath) {
  const dir = await prepare();
  const output = withExport ? await exportTestGame(path.join(dir, 'story'),
    'MakeNovel ' + scenario + ' regression') : undefined;
  await run(dir, fixturePath, output);
} else if (action === 'run' && fixturePath && playerPath) {
  if (gamePath) await checkTestExport(path.join(fixturePath, 'story'), gamePath);
  await run(fixturePath, playerPath, gamePath);
} else throw new Error('Expected prepare | player <player-folder> [--export] | run <prepared-folder> <player-folder> [standalone-folder], optionally followed by --calls or --favorites');

async function run(fixturePath, playerPath, gamePath) {
  const require = createRequire(import.meta.url);
  const { _electron } = require(process.env.MAKENOVEL_PLAYWRIGHT_CORE || 'playwright-core');
  const dir = await fs.realpath(fixturePath);
  assert.equal(path.dirname(dir), await fs.realpath(base));
  assert(path.basename(dir).startsWith(prefix + '-'), 'Expected the matching fixture type');
  const test = await fs.mkdtemp(path.join(dir, 'run-'));
  console.log(test);
  const result = { run: test, scenario, steps: [], errors: [], requests: [], hosts: [] };
  const env = { ...process.env, APPDATA: path.join(test, 'roaming'), LOCALAPPDATA: path.join(test, 'local') };
  for (const key of Object.keys(env)) {
    if (/^(ELECTRON_RUN_AS_NODE|NODE_OPTIONS|NODE_PATH|MAKENOVEL_.+|SteamAppId|SteamGameId|SteamOverlayGameId)$/i.test(key)) {
      delete env[key];
    }
  }
  for (const root of [env.APPDATA, env.LOCALAPPDATA]) await fs.mkdir(root);
  let app, page, win, host, packed;
  const step = name => { result.steps.push(host + ': ' + name); console.log(result.steps.at(-1)); };
  const text = regex => page.getByText(regex).first();
  const marker = id => stageText(page, 'CHECKPOINT_' + id);
  const show = id => marker(id).waitFor();
  const screenshot = name => captureEvidence(page, { path: path.join(test, host + '-' + name + '.png') }, result, win);
  async function launch(action, checkpoint, position = 1) {
    const profile = path.join(test, host);
    const cwd = path.resolve(packed ? playerPath : gamePath);
    app = await _electron.launch({
      executablePath: path.join(cwd, packed ? 'MakeNovel Player.exe' : 'WebGAL.exe'), cwd, env,
      args: ['--user-data-dir=' + profile, '--proxy-server=http://127.0.0.1:9', ...(favorites ? ['--mute-audio'] : []),
        ...(packed ? [path.join(dir, packName)] : [])],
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
    await enterTitleMenu(page);
    if (action === 'title') return;
    if (action === 'settings') {
      if (!packed && !result.graphics) {
        result.graphics = await app.evaluate(({ app }) => ({
          inProcess: app.commandLine.hasSwitch('in-process-gpu'),
          disabled: app.commandLine.hasSwitch('disable-gpu'),
          gpuProcess: app.getAppMetrics().some(item => item.type === 'GPU'),
          compositing: app.getGPUFeatureStatus().gpu_compositing,
          webgl: app.getGPUFeatureStatus().webgl,
        }));
        // All --export fixtures are ordinary games with no Steam launch or
        // graphics override. Record actual device capabilities separately.
        if (withExport) {
          assert.equal(result.graphics.inProcess, false);
          assert.equal(result.graphics.disabled, false);
        }
      }
      await text(/^(游戏选项|Options)$/i).locator('..').click();
      await page.getByRole('button', { name: '本机副本', exact: true }).waitFor();
      return;
    }
    if (action === 'slot') {
      await text(/^(读取存档|Load Game)$/i).locator('..').click();
      const slot = page.locator('#Load_content_page_1 > div').nth(position - 1);
      await slot.getByText('CHECKPOINT_' + checkpoint).first().waitFor();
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
    await waitForSavedLine(page, suffix, 'CHECKPOINT_' + id);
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
  async function openBranch() {
    const menu = page.locator('#chooseContainer');
    await advance(menu.locator('button').first());
    assert.equal(await menu.getByText('隐藏路线', { exact: true }).count(), 0);
    assert(await menu.getByText('尚未解锁', { exact: true }).isDisabled());
    if (packed) {
      assert.match(await menu.innerText(), /离线游玩/);
      assert.doesNotMatch(await menu.textContent(), /密钥|测试连接|自由表达|接口地址/);
      assert.equal(await menu.locator('textarea,input').count(), 0);
    } else {
      await menu.locator('textarea').waitFor();
      assert.match(await menu.textContent(), /测试连接/);
    }
    return menu;
  }
  async function cancelBranchClose() {
    await prompt(1, /演出|选择/);
    await answer(0);
  }
  async function finish(operation = () => closeWindow()) {
    // An empty window list does not prove the standalone process exited.
    // Keep the individual signals in the run report, including on a timeout.
    const started = Date.now();
    const timing = { host };
    (result.closes ??= []).push(timing);
    page.once('close', () => { timing.windowMs = Date.now() - started; });
    if (!packed) {
      app.process().once('exit', (code, signal) => {
        Object.assign(timing, { exitMs: Date.now() - started, code, signal });
      });
    }
    await Promise.all([(packed ? page : app).waitForEvent('close', { timeout: 25000 }), operation()]);
    timing.confirmedMs = Date.now() - started;
    if (packed) {
      await app.firstWindow().then(shelf => shelf.locator('#pick').waitFor());
      await app.close();
    } else {
      assert.equal(timing.code, 0, 'Standalone process did not exit normally');
      assert.equal(timing.signal, null);
    }
    app = undefined;
  }

  // Exit only the process this test launched with its own disposable profile.
  // Skip the normal close request to distinguish interrupted from saved work.
  async function exitWithoutClose() {
    assert.equal(await app.evaluate(({ app }) => app.getPath('userData')), path.join(test, host));
    await Promise.all([
      app.waitForEvent('close', { timeout: 25000 }),
      app.evaluate(({ app }) => { setTimeout(() => app.exit(0), 20); }),
    ]);
    assert(page.isClosed());
    app = undefined;
  }

  function backupTools() {
    const button = name => page.getByRole('button', { name, exact: true });
    const modal = name => page.getByRole('dialog', { name, exact: true });
    async function download(label, filename, root = page) {
      await win.evaluate((w, file) => {
        w.latestDownload = '';
        w.webContents.session.once('will-download', (event, item) => {
          if (!file) {
            event.preventDefault();
            w.latestDownload = 'cancelled';
            return;
          }
          item.setSavePath(file);
          item.once('done', (_, state) => { w.latestDownload = state; });
        });
      }, filename || '');
      await root.getByRole('button', { name: label, exact: true }).click();
      for (let i = 0; i < 100 && !await win.evaluate(w => w.latestDownload); i++) await wait(100);
      assert.equal(await win.evaluate(w => w.latestDownload), filename ? 'completed' : 'cancelled');
    }

    async function commitAndContinue(id, { cancelDownload = false, checkClose = false } = {}) {
      await modal('确认恢复当前版本').waitFor();
      if (checkClose) {
        // Hold just the first manifest read *after* confirmation. The native
        // title window must already be protected before the DB transaction.
        await page.evaluate(() => {
          const fetch = window.fetch;
          window.fetch = async (...args) => {
            if (String(args[0]).endsWith('/game/makenovel-manifest.json')) {
              window.fetch = fetch;
              await new Promise(resolve => { window.resumeVerification = resolve; });
            }
            return fetch.apply(window, args);
          };
        });
      }
      await button('保留副本并恢复').click();
      if (checkClose) {
        await page.waitForFunction(() => typeof window.resumeVerification === 'function');
        assert.deepEqual(await page.evaluate(() => window.__makenovelFlushPlayerProgress()), { status: 'blocked', reason: 'import' });
        await prompt(1, /正在恢复备份/);
        await answer(0);
        await page.evaluate(() => window.resumeVerification());
        step('Closing from title during final restore verification was blocked. Returned to the same pending import.');
      }
      await modal('备份恢复完成').waitFor();
      if (cancelDownload) {
        await download('下载恢复前备份');
        await modal('备份恢复完成').getByText(/已请求下载/).waitFor();
      }
      await Promise.all([
        page.waitForEvent('domcontentloaded'),
        modal('备份恢复完成').getByRole('button', { name: '重新启动游戏', exact: true }).click(),
      ]);
      await enterTitleMenu(page);
      await text(/^(继续游戏|Continue)$/i).locator('..').click();
      await show(id);
      await finish();
    }

    return { button, modal, screenshot, download, commitAndContinue };
  }

  async function restoreCopies() {
    const { button, modal, screenshot, download, commitAndContinue } = backupTools();
    const fileA = path.join(test, host + '-original.json');
    const fileB = path.join(test, host + '-copy.json');
    await launch('settings');
    await download('导出完整备份', fileA);
    await finish();
    await launch('continue', 'A');
    await advance(marker('B'));
    await finish();
    await launch('settings');
    await persisted('-saves-fast', 'B');
    const [dialog] = await Promise.all([page.waitForEvent('filechooser'), button('从备份恢复此版本').click()]);
    await dialog.setFiles(fileA);
    await commitAndContinue('A', { cancelDownload: true, checkClose: true });

    // Real process restart. The receipt in JS memory and the cancelled download are both gone.
    await launch('settings');
    await persisted('-saves-fast', 'A');
    await button('本机副本').click();
    await modal('本机副本').waitFor();
    const prior = modal('本机副本').getByRole('listitem').filter({ hasText: '操作前' });
    await prior.getByText(/CHECKPOINT_B/).waitFor();
    await screenshot('local-copies');
    await prior.getByRole('button', { name: '查看并恢复' }).click();
    await modal('确认恢复当前版本').waitFor();
    await screenshot('review-copy');
    await button('取消').click();
    await modal('本机副本').waitFor();
    await persisted('-saves-fast', 'A');
    await download('导出', fileB, prior);
    const copy = JSON.parse(await fs.readFile(fileB, 'utf8')).payload;
    const auto = copy.records.find(record => record.key.endsWith('-saves-fast'));
    assert.match(JSON.stringify(auto.value), /CHECKPOINT_B/);
    assert.deepEqual(copy.preserved, []);
    await prior.getByRole('button', { name: '查看并恢复' }).click();
    await commitAndContinue('B');
    await launch('continue', 'B');
    await finish();
    step('A to B, import A, cancel download, restart, review B, cancel, export verified B, recover B twice across restarts');

    // In this isolated profile only, leave one damaged historical copy on
    // disk. A complete export must fail, while the explicit edition still
    // round-trips. Neither operation is allowed to delete the damaged key.
    await launch('settings');
    const current = path.join(test, host + '-edition.json');
    const reference = path.join(test, host + '-complete.json');
    await download('导出完整备份', reference);
    const full = JSON.parse(await fs.readFile(reference, 'utf8')).payload;
    assert(full.preserved.length > 0);
    const damaged = await page.evaluate(async projectId => {
      const key = 'makenovel-backup-v1:' + projectId + ':' + crypto.randomUUID();
      const db = await new Promise((resolve, reject) => {
        const req = indexedDB.open('localforage');
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      try {
        await new Promise((resolve, reject) => {
          const tx = db.transaction('keyvaluepairs', 'readwrite');
          tx.oncomplete = resolve;
          tx.onabort = () => reject(tx.error);
          tx.objectStore('keyvaluepairs').add({ damaged: true }, key);
        });
      } finally { db.close(); }
      return key;
    }, full.scope.projectId);
    await button('导出完整备份').click();
    await page.getByText(/完整备份未完成/).waitFor();
    await page.getByRole('alert').getByText(/副本身份无效/).waitFor();
    await button('知道了').click();
    await download('仅导出当前版本', current);
    const edition = JSON.parse(await fs.readFile(current, 'utf8')).payload;
    assert.deepEqual(edition.records, full.records);
    assert.deepEqual(edition.preserved, []);
    assert.equal(edition.schemaVersion, 1);
    await screenshot('edition');
    const [picker] = await Promise.all([page.waitForEvent('filechooser'), button('从备份恢复此版本').click()]);
    await picker.setFiles(current);
    await commitAndContinue('B');
    // A quick close during the settings transition could leave WebGAL.exe
    // running after the window vanished. Reopen the same profile immediately.
    const attempts = packed ? 1 : 4;
    for (let attempt = 0; attempt < attempts; attempt++) {
      await launch('settings');
      assert.deepEqual(await page.evaluate(key => new Promise((resolve, reject) => {
        const request = indexedDB.open('localforage');
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const tx = db.transaction('keyvaluepairs');
          const read = tx.objectStore('keyvaluepairs').get(key);
          tx.oncomplete = () => resolve(read.result);
          tx.onabort = () => reject(tx.error);
          db.close();
        };
      }), damaged), { damaged: true });
      await finish();
    }
    if (!packed) step('Four rapid settings closes exited normally with the damaged history intact.');
    await launch('continue', 'B');
    await persisted('-saves-fast', 'B');
    await finish();
    step('Retained damaged history, refused a complete export, restored only this edition and continued at B after restart.');
  }

  async function checkCloseAtTitle() {
    const returnToTitle = async () => {
      await text(/^标题$/).locator('..').click();
      await page.getByRole('button', { name: '是', exact: true }).click();
      await page.getByRole('button', { name: '继续游戏', exact: true }).waitFor();
    };
    const checkRestart = async () => {
      await launch('continue', 'B');
      await persisted('-saves-fast', 'B');
      await persisted('-saves0', 'A');
      await persisted('-saves1', 'A');
      await text(/^(快速读档|Quick Load)$/i).click();
      await show('A');
      await finish();
    };

    await launch('continue', 'A');
    await persisted('-saves-fast', 'A');
    // Only delay the manifest response. Leave the native close handler,
    // validation, storage writes and the engine's receipt in place.
    await page.evaluate(() => {
      const fetchFile = window.fetch;
      const pause = new Promise(resolve => { window.resumeValidation = resolve; });
      window.fetch = async (...args) => {
        if (String(args[0]).endsWith('/game/makenovel-manifest.json')) {
          window.waitingForManifest = true;
          await pause;
        }
        return fetchFile(...args);
      };
      const flush = window.__makenovelFlushPlayerProgress;
      window.closeAttempts = 0;
      window.__makenovelFlushPlayerProgress = id => {
        window.closeAttempts++;
        return flush(id);
      };
    });
    await advance(marker('B'));
    await returnToTitle();
    await page.waitForFunction(() => window.waitingForManifest);
    await page.locator('[aria-busy="true"]').filter({ hasText: '继续游戏' }).first().waitFor();
    await finish(async () => {
      await closeWindow(true);
      await page.waitForFunction(() => window.closeAttempts > 0);
      assert.equal(await win.evaluate(w => !w.isDestroyed() && !w.isEnabled()), true);
      assert.equal(await page.evaluate(() => window.closeAttempts), 1);
      await persisted('-saves-fast', 'A');
      await page.evaluate(() => window.resumeValidation());
    });
    await checkRestart();
    step('Closed twice during the return to title, waited for one real save and resumed B with both manual slots at A.');

    await launch('continue', 'A');
    await quota(true);
    await advance(marker('B'));
    await returnToTitle();
    const warning = page.getByRole('alert').filter({ hasText: '续玩点未保存' });
    await warning.waitFor();
    await prompt(1, /空间不足/);
    await answer(0);
    await warning.waitFor();
    await persisted('-saves-fast', 'A');
    const retry = await prompt(2, /空间不足/);
    assert.equal(retry.buttons[1], '重试保存');
    await quota(false);
    await finish(() => answer(1));
    await checkRestart();
    step('Returned to title after a failed close, kept A, retried from the native prompt and recovered B on restart.');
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
    const branchUI = await openBranch();
    await screenshot('branch');
    await cancelBranchClose();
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
      if (favorites) {
        await checkFavoriteProgress({
          page: () => page, launch, advance, marker, text, finish, closeWindow, exitWithoutClose, step, backupTools,
          file: path.join(test, host + '-favorites.json'),
        });
      } else if (nested) {
        await checkNestedProgress({
          page: () => page, launch, advance, marker, persisted, show, text, finish, step,
          screenshot, openBranch, cancelBranchClose, backupTools, file: path.join(test, host + '-nested.json'),
        });
      } else {
        await exercise();
        await checkCloseAtTitle();
        await restoreCopies();
      }
      result.hosts.push(mode);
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

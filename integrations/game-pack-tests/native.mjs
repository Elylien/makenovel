/** Windows window regression: uses real programs, isolated data and injected native dialog answers. */
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { setTimeout as wait } from 'node:timers/promises';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { REPO_ROOT, sealGame } from '../game-manifest/manifest.mjs';
import { writePack } from '../game-manifest/pack-writer.mjs';
import { verifyPack } from '../game-manifest/pack-reader.mjs';

const [playerDirectory, studioDirectory] = process.argv.slice(2);
if (!playerDirectory) throw new Error('Expected: native.mjs <player-directory> [studio-directory]');
const require = createRequire(import.meta.url);
const { _electron } = require(process.env.MAKENOVEL_PLAYWRIGHT_CORE || 'playwright-core');
const parent = path.join(REPO_ROOT, '.scratch/game-pack-windows');
await fs.mkdir(parent, { recursive: true });
const run = await fs.mkdtemp(path.join(parent, 'run-'));
const env = { ...process.env, APPDATA: path.join(run, 'roaming'), LOCALAPPDATA: path.join(run, 'local') };
for (const key of ['ELECTRON_RUN_AS_NODE', 'NODE_OPTIONS', 'MAKENOVEL_REPO_ROOT', 'MAKENOVEL_NODE_PATH']) delete env[key];
for (const dir of [env.APPDATA, env.LOCALAPPDATA]) await fs.mkdir(dir);
const profile = path.join(run, 'profile');
const author = path.join(run, 'author');
const gameName = '海岸100%';
const gameRoot = path.join(author, 'games', gameName);
const backupRoot = path.join(run, 'backups');
const delivery = path.join(run, 'delivery');
const scene = path.join(gameRoot, 'game/scene/start.txt');
const result = { run, steps: [], errors: [] };
let app, shelf, page;
const step = name => { result.steps.push(name); console.log(name); };
console.log(run);

async function makeFixture() {
  await fs.mkdir(delivery);
  await fs.mkdir(path.dirname(scene), { recursive: true });
  await fs.mkdir(path.join(gameRoot, 'game/background'));
  await fs.copyFile(path.join(REPO_ROOT, 'desktop/tests/fixtures/display-p3.png'), path.join(gameRoot, 'game/background/海#岸100%.png'));
  await fs.writeFile(path.join(gameRoot, 'game/config.txt'), [
    'Game_name:海岸来信;', 'Game_key:game-pack-test;', 'Title_img:海#岸100%.png;', 'Description:重返灯塔;',
    'Default_Language:zh_CN;', 'Enable_Continue:true;', 'Enable_flowchart:false;', '',
  ].join('\n'));
  // Deliberately no custom CSS, animation table or template.
  await fs.writeFile(scene, [
    'setVar:score=1;', 'setVar:score=score+2;', 'jumpLabel:ready -when=score==3;', '林:WRONG_ROUTE;', 'label:ready;',
    '林:CHECKPOINT_A;', '林:CHECKPOINT_B;', '林:CHECKPOINT_C;', '林:CHECKPOINT_D;', 'end;', '',
  ].join('\n'));
  await fs.writeFile(path.join(gameRoot, 'makenovel-figure-layouts.json'), 'author-only');
}

async function exportFromStudio(root) {
  const foreign = path.join(run, 'other-library/other-project/game');
  const forbidden = path.join(foreign, 'scene');
  await fs.mkdir(forbidden, { recursive: true });
  await fs.writeFile(path.join(foreign, 'config.txt'), 'Game_key:another;\n');
  const port = process.env.MAKENOVEL_TEST_PORT || '4868';
  const studio = await _electron.launch({ executablePath: path.join(root, 'MakeNovel.exe'), cwd: root, timeout: 60000,
    env: { ...env, MAKENOVEL_DESKTOP_DATA: path.join(run, 'studio'), MAKENOVEL_AUTHOR_DATA: author, MAKENOVEL_DESKTOP_PORT: port } });
  try {
    const library = await studio.firstWindow();
    await library.waitForURL(url => url.origin === 'http://127.0.0.1:' + port, { timeout: 75000 });
    const opened = studio.waitForEvent('window');
    await library.evaluate(name => window.makenovelDesktop.openProject(name), gameName);
    const editor = await opened;
    await editor.getByRole('tab', { name: '导出', exact: true }).waitFor({ timeout: 45000 });
    await (await studio.browserWindow(editor)).evaluate(win => win.focus());
    const answers = await studio.evaluate(async ({ Menu, dialog, BrowserWindow }, destinations) => {
      const tools = Menu.getApplicationMenu().items.find(item => item.label === '创作工具').submenu.items;
      const button = tools.find(item => item.label === '制作当前作品的轻量作品包…');
      const answers = [];
      for (const [folder, accept] of destinations) {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] });
        const calls = [];
        answers.push(calls);
        await new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('Studio pack timeout')), 45000);
          dialog.showMessageBox = async (...args) => {
            const { title, message } = args.at(-1);
            calls.push({ title, message });
            const seal = title === '封存并制作作品包';
            if (!seal || !accept) { clearTimeout(timer); setTimeout(resolve, 80); }
            return { response: seal && accept ? 1 : 0 };
          };
          button.click(button, BrowserWindow.getFocusedWindow(), {});
        });
      }
      return answers;
    }, [[forbidden, false], [delivery, false], [delivery, true], [delivery, true]]);
    result.dialogs = answers;
    assert.deepEqual(answers.map(calls => calls.map(c => c.title)), [
      ['MakeNovel'], ['封存并制作作品包'], ['封存并制作作品包', '作品包已就绪'], ['作品包已就绪'],
    ], JSON.stringify(answers));
    assert.match(answers[0][0].message, /作品库/);
    assert.deepEqual(await fs.readdir(forbidden), []);
    assert.match(answers[2][1].message, /[1-9]\d* KiB/);
    assert.equal((await fs.readdir(delivery)).length, 2);
    const rootEntries = await fs.readdir(path.join(author, 'Exported_Games')).catch(error => {
      if (error.code !== 'ENOENT') throw error;
      return [];
    });
    assert.deepEqual(rootEntries, []);
    step('Studio blocks a foreign project, allows cancel, explicit seal and two packs without EXE export');
    return (await fs.readdir(delivery)).map(file => path.join(delivery, file));
  } finally { await studio.close(); }
}

async function launch(file, data = profile) {
  const root = path.resolve(playerDirectory);
  app = await _electron.launch({ executablePath: path.join(root, 'MakeNovel Player.exe'), cwd: root,
    args: ['--user-data-dir=' + data, ...(file ? [file] : [])], env, timeout: 30000 });
  assert.equal(await app.evaluate(({ app }) => app.getPath('userData')), data);
  shelf = await app.firstWindow();
  await shelf.locator('#pick').waitFor({ timeout: 15000 });
  if (file) await setupGame();
}

async function selectFile(file) {
  await app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({ canceled: !file, filePaths: file ? [file] : [] });
  }, file);
}

async function setupGame() {
  page = app.windows().find(win => win !== shelf) || await app.waitForEvent('window', { timeout: 12000 });
  page.on('pageerror', error => result.errors.push(error.message));
  page.setDefaultTimeout(10000);
  await openTitle();
}

async function openTitle() {
  await page.waitForURL(url => url.protocol === 'mnplay:');
  await page.waitForFunction(() => typeof window.__makenovelFlushPlayerProgress === 'function');
  assert.equal(await page.evaluate(() => window.isSecureContext && !window.shelf && !window.require), true);
  await page.locator('.html-body__title-enter').click();
  // The configured default language dismisses the initial language selector.
  await page.getByText('简体中文', { exact: true }).first().waitFor({ state: 'hidden' });
  await titleButton('start').waitFor();
  await page.waitForFunction(() => [...document.querySelectorAll('[style]')].some(el => el.style.backgroundImage.includes('%23')));
  const image = await page.evaluate(async () => {
    const cover = new Image();
    const title = [...document.querySelectorAll('[style]')].find(el => el.style.backgroundImage.includes('%23'));
    cover.src = title.style.backgroundImage.split('"')[1];
    await cover.decode();
    return { src: cover.src, width: cover.naturalWidth, height: cover.naturalHeight };
  });
  assert.ok(image.width > 0 && image.height > 0 && decodeURIComponent(new URL(image.src).pathname) === '/game/background/海#岸100%.png', JSON.stringify(image));
  result.cover = image;
}

async function pick(file) {
  await selectFile(file);
  await shelf.locator('#pick').click();
  await setupGame();
}

async function openInRunningInstance(file) {
  const root = path.resolve(playerDirectory);
  const child = spawn(path.join(root, 'MakeNovel Player.exe'), ['--user-data-dir=' + profile, file], {
    cwd: root, env, windowsHide: true, stdio: 'ignore',
  });
  const [code] = await once(child, 'exit', { signal: AbortSignal.timeout(20000) });
  assert.equal(code, 0);
  await setupGame();
}

async function dropOnShelf(file) {
  const client = await shelf.context().newCDPSession(shelf);
  try {
    // Dispatch an actual filesystem-backed Chromium drop, not a synthetic File
    // without a native path. This exercises the sandboxed webUtils preload.
    for (const type of ['dragEnter', 'dragOver', 'drop']) {
      await client.send('Input.dispatchDragEvent', {
        type, x: 160, y: 180, data: { items: [], files: [file], dragOperationsMask: 1 },
      });
    }
  } finally { await client.detach(); }
  await setupGame();
}

function titleButton(action) {
  // A stock title button also has two hidden spans for optional theme effects.
  const labels = { start: /^(开始游戏|Start Game)$/, continue: /^(继续游戏|Continue)$/, options: /^(游戏选项|Options)$/ };
  return page.getByText(labels[action]).first().locator('..');
}
async function enter(action, checkpoint) {
  await titleButton(action).click();
  await show(checkpoint);
}

const marker = id => page.locator('#FullScreenClick').locator('..').getByText(`CHECKPOINT_${id}`, { exact: false }).first();
async function show(id) {
  await marker(id).waitFor({ state: 'visible' });
  assert.ok(!(await page.locator('body').innerText()).includes('WRONG_ROUTE'));
}
async function advance(id) {
  for (let i = 0; i < 3; ++i) {
    await page.locator('#FullScreenClick').click({ position: { x: 340, y: 300 } });
    if (await marker(id).waitFor({ timeout: 400 }).then(() => true, () => false)) break;
  }
  await show(id);
}

async function back(key = false) {
  const win = await app.browserWindow(page);
  const gone = page.waitForEvent('close', { timeout: 20000 });
  await win.evaluate((window, useKey) => {
    if (!useKey) return window.close();
    window.focus();
    window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'F10' });
    window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'F10' });
  }, key);
  await gone;
  await shelf.locator('#books .open').first().waitFor();
  await shelf.waitForFunction(() => !document.getElementById('pick').disabled);
}

async function close() {
  if (app) await app.close();
  app = shelf = page = undefined;
}

async function restoreInFreshProfile(file) {
  const backup = path.join(run, '玩家备份 #100%.json');
  await launch(file);
  await titleButton('options').click();
  const win = await app.browserWindow(page);
  await win.evaluate((w, output) => {
    w.webContents.session.once('will-download', (_, item) => {
      item.setSavePath(output);
      item.once('done', (_, state) => { w.backupState = state; });
    });
  }, backup);
  await page.getByRole('button', { name: '导出完整备份' }).click();
  for (let i = 0; i < 100 && !await win.evaluate(w => w.backupState); i++) await wait(120);
  assert.equal(await win.evaluate(w => w.backupState), 'completed');
  assert.match(await fs.readFile(backup, 'utf8'), /CHECKPOINT_A/);
  await close();

  await launch(file, path.join(run, 'restored'));
  const entry = page.url();
  await titleButton('options').click();
  const [picker] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: '从备份恢复此版本' }).click(),
  ]);
  await picker.setFiles(backup);
  const review = page.getByRole('dialog').filter({ hasText: '确认恢复当前版本' });
  await review.getByText('保留副本并恢复', { exact: true }).click();
  const done = page.getByRole('dialog').filter({ hasText: '备份恢复完成' });
  await Promise.all([
    page.waitForEvent('domcontentloaded'),
    done.getByText('重新启动游戏', { exact: true }).click(),
  ]);
  assert.equal(page.url(), entry);
  await openTitle();
  await enter('continue', 'C');
  await page.getByText(/^(快速读档|Quick Load)$/).first().click();
  await show('A');
  // Chromium reports the attempted navigation even when Electron cancels
  // it. Inspect the cancellation in the main process before closing the game.
  const current = await app.browserWindow(page);
  const blocked = await current.evaluate(w => new Promise(resolve => {
    const timer = setTimeout(() => resolve(false), 5000);
    w.webContents.once('will-navigate', (event, url) => {
      clearTimeout(timer);
      resolve(event.defaultPrevented && url === new URL('./game/config.txt', w.webContents.getURL()).href);
    });
    void w.webContents.executeJavaScript('location.href = "./game/config.txt"');
  }));
  assert.equal(blocked, true);
  assert.equal(await current.evaluate(w => w.webContents.getURL()), entry);
  await back();
  step('restore backup in a fresh profile, reload the same entry only, resume C and quick-load A');
}

async function check() {
  await makeFixture();
  let original, copy;
  if (studioDirectory) {
    [original, copy] = await exportFromStudio(path.resolve(studioDirectory));
  } else {
    await sealGame(gameRoot, { init: true, backupRoot });
    original = path.join(delivery, '海100%.mnpkg');
    copy = path.join(delivery, 'same.mnpkg');
    for (const output of [original, copy]) await writePack({ gameRoot, output });
  }
  const a = await verifyPack(original);
  assert.deepEqual(a, await verifyPack(copy));
  result.original = a;
  await launch();
  await pick(original);
  await enter('start', 'A');
  step('title # and %, minimal story, arithmetic and conditional route');
  await page.getByText(/^(快速存档|Quick Save)$/).first().click();
  await wait(500);
  await advance('B');
  await back(true);
  await shelf.screenshot({ path: path.join(run, 'recent.png') });
  await close();
  step('quick save A, advance to B, native F10 and exit');
  await launch(copy);
  await enter('continue', 'B');
  await page.getByText(/^(快速读档|Quick Load)$/).first().click();
  await show('A');
  await back();
  await close();
  step('OS file argument, same version re-export continues B and quick-loads A');
  const moved = path.join(run, '更名 # 100%.mnpkg');
  await fs.rename(copy, moved);
  await launch();
  await shelf.getByText('重新定位').waitFor();
  await selectFile(moved);
  await shelf.locator('#books .open').first().click();
  await setupGame();
  await enter('continue', 'A');
  await advance('B');
  const start = Date.now();
  await advance('C');
  await close();
  result.quitMs = Date.now() - start;
  step('relink moved file, resume A, advance to C and quit immediately');
  await fs.appendFile(scene, '\n; revised edition\n');
  await sealGame(gameRoot, { update: true, backupRoot });
  const updated = path.join(delivery, 'revised.mnpkg');
  result.revised = await writePack({ gameRoot, output: updated });
  assert.notEqual(result.revised.manifestHash, a.manifestHash);
  await launch();
  await shelf.locator('#books .open').first().click();
  await setupGame();
  await enter('continue', 'C');
  await back();
  step('restart, recent record resumes C');
  await pick(updated);
  await titleButton('continue').click();
  await wait(400);
  assert.equal(await marker('C').isVisible(), false);
  await enter('start', 'A');
  await back();
  await shelf.waitForFunction(() => document.querySelectorAll('#books li').length === 2);
  step('resealed edition isolated from previous progress');
  const corrupt = path.join(delivery, '损坏.mnpkg');
  await fs.copyFile(updated, corrupt);
  await fs.appendFile(corrupt, 'x');
  await selectFile(corrupt);
  await shelf.locator('#pick').click();
  await shelf.getByText(/包含清单外/).waitFor({ timeout: 6000 });
  assert.equal(await shelf.locator('#books li').count(), 2);
  await shelf.locator('#books .forget').last().click();
  await shelf.waitForFunction(() => document.querySelectorAll('#books li').length === 1);
  assert.equal((await verifyPack(moved)).sha256, a.sha256);
  await pick(moved);
  await enter('continue', 'C');
  await back();
  step('reject corruption; remove a recent entry, reopen and resume C');
  await openInRunningInstance(moved);
  await enter('continue', 'C');
  await back();
  step('second process forwards a path with spaces, # and % to the running player');
  await dropOnShelf(original);
  await enter('continue', 'C');
  await back();
  step('file drop on shelf resolves the native path and keeps the same save');
  await close();
  await restoreInFreshProfile(original);
  assert.deepEqual(result.errors, []);
  result.passed = true;
}

try { await check(); }
catch (error) {
  result.failure = error.stack;
  for (const [id, win] of [['shelf', shelf], ['game', page]]) if (win && !win.isClosed()) {
    result[id] = await win.locator('body').innerText({ timeout: 3000 }).catch(() => '');
    await win.screenshot({ path: path.join(run, id + '-failed.png'), timeout: 4000 }).catch(() => {});
  }
  throw error;
} finally {
  await fs.writeFile(path.join(run, 'result.json'), JSON.stringify(result, null, 2) + '\n');
  await close();
}

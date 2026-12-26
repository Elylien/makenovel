/** Windows smoke tests of Studio and Player. All data lives under a unique .scratch folder. */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { snapshot, sameHashes } from '../../desktop/deliver-export.cjs';
import { setTimeout as delay } from 'node:timers/promises';
import { MANIFEST_PATH, REPO_ROOT } from '../game-manifest/manifest.mjs';
import { makeToneWav } from '../stage-demo/generate.mjs';
import { stageContains, stageText } from './stage-text.mjs';
import { captureEvidence } from './browser-state.mjs';

const inputs = process.argv.slice(2);
const simulateCopyDenial = inputs.at(-1) === '--simulate-copy-denial';
const checkCopyDenial = simulateCopyDenial || inputs.at(-1) === '--check-copy-denial';
const zipOnly = inputs.at(-1) === '--zip-only';
const twoExtractions = zipOnly || checkCopyDenial;
if (twoExtractions) inputs.pop();
const scaleOption = inputs.at(-1)?.startsWith('--scale=') ? inputs.pop() : undefined;
const [studio, mode, previousStudio, ...rest] = inputs;
const upgrade = mode === '--upgrade-from';
const customEngine = mode === '--custom-engine';
const templates = mode === '--templates';
const resources = mode === '--json';
const flowchart = mode === '--flowchart';
const editorWithPack = resources || flowchart;
const independentEditor = templates || editorWithPack;
const production = mode === '--production';
const blank = mode === '--blank';
const packagedPair = previousStudio && !previousStudio.startsWith('--') && studio !== '--development';
if (zipOnly && (!studio || studio.startsWith('--') || !(customEngine || (flowchart && packagedPair) || (mode && !mode.startsWith('--'))))) {
  throw new Error('Expected <Studio> <Player> --zip-only, <Studio> --flowchart <Player> --zip-only or <Studio> --custom-engine --zip-only.');
}
if (!studio || rest.length || (templates ? previousStudio : editorWithPack ? previousStudio?.startsWith('--') : customEngine ? studio === '--development' || previousStudio
    : upgrade || blank ? !packagedPair : !production && (previousStudio || mode?.startsWith('--'))) ||
    (checkCopyDenial && (independentEditor || customEngine || upgrade || production || blank || studio === '--development' || !mode)) ||
    (scaleOption !== undefined && (!production || !/^--scale=(?:1|1\.25|1\.5|1\.75|2)$/.test(scaleOption)))) {
  throw new Error('Expected <Studio folder|--development> [Player folder] [--check-copy-denial|--simulate-copy-denial] or <Studio> --production [Player folder] [--scale=1.5] or <Studio> --blank <Player folder> or <Studio> --custom-engine or <Studio> --templates or <Studio> --json [Player folder] or <Studio> --flowchart [Player folder] or <Studio folder> --upgrade-from <older Studio folder>');
}
const scale = scaleOption ? Number(scaleOption.split('=')[1]) : null;
const player = upgrade || customEngine || templates ? null : production || blank || editorWithPack ? previousStudio : mode;
const { _electron } = createRequire(import.meta.url)(process.env.MAKENOVEL_PLAYWRIGHT_CORE || 'playwright-core');
const scratch = path.join(REPO_ROOT, '.scratch', 'studio-experience');
await fs.mkdir(scratch, { recursive: true });
const run = await fs.mkdtemp(path.join(scratch, 'run-'));
console.log(run);
const folder = name => path.join(run, name);
// Exercise real paths, including a literal percent pair that must never be URL-decoded twice.
const author = folder(studio === '--development' || upgrade ? 'author' : '作品 #100% %20');
const project = path.join(author, 'games', blank ? '新建项目' : '练习项目');
const scene = path.join(project, 'game/scene/start.txt');
const port = process.env.MAKENOVEL_TEST_PORT || '4897';
const env = { ...process.env, APPDATA: folder('roaming'), LOCALAPPDATA: folder('local') };
for (const name of ['ELECTRON_RUN_AS_NODE', 'NODE_OPTIONS', 'MAKENOVEL_REPO_ROOT', 'MAKENOVEL_NODE_PATH',
  'MAKENOVEL_AUTHOR_DATA', 'MAKENOVEL_DESKTOP_DATA', 'MAKENOVEL_DESKTOP_PORT']) delete env[name];
for (const dir of [env.APPDATA, env.LOCALAPPDATA, author, folder('studio'), folder('delivery')]) await fs.mkdir(dir);
const scenario = independentEditor ? mode.slice(2) : upgrade ? 'upgrade' : customEngine ? 'custom-engine'
  : simulateCopyDenial ? 'simulated-copy-denial' : checkCopyDenial ? 'copy-denial' : production ? 'production' : blank ? 'blank' : 'experience';
const result = { run, scenario: zipOnly ? scenario + '-zip-only' : scenario, steps: [], dialogs: [], errors: [], external: [] };
const denial = simulateCopyDenial ? await import('./copy-denial.mjs') : null;
const readerDeliveries = [];
const step = note => { result.steps.push(note); console.log(note); };
const button = (page, name) => page.getByRole('button', { name, exact: true });
const visible = (page, name) => page.getByText(name, { exact: true }).first().waitFor();
const snap = async (page, name) => {
  const win = app?.windows().includes(page) ? await app.browserWindow(page) : null;
  await page.evaluate(() => document.fonts.ready.then(() => true));
  await captureEvidence(page, { path: folder(name + '.png'), animations: 'disabled', scale: 'css' }, result, win);
  if (scale) {
    const content = await win.evaluate(win => win.getContentBounds());
    assert(content.width > 0 && content.height > 0, name + ' content size');
    const area = await app.evaluate(({ screen }, bounds) => screen.getDisplayMatching(bounds).workArea, content);
    const ratio = await page.evaluate(() => devicePixelRatio);
    (result.displays ??= []).push({ name, ratio, content, area });
    assert.equal(ratio, scale, name + ' pixel ratio');
    for (const [axis, size] of [['x', 'width'], ['y', 'height']]) {
      assert(content[axis] >= area[axis] - 2 && content[axis] + content[size] <= area[axis] + area[size] + 2,
        name + ' extends beyond the work area on ' + axis);
    }
  }
};
const exists = name => fs.stat(name).then(() => true, e => { if (e.code !== 'ENOENT') throw e; return false; });
async function until(fn, label, timeout = 20000) {
  const deadline = Date.now() + timeout;
  do {
    const value = await fn();
    if (value) return value;
    await delay(120);
  } while (Date.now() < deadline);
  throw new Error('Timed out: ' + label);
}
const proxy = '--proxy-server=http://127.0.0.1:9';
let app, library, editor;
function watch(page, previous) {
  page.setDefaultTimeout(13000);
  page.on('pageerror', e => result.errors.push(e.message));
  page.on('request', req => {
    if (/^https?:/.test(req.url()) && new URL(req.url()).origin !== 'http://127.0.0.1:' + port) {
      // Handled in the ephemeral preview session; this origin has no server.
      if (new URL(req.url()).origin === 'https://web-preview.invalid') return;
      // 0.0.32 checked upstream releases on startup. Its attempts go through
      // the blocked proxy. The current app must make no external requests.
      if (previous && req.method() === 'GET' && req.url() === 'https://api.github.com/repos/OpenWebGAL/WebGAL_Terre/releases/latest') {
        result.previousUpdateChecks = (result.previousUpdateChecks || 0) + 1;
      } else result.external.push(new URL(req.url()).origin);
    }
  });
}
function packagedEnvironment(source) {
  const isolated = { ...source };
  const systemRoot = process.env.SystemRoot;
  assert(systemRoot && path.isAbsolute(systemRoot));
  for (const key of Object.keys(isolated)) {
    if (/^(?:path|node_path|npm.*|nvm.*|corepack.*|MAKENOVEL_PLAYWRIGHT_CORE|MAKENOVEL_CHROMIUM|MAKENOVEL_REPO_ROOT|MAKENOVEL_NODE_PATH)$/i.test(key)) {
      delete isolated[key];
    }
  }
  isolated.Path = [path.join(systemRoot, 'System32'), systemRoot, path.join(systemRoot, 'System32', 'Wbem')].join(path.delimiter);
  return isolated;
}
async function launch(options, previous = false) {
  const packaged = process.platform === 'win32' && path.basename(options.executablePath).toLowerCase() !== 'electron.exe';
  const environment = packaged ? packagedEnvironment(options.env) : options.env;
  const args = scale ? [...options.args, '--force-device-scale-factor=' + scale] : options.args;
  app = await _electron.launch({ ...options, args, env: environment, timeout: 60000 });
  const onWindow = page => watch(page, previous);
  app.on('window', onWindow);
  for (const page of app.windows()) onWindow(page);
  if (packaged) {
    const location = await app.evaluate(({ app }) => ({
      root: app.getAppPath(), exe: app.getPath('exe'), packaged: app.isPackaged,
      path: process.env.Path, node: process.env.NODE_PATH, repo: process.env.MAKENOVEL_REPO_ROOT,
    }));
    (result.locations ??= []).push(location);
    assert.equal(location.path, environment.Path);
    assert.equal(location.node, undefined);
    assert.equal(location.repo, undefined);
    assert.equal(location.packaged, true);
    assert.equal(path.relative(options.cwd, location.exe), path.basename(options.executablePath));
    const relative = path.relative(options.cwd, location.root);
    assert(!path.isAbsolute(relative) && relative.split(path.sep)[0] !== '..');
  }
  await app.evaluate(({ dialog }, destination) => {
    globalThis.calls = [];
    globalThis.accept = [];
    dialog.showMessageBoxSync = (...args) => {
      const { title } = args.at(-1);
      globalThis.calls.push({ title, sync: true });
      return title === '仍有未保存的修改' ? 1 : 0;
    };
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [destination] });
    dialog.showMessageBox = async (...args) => {
      const { title, message, detail, buttons } = args.at(-1);
      const response = globalThis.accept.includes(title) ? 1 : 0;
      globalThis.calls.push({ title, message, detail, buttons, response });
      return { response };
    };
  }, folder('delivery'));
  return app.firstWindow();
}
const accept = (...titles) => app.evaluate((_, titles) => { globalThis.accept = titles; }, titles);
const calls = () => app.evaluate(() => globalThis.calls);
async function stop() {
  if (!app) return;
  result.dialogs.push(...(await calls().catch(() => []) ?? []));
  const running = app;
  app = null;
  if (result.failure) {
    // Startup can fail before the save bridge exists. An ordinary close in
    // that case waits on a dialog. This process owns only this failed test's
    // disposable profile; successful runs still exercise the real close path.
    const exited = running.waitForEvent('close', { timeout: 10000 }).catch(() => {});
    await running.evaluate(({ app }) => { setTimeout(() => app.exit(1), 0); }).catch(() => {});
    await exited;
    return;
  }
  await running.close();
}
async function startStudio({ previous = false } = {}) {
  const program = previous ? previousStudio : result.simulation?.root ?? studio;
  const dev = program === '--development';
  const cwd = dev ? REPO_ROOT : path.resolve(program);
  const studioEnv = { ...env, MAKENOVEL_AUTHOR_DATA: author, MAKENOVEL_DESKTOP_PORT: port,
    MAKENOVEL_DESKTOP_DATA: folder('studio') };
  if (dev) Object.assign(studioEnv, { MAKENOVEL_REPO_ROOT: REPO_ROOT, MAKENOVEL_NODE_PATH: process.execPath });
  library = await launch({
    executablePath: path.join(cwd, dev ? '.local/desktop-runtime/electron-v45.1.0-win32-x64/electron.exe' : 'MakeNovel.exe'),
    cwd, env: studioEnv, args: dev ? [path.join(cwd, 'desktop'), proxy] : [proxy],
  }, previous);
  await library.waitForURL(url => url.origin === 'http://127.0.0.1:' + port, { timeout: 75000 });
}
async function focus(page, owner = app) {
  const win = await owner.browserWindow(page);
  await win.evaluate(win => { if (win.isMinimized()) win.restore(); win.focus(); });
  return win;
}
async function resizeProduction(page, width, height) {
  const win = await focus(page);
  await win.evaluate(win => win.unmaximize());
  if (scale) {
    // Only clamp explicit test sizes. A window opened by the app must fit on its own.
    const { outer, inner } = await win.evaluate(win => ({ outer: win.getBounds(), inner: win.getContentBounds() }));
    const area = await app.evaluate(({ screen }, bounds) => screen.getDisplayMatching(bounds).workArea, outer);
    width = Math.min(width, area.width - (outer.width - inner.width) - 8);
    height = Math.min(height, area.height - (outer.height - inner.height) - 8);
  }
  const actual = await win.evaluate((win, { width, height, scale }) => {
    win.setContentSize(width, height);
    if (scale) win.center();
    return win.getContentBounds();
  }, { width, height, scale });
  // At fractional DPI Windows rounds each edge and the frame insets. Wait
  // for the renderer to match the native result, including its height.
  assert(Math.abs(actual.width - width) <= 4 && Math.abs(actual.height - height) <= 4,
    'Requested ' + width + ' x ' + height + ', native content ' + JSON.stringify(actual));
  await page.waitForFunction(size => Math.abs(innerWidth - size.width) <= 2 && Math.abs(innerHeight - size.height) <= 2, actual);
}
async function key(page, keyCode, modifiers = [], owner = app) {
  const win = await focus(page, owner);
  await win.evaluate((win, options) => {
    for (const type of ['keyDown', 'keyUp']) win.webContents.sendInputEvent({ type, ...options });
  }, { keyCode, modifiers });
}
async function menu(page, ...names) {
  await focus(page);
  await app.evaluate(({ Menu, BrowserWindow }, names) => {
    let entry = { submenu: Menu.getApplicationMenu() };
    for (const name of names) {
      entry = entry.submenu.items.find(item => item.label === name);
      if (!entry) throw new Error('Missing menu entry ' + name);
    }
    entry.click(entry, BrowserWindow.getFocusedWindow(), {});
  }, names);
}
async function opened(action) {
  const [page] = await Promise.all([app.waitForEvent('window', { timeout: 26000 }), action()]);
  return page;
}
async function closeWindow(page, action = () => page.close()) {
  await Promise.all([page.waitForEvent('close', { timeout: 25000 }), action()]);
}
async function help(page, topic, query = 'F6', open = () => key(page, 'F1')) {
  const book = await opened(open);
  await book.locator('#reading h1').first().waitFor();
  assert.equal(new URL(book.url()).searchParams.get('topic'), topic);
  assert.equal(new URL(book.url()).protocol, 'file:');
  assert.equal(await book.evaluate(() => typeof window.makenovelDesktop + typeof window.shelf), 'undefinedundefined');
  await snap(book, 'help-' + topic);
  await book.locator('#query').fill(query);
  await book.locator('#reading a[data-topic]').first().waitFor();
  await closeWindow(book, () => key(book, 'W', ['control']));
  assert(!page.isClosed());
}
const lesson = () => editor.locator('aside[aria-label="项目练习"]');
const expectStep = n => lesson().getByText('练习 ' + n + ' / 7', { exact: false }).waitFor();
const progress = () => editor.evaluate(() => window.makenovelDesktop.studio('check'));
async function createLesson() {
  await startStudio();
  const welcome = library.locator('section[aria-label="新手教程"]');
  await welcome.waitFor();
  await snap(library, 'library-first');
  await library.keyboard.press('Escape');
  await welcome.waitFor({ state: 'detached' });
  await library.reload();
  await button(library, '新手教程').waitFor();
  await until(async () => !(await library.evaluate(() => window.makenovelDesktop.studio('state'))).first, 'seen');
  assert.equal(await welcome.count(), 0);
  await library.locator('section[aria-label="空作品库"]').waitFor();
  await snap(library, 'empty-library');
  await menu(library, '帮助', '新手教程');
  await welcome.waitFor();
  await button(welcome, '开始练习').click();
  await button(welcome, '下一步').click();
  await until(async () => (await calls()).length, 'confirmation');
  await button(welcome, '下一步').waitFor();
  const info = (await calls()).at(-1);
  assert.equal(info.title, '新建练习项目');
  assert.match(info.detail, /背景.*立绘.*MiB/);
  assert(!await exists(project));
  await accept('新建练习项目');
  editor = await opened(() => button(welcome, '下一步').click());
  await expectStep(2);
  await editor.getByRole('tab', { name: '导出', exact: true }).waitFor({ timeout: 45000 });
  assert.equal(await fs.readFile(scene, 'utf8'), 'end;\n');
  await snap(editor, 'editor-first');
  step('Escape, restart without nagging, reopen from Help, cancel safely, then create a separate exercise.');
  await lesson().getByRole('button', { name: '核对并继续' }).click();
  await lesson().getByText(/尚未完成此步/).waitFor();
  await help(editor, 'writing');
  await button(lesson(), '稍后继续').click();
  await lesson().waitFor({ state: 'hidden' });
  await stop();
  await startStudio();
  await button(library, '继续练习 · 第 2 步').waitFor();
  await button(library, '紧凑列表').click();
  await button(library, '封面视图').waitFor();
  const search = library.getByLabel('查找作品');
  await search.fill('空结果');
  await button(library, '预览《练习项目》').waitFor({ state: 'hidden' });
  await search.fill('练习');
  await button(library, '预览《练习项目》').waitFor();
  await menu(library, '窗口', '外观', '深色');
  await until(async () => (await library.evaluate(() => window.makenovelDesktop.studio('state'))).theme === 'dark', 'dark mode');
  await snap(library, 'library-resume');
  editor = await opened(() => button(library, '继续练习 · 第 2 步').click());
  await expectStep(2);
  await editor.getByRole('tab', { name: '导出', exact: true }).waitFor({ timeout: 45000 });
  await (await focus(editor)).evaluate(win => { win.unmaximize(); win.setContentSize(1024, 680); });
  // Capture the same system appearance a native Studio session supplies to the preview.
  await editor.emulateMedia({ colorScheme: null });
  await editor.waitForFunction(() => {
    const frame = document.querySelector('#gamePreviewIframe');
    const entry = frame?.contentDocument?.querySelector('.html-body__title-enter');
    return entry && getComputedStyle(entry).getPropertyValue('--entry-paper').trim() === '#181a1f';
  });
  await snap(editor, 'editor-narrow');
  await (await focus(editor)).evaluate(win => win.setContentSize(1460, 900));
  step('Incomplete step rejected, F1 and Ctrl+W, pause and resume after restart, list search and theme.');
}

const dialogue = 'say:第一句对白。 -speaker=角色甲;\nsay:第二句对白。 -speaker=角色乙;\n';
const stage = 'changeBg:背景.png -next;\nchangeFigure:角色A.png -id=a -left -next;\nchangeFigure:角色B.png -id=b -right -next;\n';
const branch = [
  'choose:选项一:route_1|选项二:route_2;', 'label:route_1;', 'say:第一个结局。 -speaker=角色甲;', 'jumpLabel:route_merge;',
  'label:route_2;', 'say:第二个结局。 -speaker=角色乙;', 'jumpLabel:route_merge;', 'label:route_merge;', 'end;', '',
].join('\n');
const source = stage + dialogue + branch;
async function focusSceneText(lines, text) {
  // Monaco translates the virtual line surface as it scrolls. Click a rendered
  // token in this scene instead of an offset from the entire surface.
  await focus(editor);
  await lines.getByText(text).first().click();
  assert(await lines.evaluate(el => el.closest('.monaco-editor').contains(document.activeElement)));
}
async function saveScene(content) {
  const view = editor.locator('.monaco-editor:visible').first();
  await focusSceneText(view.locator('.view-lines'), /第一句对白/);
  await editor.keyboard.press('Control+a');
  // Electron's EditContext forwards only the first character of CDP's
  // multi-line insertText to Monaco. Type into the real editor without
  // reading from or changing the computer's clipboard.
  for (const [i, line] of content.trimEnd().split('\n').entries()) {
    if (i) await editor.keyboard.press('Enter');
    await editor.keyboard.type(line);
  }
  await editor.keyboard.press('Enter');
  await editor.keyboard.press('Control+Home');
  await view.getByText(/第一句对白/).first().waitFor();
  await editor.keyboard.press('Escape');
  await editor.keyboard.press('Control+s');
  await until(async () => (await fs.readFile(scene, 'utf8')).replaceAll('\r\n', '\n').trim() === content.trim(), 'save ' + content.slice(0, 8));
}
async function next(n) {
  if (blank) return;
  await lesson().getByRole('button', { name: /^(核对并继续|下一步|已验证两条路线)$/ }).click();
  await expectStep(n + 1);
}

async function writeDialogues() {
  for (const [line, speaker, text] of [[0, '角色甲', '第一句对白。'], [1, '角色乙', '第二句对白。']]) {
    await button(editor, '添加对白').click();
    const row = editor.locator('[data-source-start-line="' + line + '"]');
    const field = row.locator('textarea[data-dialogue-text]');
    await row.locator('textarea[data-dialogue-text]:focus').waitFor();
    assert.equal(await field.inputValue(), '', 'new dialogue must not carry placeholder text');
    assert.equal(await field.evaluate(el => el.selectionEnd - el.selectionStart), (await field.inputValue()).length);
    await field.fill(text);
    const name = row.locator('input[placeholder^="角色名"]');
    await name.fill(speaker);
    await name.blur();
  }
  await editor.getByText(/3 行脚本/).first().waitFor();
  await snap(editor, 'write-dialogue');
  assert.equal(await fs.readFile(scene, 'utf8'), 'end;\n');
  await help(editor, 'writing', '存档没了');
  await focus(editor);
  await button(editor, '保存脚本').click();
  await until(async () => /第一句对白。.*-speaker=角色甲.*\n.*第二句对白。.*-speaker=角色乙.*\nend;/.test(
    (await fs.readFile(scene, 'utf8')).replaceAll('\r\n', '\n')), 'dialogue before end');
  await next(2);
  step('Inserted two playable dialogue lines with the graphical controls. F1 preserved the draft.');
}

async function arrangeFigures(panel) {
  const board = panel.locator('[data-stage-board]');
  const open = async () => {
    await button(panel, '摆放立绘').click();
    await board.locator('[data-stage-canvas] [data-move-figure="fig-left"]').waitFor();
    await board.locator('[data-stage-canvas] [data-move-figure="fig-right"]').waitFor();
  };
  const number = name => board.getByRole('spinbutton', { name, exact: true });
  const value = async name => Number(await number(name).inputValue());
  const set = async (name, amount) => {
    await number(name).fill(String(amount));
    await number(name).press('Enter');
    assert.equal(await value(name), amount);
  };
  const drag = async (dx, cancel = false) => {
    const canvas = await board.locator('[data-stage-canvas]').boundingBox();
    const actor = await board.locator('[data-stage-canvas] [data-move-figure="fig-left"]').boundingBox();
    const x = actor.x + actor.width / 2, y = actor.y + actor.height / 2;
    await editor.mouse.move(x, y);
    await editor.mouse.down();
    await editor.mouse.move(x + canvas.width * dx / 2560, y, { steps: 6 });
    if (cancel) await editor.keyboard.press('Escape');
    await editor.mouse.up();
  };
  await open();
  await drag(360, true);
  assert.equal(await value('X 偏移'), 0, 'Escape cancels the pending gesture');
  await drag(360);
  const placed = await value('X 偏移');
  assert.ok(placed > 310 && placed < 401, 'drag must use stage pixels: ' + placed);
  await button(board, '撤销摆放').click();
  assert.equal(await value('X 偏移'), 0);
  await button(board, '重做').click();
  assert.equal(await value('X 偏移'), placed);
  await button(board, '选中左侧立绘').press('Shift+ArrowRight');
  assert.equal(await value('X 偏移'), placed + 10);
  await set('缩放 %', 85);
  assert.equal(await value('Y 偏移'), 108, 'anchor holds the bottom edge');
  await set('层级', 3);
  await number('缩放 %').fill('420');
  assert.equal(await button(board, '应用到草稿').isEnabled(), false);
  await number('缩放 %').press('Escape');
  assert.equal(await value('缩放 %'), 85);
  await button(board, '选中右侧立绘').click();
  await set('X 偏移', -300);
  await set('缩放 %', 90);
  await set('层级', 2);
  await board.getByRole('checkbox', { name: '对白区参考' }).check();
  await snap(editor, 'stage-layout');
  await help(editor, 'stage', '摆放立绘');
  await focus(editor);
  assert.equal(await value('X 偏移'), -300, 'opening help preserves placement');
  await (await focus(editor)).evaluate(win => win.setContentSize(1024, 680));
  await snap(editor, 'stage-layout-small');
  assert.equal(await value('X 偏移'), -300, 'resize must not change the draft');
  await (await focus(editor)).evaluate(win => win.setContentSize(1460, 900));
  await button(board, '返回设置').click();
  await open();
  assert.equal(await value('X 偏移'), placed + 10);
  await set('X 偏移', 0);
  await button(board, '取消摆放').click();
  await open();
  assert.equal(await value('X 偏移'), placed + 10, 'cancel leaves the previous local session intact');
  assert.doesNotMatch(await fs.readFile(scene, 'utf8'), /changeFigure|transform=/);
  result.layout = { left: { x: placed + 10, y: 108, scale: .85 }, right: { x: -300, y: 72, scale: .9 } };
  await button(board, '应用到草稿').click();
}

async function arrangeStage() {
  const first = editor.locator('[data-source-start-line="0"]');
  await first.hover();
  await button(first, '舞台与声音').click();
  const panel = editor.locator('[data-makenovel-director-panel]');
  await panel.waitFor();
  await help(editor, 'stage', '立绘');
  await focus(editor);
  await snap(editor, 'stage-start');
  const add = async (kind, filename, position) => {
    await button(panel, '新增' + kind).click();
    const pending = panel.locator('[data-director-pending-addition]');
    await button(pending, '选择').click();
    await visible(editor, '选择' + kind);
    if (blank) {
      const asset = path.join(REPO_ROOT, 'desktop/lesson-assets', filename);
      const [picker] = await Promise.all([editor.waitForEvent('filechooser'), button(editor, '导入文件…').last().click()]);
      await picker.setFiles(asset);
      const saved = path.join(project, 'game', kind === '背景' ? 'background' : 'figure', filename);
      await until(() => exists(saved), 'Imported ' + filename);
      assert.deepEqual(await fs.readFile(saved), await fs.readFile(asset));
    }
    if (!blank || await pending.isVisible()) await editor.getByText(filename, { exact: true }).last().click();
    await pending.waitFor({ state: 'detached' });
    if (position) {
      const entry = panel.locator('details[data-director-node]').filter({ hasText: filename }).last();
      await entry.getByRole('combobox').filter({ hasText: '中间' }).first().click();
      await editor.getByRole('option', { name: position, exact: true }).click();
    }
  };
  await add('背景', '背景.png');
  await add('立绘', '角色A.png', '左侧');
  await add('立绘', '角色B.png', '右侧');
  await snap(editor, 'stage-ready');
  await arrangeFigures(panel);
  await panel.waitFor({ state: 'hidden' });
  await button(editor, '保存脚本').click();
  await until(async () => (await fs.readFile(scene, 'utf8')).includes('角色B.png'), 'save stage');
  const saved = await fs.readFile(scene, 'utf8');
  for (const [side, { x, y, scale }] of Object.entries(result.layout)) {
    const line = saved.split('\n').find(l => l.includes('changeFigure:') && l.includes('-' + side));
    assert.ok(line?.includes('-transform=' + JSON.stringify({ position: { x, y }, scale: { x: scale, y: scale } })), line);
    assert.ok(line.includes('-zIndex=' + (side === 'left' ? 3 : 2)));
  }
  await next(3);
  step('Placed two figures, checked drag and cancel, undo, resize, keyboard and round-trip into the native script.');
}

async function createBranch() {
  await button(editor, '创建选择分支').click();
  const position = editor.getByLabel('分支插入位置');
  const end = await position.locator('option').filter({ hasText: '结束游戏' }).getAttribute('value');
  assert.ok(end && end !== 'end');
  await position.selectOption(end);
  for (const [n, name, speaker, text] of [[1, '选项一', '角色甲', '第一个结局。'], [2, '选项二', '角色乙', '第二个结局。']]) {
    const field = kind => editor.getByLabel('选项 ' + n + ' ' + kind, { exact: true });
    await field('文字').fill(name);
    await field('说话人').fill(speaker);
    await field('对白').fill(text);
  }
  await snap(editor, 'create-branch');
  await help(editor, 'branches', '分支');
  await focus(editor);
  assert.equal(await editor.getByLabel('选项 2 对白', { exact: true }).inputValue(), '第二个结局。');
  await button(editor, '创建并加入草稿').click();
  await position.waitFor({ state: 'hidden' });
  await button(editor, '保存脚本').click();
  await until(async () => (await fs.readFile(scene, 'utf8')).includes('第二个结局。'), 'save branch');
  await next(4);
  step('Saved a two-route branch from the wizard in front of the original ending.');
}

async function writeStory() {
  await button(editor, '打开 start.txt').click();
  await visible(editor, '脚本编辑器');
  await button(editor, '添加对白').waitFor();
  const theme = await app.evaluate(({ nativeTheme }) => ({ name: nativeTheme.themeSource, dark: nativeTheme.shouldUseDarkColors }));
  result.preview = await editor.locator('#gamePreviewIframe').evaluate(frame => ({
    element: getComputedStyle(frame).colorScheme,
    mediaTop: matchMedia('(prefers-color-scheme: dark)').matches,
    media: frame.contentWindow.matchMedia('(prefers-color-scheme: dark)').matches,
    entry: frame.contentDocument.querySelector('.html-body__title-enter')?.getAttribute('class'),
  }));
  assert.equal(theme.name, 'dark');
  assert.equal(result.preview.media, true, JSON.stringify({ theme, preview: result.preview }));
  await snap(editor, 'graphical');
  await writeDialogues();
  await arrangeStage();
  await createBranch();
  await editor.getByText('脚本编辑器', { exact: true }).first().click();
  await editor.locator('.monaco-editor .view-lines').first().getByText(/end/).first().waitFor();
  await editor.waitForFunction(() =>
    getComputedStyle(document.querySelector('.monaco-editor .monaco-editor-background')).backgroundColor === 'rgb(28, 31, 37)');
  await snap(editor, 'editor-story');
  assert.deepEqual((await progress()).lesson.checks.slice(0, 5), [true, true, true, true, false]);
  step('Confirmed the graphical edits in the shared source editor.');
}

async function advance(page, target) {
  for (let i = 0; i < 4; ++i) {
    await page.locator('#FullScreenClick').click({ position: { x: 220, y: 190 } });
    if (await target.waitFor({ timeout: 740 }).then(() => true, () => false)) return;
  }
  await target.waitFor();
}
async function play(page, firstOption, name) {
  await page.locator('.html-body__title-enter').click({ timeout: 25000 });
  if (name === 'web-preview') {
    await page.getByText(/^(游戏选项|Options)$/i).first().locator('..').click();
    await visible(page, '关闭窗口后清除试玩进度。');
    assert.equal(await page.getByRole('button', { name: /本机副本|导出完整备份|校验备份文件/ }).count(), 0);
    await snap(page, 'web-temporary');
    await page.getByText('返回', { exact: true }).first().click();
  }
  await page.getByText(/^(开始游戏|Start Game)$/i).first().locator('..').click();
  await stageText(page, '第一句对白').waitFor();
  await delay(1750);
  await snap(page, name + '-layout');
  await advance(page, stageText(page, '第二句对白'));
  const choice = page.locator('#chooseContainer');
  await advance(page, choice.getByText('选项一', { exact: true }).first());
  await choice.getByText('选项二', { exact: true }).first().waitFor();
  await snap(page, name + '-choose');
  await choice.getByText(firstOption ? '选项一' : '选项二', { exact: true }).first().click();
  await stageText(page, firstOption ? '第一个结局' : '第二个结局').waitFor();
  await snap(page, name + '-ending');
}
async function tryPreview() {
  const preview = await opened(() => menu(editor, '游玩', '在独立窗口游玩当前作品'));
  await play(preview, true, 'preview');
  await help(preview, 'preview');
  await menu(preview, '游玩', '返回编辑器');
  await until(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getFocusedWindow()?.webContents.getURL().includes('#/game')), 'F7');
  await accept('重新载入游玩窗口');
  await Promise.all([preview.waitForEvent('load'), menu(preview, '游玩', '重新载入当前游玩窗口…')]);
  await play(preview, false, 'preview-b');
  await closeWindow(preview);
  if (!blank) await until(async () => (await progress()).lesson.checks[4], 'preview observed');
  await next(5);
  step('Studio playback reached both different endings via the play, return and reload menu actions.');
}
const routeBar = page => page.locator('#makenovel-route-preview');
async function routeReady(page, line) {
  await page.waitForFunction(() => ['ready', 'failed'].includes(document.querySelector('#makenovel-route-preview')?.dataset.state),
    undefined, { timeout: 32000 });
  const state = await routeBar(page).getAttribute('data-state');
  assert.equal(state, 'ready', await routeBar(page).locator('output').innerText());
  assert.equal(await page.evaluate(() => typeof window.makenovelDesktop), 'undefined');
  assert.equal(await page.evaluate(() => window.__makenovelCapabilities.runtimeAI), false);
  await stageText(page, line).waitFor();
  assert.equal(await page.getByText('快速存档', { exact: true }).count(), 0);
}
async function compareStage() {
  const { PNG } = createRequire(import.meta.url)(path.join(REPO_ROOT, 'vendor/WebGAL_Terre/node_modules/pngjs'));
  const decode = async name => PNG.sync.read(await fs.readFile(folder(name + '.png')));
  const [regular, route] = await Promise.all([decode('preview-layout'), decode('route-layout')]);
  const pixel = (image, x, y) => {
    const unit = Math.min(image.width / 1600, image.height / 900);
    const col = Math.floor(image.width / 2 + (x - 800) * unit);
    const row = Math.floor(image.height / 2 + (y - 450) * unit);
    return (row * image.width + col) * 4;
  };
  // Exclude game chrome and the text box. Compare the actual background and
  // both edited figures independently of the workbench overlay and letterbox.
  let error = 0, count = 0, high = 0, low = 255;
  for (let y = 125; y < 600; y += 3) for (let x = 50; x < 1550; x += 3) {
    const a = pixel(regular, x, y), b = pixel(route, x, y);
    for (let c = 0; c < 3; c++) {
      high = Math.max(high, regular.data[a + c]);
      low = Math.min(low, regular.data[a + c]);
      error += Math.abs(regular.data[a + c] - route.data[b + c]);
      count++;
    }
  }
  result.stage = { samples: count / 3, meanChannelDifference: error / count };
  assert.ok(high - low > 120, 'the title-start comparison must contain artwork');
  assert.ok(error / count < 4, 'the route stage differs from the title-start stage ' + JSON.stringify(result.stage));
}
async function tryRoutePreview(workbench, lines) {
  const line = text => button(lines.filter({ hasText: text }), '带前文预览');
  const latest = await opened(() => line('第二个结局').click());
  await routeReady(latest, '第二个结局');
  await delay(1750);
  await snap(latest, 'route-ending');
  await help(latest, 'routes', '试走');
  await Promise.all([latest.waitForEvent('load'), button(latest, '重播本句').click()]);
  await routeReady(latest, '第二个结局');
  await closeWindow(latest, () => button(latest, '返回工作台').click());
  const first = await opened(() => line('第一句对白').click());
  await routeReady(first, '第一句对白');
  await delay(1750);
  await snap(first, 'route-layout');
  await compareStage();
  await button(first, '从此试玩').click();
  await advance(first, stageText(first, '第二句对白'));
  const choice = first.locator('#chooseContainer').getByText('选项一', { exact: true }).first();
  await advance(first, choice);
  await choice.click();
  await stageText(first, '第一个结局').waitFor();
  await Promise.all([first.waitForEvent('load'), button(first, '回到本句').click()]);
  await routeReady(first, '第一句对白');
  await closeWindow(first, () => key(first, 'F7'));
  await workbench.locator('#case-progress').filter({ hasText: '1 条符合预期' }).waitFor();
  step('Isolated WebGAL landed on the second ending and the first line. Replayed, continued down another branch and returned to the report.');
}
async function tryRouteIdentity(workbench) {
  // Standalone scenes created only in this run’s private exercise folder.
  const extra = path.join(path.dirname(scene), 'steps.txt');
  const linked = path.join(path.dirname(scene), '计算.txt');
  const program = [
    'setVar:draw=random(10,99);',
    'choose:(x>8)->A:off|[x>9]->A:off|A:off|A:on -defaultChoose=2;',
    'label:off;', 'say:未选择;', 'end;',
    'label:on;', 'callScene:计算.txt -arg={x} -writeReturnTo=total;',
    'say:结果{total}/{draw};', 'end;', '',
  ].join('\n');
  const calc = 'setVar:amount=arg+base -local;\nsay:中间值{amount};\nreturn:amount;\n';
  await fs.writeFile(extra, program, { flag: 'wx' });
  await fs.writeFile(linked, calc, { flag: 'wx' });
  try {
    await focus(workbench);
    await workbench.locator('#refresh').click();
    await workbench.locator('#route-entry').selectOption('game/scene/steps.txt');
    await workbench.locator('#route-sequence').fill('3');
    await workbench.locator('summary').filter({ hasText: '高级初态' }).click();
    await workbench.locator('#route-variables').fill('{"x":2}');
    await workbench.locator('#route-globals').fill('{"base":7}');
    await workbench.locator('#route-seed').fill('456');
    await workbench.locator('#run-story').click();
    const items = workbench.locator('#route-dialogues > li');
    const target = items.filter({ hasText: '结果9/' });
    await target.waitFor();
    const wanted = (await target.innerText()).match(/结果9\/\d+/)[0];
    const child = await opened(() => button(items.filter({ hasText: '中间值9' }), '带前文预览').click());
    await routeReady(child, '中间值9');
    await button(child, '从此试玩').click();
    const readStage = () => child.evaluate(stageContains, '中间值9');
    // A tap may finish the current typewriter animation. Never click past
    // the returned dialogue while looking for an exact variable value.
    await delay(750);
    for (let i = 0; i < 3 && await readStage(); i++) {
      await child.locator('#FullScreenClick').click({ position: { x: 210, y: 190 } });
      await delay(1000);
    }
    await stageText(child, wanted).waitFor();
    await closeWindow(child, () => key(child, 'F7'));
    const preview = await opened(() => button(target, '带前文预览').click());
    await routeReady(preview, wanted);
    await snap(preview, 'route-state');
    await fs.appendFile(linked, ';changed\n');
    await Promise.all([preview.waitForEvent('load'), button(preview, '重播本句').click()]);
    await routeBar(preview).locator('output').filter({ hasText: '已变更' }).waitFor();
    assert.equal(await routeBar(preview).getAttribute('data-state'), 'failed');
    await snap(preview, 'route-source-changed');
    await closeWindow(preview, () => button(preview, '返回工作台').click());
    await button(target, '带前文预览').click();
    await workbench.locator('#status').filter({ hasText: '已变更' }).waitFor();
    step('Verified hidden, disabled and duplicate choices, a conflicting default, seeded draw, globals, nested locals and return. Refused a changed source twice.');
  } finally {
    await fs.unlink(extra);
    await fs.unlink(linked);
  }
}

async function tryAssetMove(workbench) {
  const config = path.join(project, 'game/config.txt');
  const old = path.join(project, 'game/background/背景.png');
  const next = path.join(project, 'game/background/背景 副本.png');
  const ledger = path.join(project, 'makenovel-asset-credits.json');
  const [script, title, bytes, credits] = await Promise.all([
    fs.readFile(scene, 'utf8'), fs.readFile(config, 'utf8'), fs.readFile(old), fs.readFile(ledger, 'utf8'),
  ]);
  assert.match(script, /changeBg:背景.png/);
  assert.match(title, /Title_img:背景.png/);
  const control = id => workbench.locator('#asset-' + id);
  const submit = () => control('commit').click();
  const status = workbench.locator('#status');
  const lines = editor.locator('.monaco-editor:visible .view-lines').first();
  await focus(workbench);
  await workbench.locator('#tab-references').click();
  await workbench.locator('#asset-manager > summary').click();
  await control('category').selectOption('background');
  await control('file').selectOption('game/background/背景.png');
  await control('destination').fill('背景 副本.png');
  await help(workbench, 'assets', '撤销移动');
  await control('move').click();
  await control('plan').waitFor();
  assert.equal(await control('blockers').textContent(), '');
  assert.match(await control('plan-summary').innerText(), /更新 3 个文件/);
  assert.match(await control('files').textContent(), /makenovel-asset-credits.json/);
  await control('manager').evaluate(item => item.scrollIntoView({ block: 'start' }));
  await snap(workbench, 'move-review');
  assert(!await exists(next));
  const before = (await calls()).length;
  await focusSceneText(lines, /changeBg/);
  await editor.keyboard.press('Control+Home');
  await editor.keyboard.type('x');
  await editor.keyboard.press('Escape');
  await lines.filter({ hasText: 'xchangeBg' }).waitFor();
  await focus(workbench);
  await submit();
  await status.filter({ hasText: /请先保存剧本、配置[^。]*关闭编辑中的对话框后重试/ }).waitFor();
  assert.equal((await calls()).length, before, 'No confirmation yet for a dirty editor');
  assert.equal(await fs.readFile(scene, 'utf8'), script);
  assert(!await exists(next));
  await focusSceneText(lines, /changeBg/);
  await editor.keyboard.press('Control+z');
  await lines.filter({ hasText: 'xchangeBg' }).waitFor({ state: 'hidden' });
  await focus(workbench);
  await submit();
  await status.filter({ hasText: '已取消提交' }).waitFor();
  assert.equal((await calls()).at(-1).response, 0);
  assert(!await exists(next));
  await accept('确认素材更改');
  await submit();
  await status.filter({ hasText: '已移动至' }).waitFor({ timeout: 35000 });
  assert.equal(await fs.readFile(scene, 'utf8'), script.replace('背景.png', '背景%20副本.png'));
  assert.equal(await fs.readFile(config, 'utf8'), title.replace('背景.png', '背景 副本.png'));
  assert.equal(await fs.readFile(ledger, 'utf8'), credits.replace('game/background/背景.png', 'game/background/背景 副本.png'));
  assert.deepEqual(await fs.readFile(next), bytes);
  assert(!await exists(old));
  await lines.filter({ hasText: '副本' }).waitFor();
  await control('undo').click();
  await control('plan-title').filter({ hasText: '撤销移动预览' }).waitFor();
  await snap(workbench, 'move-undo');
  await submit();
  await status.filter({ hasText: '已恢复' }).waitFor({ timeout: 35000 });
  await lines.filter({ hasText: '副本' }).waitFor({ state: 'hidden' });
  assert.equal(await fs.readFile(scene, 'utf8'), script);
  assert.equal(await fs.readFile(config, 'utf8'), title);
  assert.equal(await fs.readFile(ledger, 'utf8'), credits);
  assert.deepEqual(await fs.readFile(old), bytes);
  assert(!await exists(next));
  await control('history').waitFor({ state: 'hidden' });
  step('Guarded an unsaved editor, cancelled, moved a background with its title, credits and scene references, observed live refresh and undid it byte for byte.');
}

async function tryRelease(legacyPack) {
  const destination = folder('release');
  await fs.mkdir(destination);
  await app.evaluate(({ dialog }, selected) => {
    const original = dialog.showOpenDialog;
    dialog.showOpenDialog = (...args) => args.at(-1).buttonLabel === '选择此文件夹'
      ? Promise.resolve({ canceled: false, filePaths: [selected] }) : original(...args);
  }, destination);
  await accept();
  const page = await opened(() => menu(editor, '创作工具', '发布作品…'));
  const control = id => page.locator('#' + id);
  const idle = (timeout = 35000) => page.locator('main[aria-busy="false"]').waitFor({ timeout });
  const ready = async () => {
    await idle();
    assert(await control('review').isVisible(), await control('waiting').textContent());
    assert(await control('publish').isEnabled(), await control('findings').textContent());
  };
  async function createReaderCheck(output, kind) {
    const filename = output + '-核对.html';
    assert(!await exists(filename));
    await control('verification').locator('summary').click();
    assert(await control('create-check').isVisible());
    await control('create-check').click();
    await idle(60000);
    assert((await control('check-info').textContent()).includes(path.basename(filename)), await control('feedback').textContent());
    const html = await fs.readFile(filename, 'utf8');
    assert(!html.includes(JSON.stringify(destination).slice(1, -1)));
    const handoff = await control('instructions').textContent();
    assert(handoff.includes(path.basename(filename)) && !handoff.includes(destination));
    const catalog = JSON.parse(html.match(/<script id="catalog" type="application\/json">(.+?)<\/script>/)[1]);
    const items = kind === 'directory' ? [] : [path.basename(output)];
    if (kind === 'pack') items.push(path.basename(output) + '-署名.txt');
    assert.deepEqual(catalog.files.map(file => file.name), items);
    if (items.length) assert((await control('hash').textContent()).includes(catalog.files[0].sha256));
    if (kind === 'pack') assert.equal(catalog.files[1].sha256, result.publicCreditsHash);
    else {
      assert.equal(catalog.folder.kind, kind);
      const files = catalog.folder.entries;
      assert.equal(files.some(entry => entry.name === '开始游戏.txt'), kind === 'zip');
      assert.equal(files.find(entry => entry.name === '素材署名.txt').sha256, result.publicCreditsHash);
      assert(files.some(entry => entry.name === 'd3dcompiler_47.dll'));
    }
    assert(await page.evaluate(() => document.querySelector('main').scrollWidth === document.querySelector('main').clientWidth));
    (result.readerChecks ??= {})[kind] = filename;
    readerDeliveries.push({ kind, html: filename, files: items.map(item => path.join(destination, item)) });
    await snap(page, 'publish-check-' + kind);
    await control('verification').locator('summary').click();
  }
  const sealed = path.join(project, 'game/makenovel-manifest.json');
  const before = await fs.readFile(sealed);
  await ready();
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
  await control('checked-cases').filter({ hasText: '1 / 1 条符合预期' }).waitFor({ timeout: 5500 });
  await snap(page, 'publish-check');
  await help(page, 'delivery', '封存');
  await button(page, '交付文件').click();
  await control('filter').fill('背景.png');
  assert.equal(await page.locator('#rows tr').count(), 1);
  await (await focus(page)).evaluate(win => win.setContentSize(760, 560));
  await page.waitForFunction(() => innerWidth <= 765);
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
    document.querySelector('main').scrollWidth === document.querySelector('main').clientWidth));
  await snap(page, 'publish-files');
  await (await focus(page)).evaluate(win => win.setContentSize(1080, 768));
  await button(page, '公开署名').click();
  const publicText = await control('credit-text').textContent();
  assert.match(publicText, /练习插画/);
  assert.doesNotMatch(publicText, /revision|license|[a-f0-9]{64}/i);
  await control('include-credits').check();
  await control('publish').click(); await idle();
  assert.match(await control('feedback').textContent(), /取消/);
  assert.deepEqual(await fs.readdir(destination), []);
  const extra = path.join(project, 'game/待核对.txt');
  await fs.writeFile(extra, 'new content', { flag: 'wx' });
  await accept('确认发布');
  await control('publish').click();
  await idle();
  assert.match(await control('waiting').textContent(), /已有变化/);
  assert.deepEqual(await fs.readdir(destination), []);
  assert.deepEqual(await fs.readFile(sealed), before);
  await fs.unlink(extra);
  await control('check').click(); await ready();
  await button(page, '公开署名').click();
  await control('include-credits').check();
  await snap(page, 'publish-credits');
  await control('publish').click(); await idle(60000);
  assert(await control('completed').isVisible(), await control('waiting').innerText());
  const output = await control('location').innerText();
  assert.equal(path.dirname(output), destination);
  assert.deepEqual(await fs.readFile(output), await fs.readFile(legacyPack));
  const credits = await fs.readFile(output + '-署名.txt', 'utf8');
  assert.equal(credits.replaceAll('\r\n', '\n'), publicText.replaceAll('\r\n', '\n'));
  result.publicCreditsHash = createHash('sha256').update(credits).digest('hex');
  assert.deepEqual(await fs.readFile(sealed), before);
  await control('handoff').locator('summary').click();
  const instructions = await control('instructions').innerText();
  assert.match(instructions, /MakeNovel Player/);
  assert.ok(instructions.includes(path.basename(output) + '-署名.txt'));
  assert(!instructions.includes(destination));
  // Exercise both clipboard fallbacks without changing the user's clipboard.
  async function manualCopy(id, expected) {
    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', {
      configurable: true, value: { writeText: async () => { throw new Error('not permitted'); } },
    }));
    try {
      await control(id).press('Enter'); await idle();
      assert.match(await control('feedback').innerText(), /Ctrl\+C/);
      assert.equal(await page.evaluate(() => getSelection().toString()), expected);
    } finally {
      await page.evaluate(() => { delete navigator.clipboard; getSelection().removeAllRanges(); });
    }
  }
  await manualCopy('copy', instructions);
  await control('handoff').locator('summary').click();
  await snap(page, 'publish-done');
  await createReaderCheck(output, 'pack');
  step('Reviewed delivery inventory and public credits at two window sizes. Cancel and a late edit preserved the seal. Generated an identical verified pack and a separate public credit file.');
  if (studio !== '--development') {
    const attempts = denial ? [['directory', 'EPERM'], ['zip', 'EACCES'], ['zip']]
      : zipOnly ? [['zip']] : [['directory'], ['zip']];
    const filesBefore = denial && await fs.readdir(destination);
    const sourceBefore = denial && await snapshot(path.join(project, 'game'));
    for (const [kind, injected] of attempts) {
      if (checkCopyDenial && kind === 'zip') await control('review-zip').click();
      else await page.locator('input[name=format][value=' + kind + ']').check();
      await ready();
      assert(await page.locator('input[name=format][value=' + kind + ']').isChecked());
      assert.equal(await control('directory-option').isVisible(), kind === 'zip');
      assert.equal(await control('diagnostic-summary').textContent(), '');
      if (kind === 'zip') {
        assert(!await control('keep-directory').isChecked());
        if (!twoExtractions || injected) await control('keep-directory').check();
      }
      await button(page, '公开署名').click();
      assert(!await control('include-credits').isChecked());
      assert.match(await control('credit-label').innerText(), /成品内.*素材署名\.txt/);
      assert.equal(await control('credit-text').textContent(), publicText);
      const beforeCredits = await control('footprint').textContent();
      await control('include-credits').check();
      assert.notEqual(await control('footprint').textContent(), beforeCredits);
      await control('include-credits').uncheck();
      assert.equal(await control('footprint').textContent(), beforeCredits);
      await control('include-credits').check();
      if (kind === 'zip') await snap(page, 'publish-zip-credits');
      await button(page, '交付文件').click();
      await control('filter').fill('素材署名.txt');
      assert.equal(await page.locator('#rows tr').count(), 1);
      assert.match(await control('rows').textContent(), /公开署名/);
      if (kind === 'zip') await snap(page, 'publish-zip-list');
      await control('filter').fill('WebGAL.exe');
      assert.equal(await page.locator('#rows tr').count(), 1);
      await control('filter').fill('makenovel-asset-credits.json');
      assert.equal(await page.locator('#rows tr').count(), 0);
      await control('filter').fill('');
      await control('publish').click(); await idle(180000);
      if (injected || (checkCopyDenial && kind === 'directory')) {
        // A distinct, opt-in denial case. The normal Windows suite still
        // requires both real directories. Do not turn an unexpected error green.
        assert(!await control('completed').isVisible(), injected
          ? 'Injected ' + injected + ' was expected to prevent publication.'
          : 'Directory publication succeeded. Windows did not refuse the copy, so this run cannot verify denial handling.');
        const notice = await control('waiting').innerText();
        assert.match(notice, /Windows 拒绝复制(?:“[^”]+”|文件)（(?:EPERM|EACCES)）/);
        assert(!notice.includes(run));
        assert(await control('review-zip').isVisible());
        assert(await control('review-zip').evaluate(button => button === document.activeElement));
        assert.match(await control('feedback').innerText(), /解压时仍需系统允许写入/);
        assert(!await control('reason').isVisible());
        await snap(page, injected ? 'publish-denied-' + injected : 'publish-denied');
        await control('diagnostic').locator('summary').click();
        assert((await control('reason').innerText()).includes(run));
        const summary = await control('diagnostic-summary').textContent();
        assert.match(summary, /\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} UTC[+-]\d{2}:\d{2} · (EPERM|EACCES)/);
        assert(!summary.includes(run) && !summary.includes('练习项目') && !/[\\/]/.test(summary));
        if (injected) {
          assert(summary.includes(injected + ' · d3dcompiler_47.dll'));
          assert(summary.includes(kind === 'directory' ? 'Windows 目录 · 生成播放器' : 'Windows ZIP + 试玩目录 · 复制到交付目录'));
        }
        (result.copyDiagnostics ??= []).push(summary);
        await snap(page, injected ? 'publish-diagnostic-' + injected : 'publish-diagnostic');
        await manualCopy('copy-diagnostic', summary);
        await control('diagnostic').locator('summary').click();
        assert(!await control('reason').isVisible());
        assert.deepEqual(await fs.readFile(sealed), before);
        if (kind === 'directory') result.directoryDenied = notice;
        if (injected) {
          (result.faults ??= []).push(await denial.checkRefusal({ run, author, destination, filesBefore, code: injected, notice }));
          sameHashes(await snapshot(path.join(project, 'game')), sourceBefore, 'Source after refused copy');
          step('Simulated ' + injected + ' in a private Studio copy. Checked original files, incomplete output and diagnostics.');
        } else step('Windows denied the directory export. Confirmed no success indication and a separate diagnostic panel.');
        continue;
      }
      assert(await control('completed').isVisible(), await control('waiting').innerText());
      const output = await control('location').innerText();
      assert.equal(path.dirname(output), destination);
      const instructions = await control('instructions').textContent();
      assert.match(instructions, /WebGAL\.exe/);
      assert.match(instructions, /同目录下的 素材署名\.txt/);
      assert.match(await control('extra-file').innerText(), /成品内含 素材署名\.txt/);
      assert(!await exists(output + '-署名.txt'));
      assert(!instructions.includes(destination));
      assert.equal(instructions.includes('完整解压'), kind === 'zip');
      if (kind === 'zip') assert((await fs.stat(output)).size > 1000000);
      const directory = kind === 'zip' ? output.slice(0, -4) : output;
      if (twoExtractions) {
        assert(!await exists(directory));
        assert(!await control('play').isVisible());
        assert(!await control('diagnostic').isVisible());
      } else {
        assert(await control('play').isVisible());
        assert(await exists(path.join(directory, 'WebGAL.exe')));
        assert(!await exists(path.join(directory, 'makenovel-export.json')));
        assert.equal((await fs.readFile(path.join(directory, '素材署名.txt'), 'utf8')).replaceAll('\r\n', '\n'),
          publicText.replaceAll('\r\n', '\n'));
      }
      assert.deepEqual(await fs.readFile(sealed), before);
      result[kind] = output;
      await snap(page, 'publish-' + kind);
      await createReaderCheck(output, kind);
      step('Created and checked an independent Windows ' + kind + ' delivery from the same saved version.');
    }
  }
  await closeWindow(page);
}

async function tryWebRelease() {
  await focus(editor);
  await editor.getByRole('tab', { name: '导出', exact: true }).click();
  for (const name of ['轻量作品包', 'Windows 目录', 'Windows ZIP', '网页目录']) await button(editor, name).waitFor();
  assert.equal(await editor.getByText(/导出为安卓|安卓项目文件/).count(), 0);
  await snap(editor, 'export-ribbon');
  const page = await opened(() => button(editor, '网页目录').press('Enter'));
  const ready = () => page.locator('main[aria-busy="false"]').waitFor({ timeout: 60000 });
  await ready();
  assert(await page.locator('input[name=format][value=web]').isChecked());
  assert(await page.locator('#publish').isEnabled(), await page.locator('#waiting').textContent());
  await button(page, '交付文件').click();
  await page.locator('#filter').fill('index.html');
  assert(await page.locator('#rows tr').count() > 0);
  const plannedCount = parseInt(await page.locator('#footprint').innerText(), 10);
  await page.locator('#filter').fill('game/makenovel-manifest.json');
  const seal = page.locator('#rows tr');
  assert.equal(await seal.count(), 1);
  assert.match(await seal.innerText(), /版本清单/);
  await snap(page, 'web-review');
  await accept('确认发布');
  await page.locator('#publish').click(); await ready();
  assert(await page.locator('#completed').isVisible(), await page.locator('#waiting').textContent());
  const dir = await page.locator('#location').innerText();
  assert.equal(path.dirname(dir), folder('release'));
  result.web = dir;
  const files = await snapshot(dir);
  assert(files['index.html'] && files['manifest.json'] && files['game/makenovel-manifest.json']);
  assert.equal(Object.keys(files).length, plannedCount);
  assert.equal(parseInt(await page.locator('#result-info').innerText(), 10), plannedCount);
  assert(!Object.keys(files).some(name => /makenovel-asset-credits|\.partial|WebGAL\.exe|DELIVERY_INCOMPLETE/.test(name)));
  assert.equal(files['game/scene/start.txt'], createHash('sha256').update(await fs.readFile(scene)).digest('hex'));
  assert.match(await page.locator('#instructions').textContent(), /HTTPS.*index\.html/);
  await snap(page, 'web-ready');
  const preview = await opened(() => button(page, '本机试玩网页').click());
  await preview.waitForURL('https://web-preview.invalid/index.html');
  assert.deepEqual(await preview.evaluate(() => [typeof window.makenovelDesktop,
    window.__makenovelCapabilities?.runtimeAI, window.__makenovelCapabilities?.temporaryPreview]), ['undefined', false, true]);
  await play(preview, false, 'web-preview');
  await preview.evaluate(() => window.addEventListener('beforeunload', event => {
    event.preventDefault();
    event.returnValue = '';
  }));
  await closeWindow(preview, () => key(preview, 'F7'));
  sameHashes(await snapshot(dir), files, 'Web preview left delivery unchanged');
  await closeWindow(page);
  step('Selected Web from the ribbon, checked a static build against the saved source and played its second ending offline in the isolated web session.');
}

async function createPack() {
  const workbench = await opened(() => button(lesson(), '检查作品').click());
  await workbench.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
  await help(workbench, 'workbench');
  await workbench.locator('#inspect').click();
  await workbench.locator('#check-state').filter({ hasText: '已检查 1 个场景' }).waitFor();
  assert.doesNotMatch(await workbench.locator('#map-connections').innerText(), /mn_branch_[a-f0-9]{32}/);
  await snap(workbench, 'workbench');
  await workbench.locator('#tab-routes').click();
  assert(!(await workbench.locator('#panel-check').isVisible()));
  assert(await workbench.locator('#run-story').isVisible());
  await snap(workbench, 'route-test');
  await workbench.locator('#route-skip').check();
  await workbench.locator('#route-sequence').fill('2');
  await workbench.locator('#run-story').click();
  const lines = workbench.locator('#route-dialogues > li');
  await lines.filter({ hasText: '第二个结局' }).waitFor();
  assert.equal(await lines.filter({ hasText: '第一个结局' }).count(), 0);
  await lines.filter({ hasText: '第一句对白' }).getByRole('button', { name: '在此检查' }).click();
  await workbench.locator('#point-list').filter({ hasText: '第一句对白' }).waitFor();
  await workbench.locator('#case-name').fill('路线二');
  await workbench.locator('#case-save').click();
  await workbench.locator('#case-list > li').filter({ hasText: '路线二' }).waitFor();
  await workbench.locator('#case-run-all').click();
  await workbench.locator('#case-progress').filter({ hasText: '1 条符合预期，0 条有差异，0 条失败' }).waitFor();
  await workbench.locator('#case-list').scrollIntoViewIfNeeded();
  await snap(workbench, 'route-checkpoint');
  await tryRoutePreview(workbench, lines);
  await workbench.locator('#case-name').focus();
  await help(workbench, 'routes', '检查点');
  await tryRouteIdentity(workbench);
  await tryAssetMove(workbench);
  await focus(workbench);
  await workbench.locator('#tab-search').click();
  await help(workbench, 'search-replace', '台词');
  step('Inspected the saved project, pinned a dialogue and replayed the second route.');
  await closeWindow(workbench);
  for (const [section, label, topic] of [
    ['创作工具', '配音交接…', 'voice'], ['创作工具', '立绘差分对齐…', 'alignment'],
    ['创作工具', '素材署名与发行清单…', 'credits'], ['作品', '作品恢复仓…', 'recovery'],
  ]) {
    const tool = await opened(() => menu(editor, section, label));
    await tool.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
    await help(tool, topic);
    await snap(tool, topic);
    await closeWindow(tool);
  }
  step('Opened the other four desktop tools with synchronized dark appearance and topic help.');
  await accept('封存并制作作品包');
  await menu(editor, '创作工具', '制作当前作品的轻量作品包…');
  await until(async () => (await calls()).some(item => item.title === '作品包已就绪'), 'Studio pack', 50000);
  assert.deepEqual((await calls()).slice(-2).map(item => item.title), ['封存并制作作品包', '作品包已就绪']);
  const [file] = await fs.readdir(folder('delivery'));
  assert.match(file, /\.mnpkg$/);
  await until(async () => (await progress()).lesson.checks[5], 'verified pack');
  await next(6);
  await snap(editor, 'ready-to-play');
  step('Shared dark theme in workbench, context help, explicit seal, verified pack and handoff.');
  await tryRelease(folder('delivery/' + file));
  return folder('delivery/' + file);
}

async function verifySameWork(packPath, roots) {
  // Read all three deliveries through Studio's own bundled dependencies. Never
  // resolve assets against the live editor, which can already contain later edits.
  const resources = path.resolve(studio, 'resources');
  const { openPack } = await import(pathToFileURL(path.join(resources, 'game-manifest/pack-reader.mjs')).href);
  const asar = createRequire(path.join(resources, 'services/terre/package.json'))('@electron/asar');
  const pack = await openPack(packPath);
  try {
    async function bytes(name) {
      const parts = [];
      for await (const part of pack.read(name)) parts.push(part);
      return Buffer.concat(parts);
    }
    const index = JSON.parse((await bytes(MANIFEST_PATH)).toString('utf8'));
    const expected = [MANIFEST_PATH, ...index.files.map(file => file.path)].sort();
    for (const root of roots) {
      const archive = path.join(root, 'resources/app.asar');
      const read = name => asar.extractFile(archive, path.join('public', name));
      const names = asar.listPackage(archive).map(name => name.replaceAll('\\', '/').replace(/^\/+/, ''))
        .filter(name => name.startsWith('public/game/') && !asar.statFile(archive, path.normalize(name)).files)
        .map(name => name.slice('public/'.length)).sort();
      assert.deepEqual(names, expected, 'Unexpected or missing game files in ' + root);
      assert.deepEqual(JSON.parse(read(MANIFEST_PATH).toString('utf8')), index);
      for (const { path: name } of index.files) {
        assert(read(name).equals(await bytes(name)), 'Different work file in ' + root + ': ' + name);
      }
    }
    return { manifestHash: index.manifestHash, files: index.files.length };
  } finally {
    await pack.close();
  }
}

async function extractDelivery(file, target) {
  assert.equal(path.extname(file), '.zip');
  assert([folder('delivery'), folder('release')].includes(path.dirname(file)));
  const unpacked = folder(target);
  await fs.mkdir(unpacked);
  execFileSync('pwsh', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command',
    '$ErrorActionPreference = "Stop"; [IO.Compression.ZipFile]::ExtractToDirectory($env:MN_TEST_ZIP, $env:MN_TEST_OUTPUT)'],
  { windowsHide: true, timeout: 90000, env: { ...env, MN_TEST_ZIP: file, MN_TEST_OUTPUT: unpacked } });
  const name = path.basename(file, '.zip');
  assert.deepEqual(await fs.readdir(unpacked), [name]);
  const extracted = path.join(unpacked, name);
  assert(await exists(path.join(extracted, 'WebGAL.exe')));
  assert(!await exists(path.join(extracted, 'makenovel-export.json')));
  assert.match(await fs.readFile(path.join(extracted, '开始游戏.txt'), 'utf8'), /WebGAL\.exe/);
  return extracted;
}

async function openGame(cwd, id) {
  const profile = folder(id + '-profile');
  const game = await launch({ cwd, executablePath: path.join(cwd, 'WebGAL.exe'),
    args: ['--user-data-dir=' + profile, proxy], env });
  assert.equal(await app.evaluate(({ app }) => app.getPath('userData')), profile);
  await game.waitForURL(url => url.protocol === 'file:' || url.protocol === 'chrome-error:');
  assert.equal(new URL(game.url()).protocol, 'file:', 'Standalone game entry failed to load');
  const root = await app.evaluate(({ app }) => app.getAppPath());
  assert.equal(fileURLToPath(game.url()), path.join(root, 'public', 'index.html'),
    'Standalone game must use the exact extraction path');
  return game;
}
async function savedClose(game) {
  await delay(500);
  const win = await app.browserWindow(game);
  const closing = app.waitForEvent('close', { timeout: 25000 });
  const log = await calls();
  assert.equal(log.length, 0, 'Standalone playback should not require a dialog');
  await win.evaluate(window => window.close());
  await closing;
  app = null;
}

async function resumeIn(cwd, profile, ending, screenshot) {
  const restarted = await openGame(cwd, profile);
  await restarted.locator('.html-body__title-enter').click({ timeout: 25000 });
  const resume = restarted.getByRole('button', { name: /^(继续游戏|Continue)$/i });
  await until(async () => (await resume.getAttribute('aria-disabled')) === 'false', screenshot);
  await resume.click();
  await stageText(restarted, ending).waitFor();
  if (!customEngine && screenshot === 'unpacked-resumed') {
    // The first child is the visible fill. The second child is the independent white stroke.
    // A line can start with an empty formatting run. Check the actual glyphs
    // of the restored ending, including the fill on each visible segment.
    const top = restarted.locator('#textBoxMain > div:last-child span[id] > span > span:first-of-type')
      .filter({ hasText: /\S/u });
    await until(async () => await top.evaluateAll((nodes, expected) =>
      nodes.filter(node => node.getBoundingClientRect().width > 0 && getComputedStyle(node).visibility === 'visible')
        .map(node => node.textContent).join('').includes(expected), ending), 'restored ending text is visible');
    result.readDialogue = await top.evaluateAll(nodes => [...new Set(nodes.map(node => {
      const style = getComputedStyle(node);
      return style.color + ' / ' + style.backgroundImage;
    }))]);
    assert.deepEqual(result.readDialogue, ['rgb(52, 66, 86) / none']);
  }
  await snap(restarted, screenshot);
  await savedClose(restarted);
}

async function playPublishedWindows(packPath) {
  // Only open the synthetic project exported by this run. No installed Player,
  // file associations, personal game data or existing user projects are used.
  assert.equal(path.dirname(result.zip), folder('release'));
  const extracted = await extractDelivery(result.zip, '解压试玩 #100% %20');
  const extractedFiles = await snapshot(extracted);
  if (blank) assert(!Object.hasOwn(extractedFiles, '素材署名.txt'));
  else {
    assert.equal(extractedFiles['素材署名.txt'], result.publicCreditsHash);
    assert.match(await fs.readFile(path.join(extracted, '素材署名.txt'), 'utf8'), /练习插画/);
  }
  let first = result.directory;
  if (twoExtractions || blank) {
    assert(!first);
    if (checkCopyDenial) assert(result.directoryDenied);
    first = await extractDelivery(result.zip, '另一位置');
    sameHashes(extractedFiles, await snapshot(first), '迁移解压位置');
    result.secondExtraction = first;
  } else {
    assert.equal(path.dirname(first), folder('release'));
    delete extractedFiles['开始游戏.txt'];
    sameHashes(extractedFiles, await snapshot(result.zip.slice(0, -4)), '解压的游戏');
  }
  result.extracted = extracted;
  if (denial) await denial.checkRetry(result);
  result.delivery = await verifySameWork(packPath, [first, extracted]);
  step('Compared the complete game manifest and game files in the portable pack and ' +
    (twoExtractions || blank ? 'two ZIP extractions.' : 'the directory and ZIP.'));

  const direct = await openGame(first, 'directory');
  await play(direct, true, 'directory');
  await savedClose(direct);
  const zipped = await openGame(extracted, 'unpacked');
  await play(zipped, false, 'unpacked');
  await savedClose(zipped);
  await resumeIn(extracted, 'unpacked', '第二个结局', 'unpacked-resumed');
  step('Reached different endings, then continued the extracted game after restart.');
  await resumeIn(extracted, 'directory', '第一个结局', 'moved-to-zip');
  await resumeIn(first, 'unpacked', '第二个结局', 'moved-to-directory');
  step('Resumed each profile in the other delivery and confirmed the two endings remained distinct.');
}

async function checkProductionExports(play) {
  await accept('封存并制作作品包');
  await menu(editor, '创作工具', '制作当前作品的轻量作品包…');
  await until(async () => (await calls()).some(item => item.title === '作品包已就绪'), 'pack after editing stage', 50000);
  const delivery = folder('delivery');
  const file = (await fs.readdir(delivery)).find(name => name.endsWith('.mnpkg'));
  assert(file, 'Portable pack is missing');
  const pack = path.join(delivery, file);
  result.pack = pack;
  const before = await fs.readdir(delivery);
  const listExports = () => fs.readdir(path.join(author, 'Exported_Games')).catch(e => {
    if (e.code === 'ENOENT') return null;
    throw e;
  });
  const existingExports = await listExports();
  const page = await opened(() => menu(editor, '创作工具', '发布作品…'));
  const idle = (timeout = 35000) => page.locator('main[aria-busy="false"]').waitFor({ timeout });
  await idle();
  await page.locator('input[name=format][value=zip]').check();
  await idle();
  assert(await page.locator('#publish').isEnabled(), await page.locator('#findings').innerText());
  assert(await page.locator('#keep-directory').isVisible());
  assert(!await page.locator('#keep-directory').isChecked());
  await snap(page, 'publish-single');
  await accept('确认发布');
  await page.locator('#publish').click();
  await idle(180000);
  assert(await page.locator('#completed').isVisible(), await page.locator('main').innerText());
  const zip = await page.locator('#location').innerText();
  assert.equal(path.dirname(zip), delivery);
  assert.deepEqual((await fs.readdir(delivery)).sort(), [...before, path.basename(zip)].sort());
  assert(!await page.locator('#play').isVisible());
  assert.match(await page.locator('#instructions').textContent(), /完整解压/);
  const hash = createHash('sha256').update(await fs.readFile(zip)).digest('hex');
  assert((await page.locator('#hash').textContent()).includes(hash));
  assert.deepEqual(await listExports(), existingExports);
  await snap(page, 'publish-single-done');
  result.zip = zip;
  result.zipSha256 = hash;
  const directory = await extractDelivery(zip, '试玩 #100% %20');
  result.extracted = directory;
  await app.evaluate(({ dialog }, extracted) => {
    let cancel = true;
    dialog.showOpenDialog = async (...args) => {
      if (args.at(-1).buttonLabel !== '核对目录') throw new Error('Unexpected extraction dialog');
      if (cancel) { cancel = false; return { canceled: true }; }
      return { canceled: false, filePaths: [extracted] };
    };
  }, directory);
  const checkFolder = async () => { await page.locator('#verify-extraction').click(); await idle(60000); };
  await checkFolder();
  assert(!await page.locator('#play').isVisible());
  const instructions = path.join(directory, '开始游戏.txt');
  const original = await fs.readFile(instructions);
  await fs.appendFile(instructions, 'changed');
  await checkFolder();
  assert.match(await page.locator('#feedback').innerText(), /解压目录.*开始游戏.txt/);
  assert(!await page.locator('#play').isVisible());
  await fs.writeFile(instructions, original);
  await checkFolder();
  assert(await page.locator('#play').isVisible(), await page.locator('#feedback').innerText());
  assert((await page.locator('#extracted').innerText()).includes(directory));
  assert.equal(await page.locator('#feedback').innerText(), '');
  await snap(page, 'publish-extracted');
  // Capture the OS handoff. Launch the exact target below with an isolated
  // profile so this test never opens the author's own player data.
  await app.evaluate(({ shell }) => {
    globalThis.playTargets = [];
    shell.openPath = async file => { globalThis.playTargets.push(file); return ''; };
  });
  const playTargets = () => app.evaluate(() => globalThis.playTargets);
  const tryPlay = async () => { await page.locator('#play').click(); await idle(60000); };
  await fs.appendFile(instructions, 'changed after verification');
  await tryPlay();
  assert.match(await page.locator('#feedback').innerText(), /交付目录.*开始游戏.txt/);
  assert(!await page.locator('#play').isVisible());
  assert.deepEqual(await playTargets(), []);
  await fs.writeFile(instructions, original);
  await checkFolder();
  await tryPlay();
  const targets = await playTargets();
  assert.deepEqual(targets, [path.join(directory, 'WebGAL.exe')]);
  assert.equal(await page.locator('#feedback').innerText(), '');
  step('Play refused a change after extraction verification, then selected exactly the rechecked executable.');
  await closeWindow(page);
  await stop();
  result.delivery = await verifySameWork(pack, [directory]);
  step('The single ZIP matched its published digest, was the only new delivery and contained the same work as the pack.');
  const game = await launch({ cwd: directory, executablePath: targets[0], env,
    args: ['--user-data-dir=' + folder('standalone'), proxy] });
  await play(game, 'standalone');
  await stop();
  if (player) {
    const cwd = path.resolve(player);
    for (const phase of ['player', 'player-resume']) {
      const shelf = await launch({ cwd, executablePath: path.join(cwd, 'MakeNovel Player.exe'), env,
        args: ['--user-data-dir=' + folder('player'), proxy, pack] });
      const window = await until(() => app.windows().find(page => page !== shelf), 'Player game');
      await play(window, phase);
      await closeWindow(window, () => key(window, 'F10'));
      await stop();
    }
  }
}

async function playDelivered(file) {
  const cwd = path.resolve(player);
  const profile = folder('player');
  const open = (...args) => launch({ cwd, executablePath: path.join(cwd, 'MakeNovel Player.exe'), env,
    args: ['--user-data-dir=' + profile, proxy, ...args] });
  const shelf = await open(file);
  const game = (await until(() => app.windows().find(page => page !== shelf), 'Player window'));
  await play(game, true, 'player');
  assert.equal(await shelf.locator('#guide').isVisible(), false);
  await closeWindow(game, () => key(game, 'F10'));
  await shelf.locator('#guide').waitFor();
  await shelf.locator('#books strong').filter({ hasText: path.basename(project) }).first().waitFor();
  await snap(shelf, 'player-intro');
  await shelf.locator('#theme').selectOption('dark');
  await shelf.locator('#guide-close').click();
  await help(shelf, 'shelf', '存档没了');
  await (await focus(shelf)).evaluate(win => win.setContentSize(620, 540));
  await snap(shelf, 'shelf-small');
  await stop();
  const again = await open();
  await again.locator('#books strong').first().waitFor();
  assert.equal(await again.locator('#theme').inputValue(), 'dark');
  assert.equal(await again.locator('#guide').isVisible(), false);
  await again.locator('#guide-toggle').click();
  await again.locator('#guide').waitFor();
  await again.keyboard.press('Escape');
  await again.locator('#guide').waitFor({ state: 'hidden' });
  await stop();
  step('Played a delivered pack. F10 showed first-use shelf, F1 found recovery, theme and dismissal survived restart.');
}

async function finishLesson() {
  await startStudio();
  await button(library, '封面视图').waitFor();
  editor = await opened(() => button(library, '继续练习 · 第 7 步').click());
  await expectStep(7);
  await button(lesson(), '已验证成品').click();
  await lesson().waitFor({ state: 'detached' });
  await editor.getByText(/练习完成/).first().waitFor();
  assert.equal((await progress()).lesson.mode, 'completed');
  await snap(editor, 'complete');
  step('Reopened verified lesson, confirmed external playback and checked completion.');
}
async function checkOfflineReview() {
  const instruction = JSON.stringify({
    scope: '选择一个选项', context: '两条路线', clarify: '你要怎么选？',
    routes: [{ id: 'first', intent: '选项一', target: 'route_1' }, { id: 'second', intent: '选项二', target: 'route_2' }],
  });
  const changed = source.replace('选项二:route_2;', '选项二:route_2 -aiBranch=' + instruction + ';');
  await saveScene(changed);
  const send = () => menu(editor, '创作工具', '制作当前作品的轻量作品包…');
  const preflight = '核对作品包的离线选项';
  const files = await fs.readdir(folder('delivery'));
  const manifestPath = path.join(project, 'game/makenovel-manifest.json');
  const previousSeal = await fs.readFile(manifestPath);
  const title = '作品包已就绪';
  await send();
  const review = await until(async () => (await calls()).find(item => item.title === preflight), 'offline review');
  assert.equal(review.response, 0);
  assert.match(review.detail, /start\.txt 第 6 行/);
  assert.match(review.detail, /独立 EXE/);
  assert.deepEqual(await fs.readdir(folder('delivery')), files);
  assert.deepEqual(await fs.readFile(manifestPath), previousSeal, 'Cancel should not reseal the author project');
  await accept(preflight);
  await send();
  await until(async () => (await calls()).some(item => item.title === title), 'new pack', 50000);
  assert.deepEqual((await calls()).slice(-3).map(x => x.title), [preflight, preflight, title]);
  assert.equal((await fs.readdir(folder('delivery'))).length, files.length + 1);
  const release = await opened(() => menu(editor, '创作工具', '发布作品…'));
  const warning = release.locator('#findings li').filter({ hasText: '离线仅提供固定选项' });
  await warning.waitFor({ timeout: 35000 });
  assert.match(await warning.innerText(), /start\.txt · 第 6 行/);
  await release.locator('#checked-cases').filter({ hasText: '1 条待重跑' }).waitFor();
  await snap(release, 'publish-offline');
  const workbench = await opened(() => button(warning, '定位剧本').click());
  await workbench.locator('#status').filter({ hasText: '已定位 start.txt 第 6 行' }).waitFor();
  assert.match(await workbench.locator('#source .selected').innerText(), /-aiBranch=/);
  await snap(workbench, 'publish-offline-line');
  await closeWindow(workbench);
  const newFiles = await fs.readdir(folder('delivery'));
  const quick = newFiles.find(name => !files.includes(name));
  const currentSeal = await fs.readFile(manifestPath);
  const publish = async response => {
    await accept(...(response ? [preflight] : []));
    await release.locator('#publish').click();
    await release.locator('main[aria-busy="false"]').waitFor({ timeout: 60000 });
    const prompt = (await calls()).at(-1);
    assert.equal(prompt.title, preflight, await release.locator('#feedback').innerText());
    assert.equal(prompt.response, response);
    assert.match(prompt.detail, /start\.txt 第 6 行/);
    assert.deepEqual(await fs.readFile(manifestPath), currentSeal);
  };
  await publish(0);
  assert.match(await release.locator('#feedback').innerText(), /取消/);
  assert.deepEqual(await fs.readdir(folder('delivery')), newFiles);
  await publish(1);
  assert(await release.locator('#completed').isVisible(), await release.locator('#feedback').innerText());
  const delivered = await release.locator('#location').innerText();
  assert.notEqual(delivered, path.join(folder('delivery'), quick));
  assert.deepEqual(await fs.readFile(delivered), await fs.readFile(path.join(folder('delivery'), quick)));
  await release.locator('#handoff > summary').click();
  await release.locator('#instructions').waitFor({ state: 'visible' });
  assert.match(await release.locator('#instructions').innerText(), /固定选项/);
  await snap(release, 'published-offline');
  step('Cancelled and confirmed offline review in Publish. Its pack matched the quick export byte for byte.');
  await closeWindow(release);
  step('Located the offline branch at line 6 and confirmed the earlier route run is stale.');
  step('Editing the finished story triggered offline review with the scene, line number and EXE alternative. Cancel kept the previous pack.');
}

async function checkFieldContrast(field) {
  const ratios = await field.evaluate(el => {
    const luminance = color => color.match(/[\d.]+/g).slice(0, 3).map(component => {
      const c = Number(component) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    }).reduce((value, c, i) => value + c * [0.2126, 0.7152, 0.0722][i], 0);
    const style = getComputedStyle(el);
    const placeholder = getComputedStyle(el, '::placeholder');
    const bg = luminance(style.backgroundColor);
    const ratio = color => (Math.max(bg, luminance(color)) + 0.05) / (Math.min(bg, luminance(color)) + 0.05);
    return { text: ratio(style.color), border: ratio(style.borderTopColor), hint: ratio(placeholder.color),
      opacity: Number(placeholder.opacity), background: style.backgroundColor, hintColor: placeholder.color };
  });
  assert(ratios.text >= 4.5 && ratios.border >= 3 && ratios.hint >= 4.5 && ratios.opacity === 1,
    'Editor field contrast ' + JSON.stringify(ratios));
}

async function checkCommandFiles(book, startFile) {
  const first = book.locator('[data-source-start-line="0"]');
  const picker = book.locator('[data-command-dialog="true"]');
  const insert = button(first, '本句前插入句子');
  const initial = await fs.readFile(startFile);
  await insert.press('Enter');
  const search = book.getByRole('searchbox', { name: '查找语句' });
  await search.fill('changeBg');
  await search.press('Enter');
  await button(picker, '导入文件…').waitFor();
  await visible(picker, '将文件拖到此处导入');
  await snap(book, 'empty-picker');
  await button(picker, '返回语句').click();
  assert.equal(await search.inputValue(), 'changeBg');
  await search.press('Escape');
  await picker.waitFor({ state: 'hidden' });
  assert.deepEqual(await fs.readFile(startFile), initial);
  await insert.press('Enter');
  await search.fill('bgm');
  await button(picker, '背景音乐').click();
  await button(picker, '停止音乐').press('Enter');
  await picker.waitFor({ state: 'hidden' });
  await visible(first, '已停止');
  await button(first, '选择').waitFor();
  await button(book, '撤销').click();
  await button(first, '结束游戏').waitFor();
  const ribbon = button(book, '切换背景');
  if (!await ribbon.isVisible()) await book.getByRole('tab', { name: '添加语句', exact: true }).click();
  await ribbon.press('Enter');
  const dialog = button(picker, '导入文件…');
  await dialog.waitFor();
  const input = picker.locator('input[type=file]');
  await input.setInputFiles({ name: 'bad.txt', mimeType: 'text/plain', buffer: Buffer.from('ignored') });
  await picker.getByText(/格式不支持/).waitFor();
  const background = path.resolve(path.dirname(startFile), '../background');
  assert.deepEqual(await fs.readdir(background), []);
  const name = '导入 50% #1;色块{night}.svg';
  const data = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><rect width="640" height="360" fill="#356196"/></svg>');
  const local = folder(name);
  await fs.writeFile(local, data, { flag: 'wx' });
  const [chooser] = await Promise.all([book.waitForEvent('filechooser'), dialog.click()]);
  await chooser.setFiles(local);
  await picker.waitFor({ state: 'hidden' });
  await button(first, '切换背景').waitFor();
  assert.deepEqual(await fs.readFile(path.join(background, name)), data);
  assert.deepEqual(await fs.readFile(startFile), initial);
  await snap(book, 'imported-background');
  await button(book, '保存脚本').click();
  await until(async () => (await fs.readFile(startFile, 'utf8')).includes('changeBg:导入 50%25 %231%3B色块%7Bnight%7D.svg'), 'import selected one URL');
  await insert.press('Enter');
  await button(picker, '切换背景').click();
  await input.setInputFiles({ name, mimeType: 'image/svg+xml', buffer: Buffer.from('changed') });
  await picker.getByText(/同名素材已存在/).waitFor();
  await snap(book, 'import-conflict');
  assert.deepEqual(await fs.readFile(path.join(background, name)), data);
  await button(picker, '关闭').first().click();
  await picker.waitFor({ state: 'hidden' });
  await button(first, '关闭背景').click();
  await visible(first, '已关闭');
  await button(first, '选择').click();
  await button(book, name).press('Enter');
  await button(first, '关闭背景').waitFor();
  await visible(first, name);
  await button(book, '撤销').click();
  await visible(first, '已关闭');
  await button(book, '撤销').click();
  await button(first, '关闭背景').waitFor();
  await button(book, '撤销').click();
  await button(first, '结束游戏').waitFor();
  await button(book, '保存脚本').click();
  await until(async () => initial.equals(await fs.readFile(startFile)), 'undo file command');
  step('Stopped music in an empty project. A wrong format and a duplicate left files intact. Imported an escaped SVG, closed, reselected and undid the background.');
  await insert.press('Enter');
  await search.fill('playEffect');
  await search.press('Enter');
  const sound = makeToneWav([330], 0.2);
  await input.setInputFiles({ name: '铃声.wav', mimeType: 'audio/wav', buffer: sound });
  await picker.waitFor({ state: 'hidden' });
  assert.deepEqual(await fs.readFile(path.resolve(path.dirname(startFile), '../vocal/铃声.wav')), sound);
  const field = name => first.getByLabel(name, { exact: true });
  await field('音效音量').fill('101');
  await field('音效音量').blur();
  assert.equal(await field('音效音量').getAttribute('aria-invalid'), 'true');
  await field('音效音量').press('Escape');
  await field('音效音量').fill('42');
  await field('音效音量').blur();
  await field('循环 ID').fill('track1');
  await field('循环 ID').blur();
  await button(book, '保存脚本').click();
  await until(async () => (await fs.readFile(startFile, 'utf8')).includes('playEffect:铃声.wav -volume=42 -id=track1;'), 'play looping sound');
  await button(first, '停止音效').click();
  assert.equal(await field('停止循环 ID').inputValue(), 'track1');
  assert.equal(await field('音效音量').count(), 0);
  await snap(book, 'sound-stop');
  await button(book, '保存脚本').click();
  await until(async () => (await fs.readFile(startFile, 'utf8')).includes('playEffect:none -id=track1;'), 'stop that loop');
  await field('停止循环 ID').fill('');
  await field('停止循环 ID').blur();
  await button(book, '保存脚本').click();
  await until(async () => (await fs.readFile(startFile, 'utf8')).includes('playEffect:none;'), 'stop one-shot only');
  await first.hover();
  await button(first, '删除本句').click();
  await button(first, '结束游戏').waitFor();
  await button(book, '保存脚本').click();
  await until(async () => initial.equals(await fs.readFile(startFile)), 'remove stopped sound');
  step('Imported an effect into vocal, validated volume and checked the saved loop, targeted stop and one-shot stop commands.');
}

async function checkCommandKeys(book, startFile) {
  const first = book.locator('[data-source-start-line="0"]');
  const fold = button(first, '结束游戏');
  const insert = button(first, '本句前插入句子');
  const search = book.getByRole('searchbox', { name: '查找语句' });
  const dialog = book.getByRole('dialog').filter({ has: search });
  const focused = locator => until(() => locator.evaluate(el => el === document.activeElement), 'keyboard focus');
  const expanded = value => until(async () => await fold.getAttribute('aria-expanded') === value, 'fold state');
  const initial = await fs.readFile(startFile, 'utf8');

  await insert.focus();
  await book.keyboard.press('Tab');
  await focused(fold);
  await book.keyboard.press('Space');
  await expanded('false');
  await book.keyboard.press('Enter');
  await expanded('true');
  await book.keyboard.press('Tab');
  const play = button(first, '执行到此句');
  await focused(play);
  assert(await play.evaluate(el => el.matches(':focus-visible') && getComputedStyle(el).outlineStyle !== 'none'));
  await book.keyboard.press('Enter');
  await insert.press('Enter');
  await focused(search);
  const closeBox = await button(dialog, '关闭').boundingBox();
  const searchBox = await search.boundingBox();
  assert(closeBox && searchBox && closeBox.x > searchBox.x + searchBox.width / 2 && closeBox.y < searchBox.y);
  await checkFieldContrast(search);
  await snap(book, 'command-picker');
  await search.press('ArrowDown');
  await focused(button(dialog, '普通对话'));
  await book.keyboard.press('ArrowRight');
  await focused(button(dialog, '切换背景'));
  await book.keyboard.press('ArrowDown');
  const lower = await book.evaluate(() => document.activeElement.getBoundingClientRect().top);
  await book.keyboard.press('ArrowUp');
  await focused(button(dialog, '切换背景'));
  assert(lower > (await button(dialog, '切换背景').boundingBox()).y);
  await book.keyboard.press('Home');
  await focused(button(dialog, '普通对话'));
  await book.keyboard.press('ArrowUp');
  await focused(search);
  await search.fill('找不到的语句');
  await visible(dialog, '未找到语句');
  await search.press('Enter');
  assert(await dialog.isVisible());
  await search.fill('对白');
  await search.press('ArrowDown');
  await focused(button(dialog, '普通对话'));
  await book.keyboard.press('ArrowUp');
  await focused(search);
  await search.fill('Wait');
  await search.evaluate(el => {
    el.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    for (const key of ['Enter', 'Escape']) {
      el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, isComposing: true, keyCode: 229 }));
    }
    el.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
  });
  await button(dialog, '等待').waitFor();
  await button(dialog, '关闭').press('Space');
  await search.waitFor({ state: 'hidden' });
  await fold.waitFor();
  await focused(insert);
  await book.keyboard.press('Enter');
  await focused(search);
  await search.press('Escape');
  await search.waitFor({ state: 'hidden' });
  await focused(insert);

  await menu(book, '窗口', '外观', '深色');
  await book.waitForFunction(() => document.documentElement.classList.contains('dark'));
  await (await focus(book)).evaluate(win => win.setContentSize(1024, 680));
  await insert.press('Space');
  await focused(search);
  assert.equal(await search.inputValue(), '');
  await checkFieldContrast(search);
  await snap(book, 'command-narrow');
  await search.fill('wAiT');
  await button(dialog, '等待').waitFor();
  await search.press('Enter');
  await search.waitFor({ state: 'hidden' });
  await button(first, '等待').waitFor();
  await focused(first);
  const remove = button(first, '删除本句');
  assert(await remove.isEnabled());
  assert(await play.isDisabled());
  await remove.press('Space');
  await fold.waitFor();
  await focused(first);
  await menu(book, '窗口', '外观', '浅色');
  await book.waitForFunction(() => !document.documentElement.classList.contains('dark'));
  await (await focus(book)).evaluate(win => win.setContentSize(1460, 900));
  assert.equal(await fs.readFile(startFile, 'utf8'), initial);
  step('Used keyboard to fold, preview, search, insert and remove. Cancel and deletion returned focus. IME confirmation kept the picker open.');
}

async function checkDraftConflict(book, startFile, open) {
  const original = await fs.readFile(startFile);
  const read = () => fs.readFile(startFile, 'utf8');
  const other = '\uFEFF; 磁盘内容\r\nend;\n';
  const newest = '\uFEFF; 另一窗口再次保存\r\nend;\n';
  const note = '尚未保存的本地对白';
  const tools = async () => {
    await button(book, '版本与恢复…').click();
    const dialog = book.getByRole('dialog', { name: '版本与恢复' });
    await dialog.waitFor();
    return dialog;
  };
  const compare = async () => {
    await button(book, '比较版本…').click();
    const dialog = book.getByRole('dialog', { name: '比较版本' });
    await dialog.locator('.monaco-diff-editor').waitFor();
    await until(() => button(dialog, '载入磁盘版本').isEnabled(), 'comparison ready');
    return dialog;
  };
  const isDraft = async () => {
    const field = book.locator('textarea[data-dialogue-text]').first();
    await field.waitFor();
    assert.equal(await field.inputValue(), note);
  };
  await button(book, '添加对白').click();
  const field = book.locator('textarea[data-dialogue-text]:focus');
  await field.fill(note);
  await field.blur();
  await fs.writeFile(startFile, other);
  await button(book, '保存脚本').click();
  await visible(book, '文件冲突');
  await isDraft();
  let versions = await tools();
  await app.evaluate(({ session }) => {
    globalThis.stoppedDraft = false;
    session.defaultSession.once('will-download', (event, item) => {
      globalThis.stoppedDraft = item.getFilename().startsWith('scene-draft-');
      event.preventDefault();
    });
  });
  await button(versions, '下载草稿').click();
  await until(() => app.evaluate(() => globalThis.stoppedDraft), 'canceled a real draft download');
  await button(versions, '关闭').click();
  let diff = await compare();
  await diff.getByText(/磁盘内容/).first().waitFor();
  await diff.getByText(new RegExp(note)).first().waitFor();
  await snap(book, 'draft-comparison');
  await help(book, 'recovery', '比较版本');
  await book.keyboard.press('Escape');
  await diff.waitFor({ state: 'hidden' });
  await isDraft();
  await compare();
  await fs.writeFile(startFile, newest);
  await button(diff, '载入磁盘版本').click();
  await diff.getByText(/磁盘版本再次变化/).waitFor();
  await button(diff, '取消').click();
  await isDraft();
  await book.evaluate(() => {
    const original = Storage.prototype.setItem;
    window.restoreArchiveWrites = () => { Storage.prototype.setItem = original; };
    Storage.prototype.setItem = function (key, value) {
      if (key.includes(':archive-')) throw new DOMException('quota', 'QuotaExceededError');
      return original.call(this, key, value);
    };
  });
  await compare();
  await button(diff, '载入磁盘版本').click();
  await diff.getByText(/无法保存或核对本机副本/).waitFor();
  await book.evaluate(() => window.restoreArchiveWrites());
  await button(diff, '取消').click();
  await isDraft();
  assert.equal(await read(), newest);
  await compare();
  await button(diff, '载入磁盘版本').click();
  await diff.waitFor({ state: 'hidden' });
  await visible(book, '已保存');
  assert.equal(await read(), newest);
  await closeWindow(book);
  book = await open();
  versions = await tools();
  const draft = versions.getByRole('listitem').filter({ hasText: '切换前的草稿' }).filter({ hasText: note });
  await draft.waitFor();
  await snap(book, 'draft-recovery');
  await button(draft, '恢复到草稿').click();
  await visible(book, '文件冲突');
  await isDraft();
  diff = await compare();
  await button(diff, '保留草稿继续编辑').click();
  await visible(book, '未保存草稿');
  await isDraft();
  assert.equal(await read(), newest);
  await button(book, '保存脚本').click();
  await until(async () => (await read()).includes(note), 'explicit conflict save');
  await visible(book, '已保存');
  await tools();
  const saved = versions.getByRole('listitem').filter({ hasText: '切换前的磁盘版本' });
  await saved.filter({ hasText: '另一窗口再次保存' }).waitFor();
  await button(saved, '删除副本…').click();
  await button(saved, '取消').click();
  await saved.waitFor();
  await button(draft, '删除副本…').click();
  await button(draft, '确认永久删除此副本').click();
  await draft.waitFor({ state: 'hidden' });
  await saved.waitFor();
  await fs.writeFile(startFile, original);
  await button(versions, '检查磁盘版本').click();
  await book.getByText(/^1\s*行脚本/).first().waitFor();
  assert.deepEqual(await fs.readFile(startFile), original);
  step('Cancelled draft download and comparison, rejected a stale revision and full storage, restored after reopening and saved only the explicit choice.');
  return book;
}

async function checkFieldNavigation(book, startFile) {
  const original = await fs.readFile(startFile);
  const load = async bytes => {
    await button(book, '版本与恢复…').click();
    const versions = book.getByRole('dialog', { name: '版本与恢复' });
    await versions.waitFor();
    await fs.writeFile(startFile, bytes);
    await button(versions, '检查磁盘版本').click();
  };
  const raw = 'wait:500 -nobreak={hold}; 保留注释 ; @makenovel-node pause\r\nwait:125 -nobreak=false;\r\nend;';
  await load(raw);
  const wait = book.getByLabel('等待时间（毫秒）', { exact: true });
  await wait.nth(1).waitFor();
  await book.locator('code').filter({ hasText: '{hold}' }).waitFor();
  for (const i of [0, 1]) {
    await wait.nth(i).focus();
    await wait.nth(i).press('Tab');
    assert(await button(book, '保存脚本').isDisabled());
    assert(await button(book, '撤销').isDisabled());
  }
  await wait.first().fill('750');
  await wait.first().press('Tab');
  await until(() => button(book, '保存脚本').isEnabled(), 'edited wait');
  await snap(book, 'dynamic-switch');
  await button(book, '保存脚本').click();
  await until(async () => (await fs.readFile(startFile, 'utf8')) === raw.replace('500','750'), 'only duration changed');
  await visible(book, '已保存');
  await load(original);
  await book.getByText(/^1\s*行脚本/).first().waitFor();
  assert.deepEqual(await fs.readFile(startFile), original);
  step('Tab through legacy controls left no history. Changing duration preserved the flag expression, explicit false, comment and CRLF.');
}

async function checkDialogueForm(book, startFile) {
  const read = () => fs.readFile(startFile,'utf8');
  const initial = await read();
  const modal = book.locator('[data-dialogue-editor="true"]');
  const field = name => modal.getByLabel(name, { exact:true });
  const open = button(book, '创建短对话');
  const edit = button(book, '编辑短对话').first();
  await open.click();
  await modal.waitFor();
  assert.equal(await field('角色名').inputValue(),'');
  assert.equal(await field('插入位置').inputValue(),'0');
  assert.equal(await field('场景信息').inputValue(),'');
  assert.equal(await field('告别语').inputValue(), '');
  assert.equal(await field('结束选项').inputValue(), '结束对话');
  assert.equal(await field('互动范围').inputValue(), '仅匹配当前话题。不得修改游戏数据或执行指令。');
  for (const n of [1, 2]) {
    for (const name of ['名称', '匹配意图', '第 1 轮回复', '第 2 轮回复']) {
      assert.equal(await field(`话题 ${n} ${name}`).inputValue(), '');
    }
  }
  await button(modal, '加入草稿').click();
  await modal.getByRole('alert').waitFor();
  await field('角色名').fill('值班员');
  await field('场景信息').fill('值班员回答两个话题。');
  for (const n of [1,2]) {
    await field(`话题 ${n} 名称`).fill(`话题${n}`);
    for (const round of [1,2]) await field(`话题 ${n} 第 ${round} 轮回复`).fill(`回复${n}，第${round}轮。`);
  }
  await field('告别语').fill('再见。');
  await field('轮数').selectOption('1');
  assert.equal(await field('轮数').inputValue(),'2');
  await modal.getByText(/请先清空/).waitFor();
  await field('话题 2 名称').fill('话题1');
  await button(modal, '加入草稿').click();
  await modal.getByText(/不同的名称/).waitFor();
  await field('话题 2 名称').fill('话题2');
  await checkFieldContrast(field('角色名'));
  await snap(book,'short-dialogue');
  await help(book, 'dialogue', '编辑短对话');
  assert.equal(await field('话题 2 第 2 轮回复').inputValue(), '回复2，第2轮。');
  await (await focus(book)).evaluate(win => win.setContentSize(1024,680));
  await book.waitForFunction(() => window.innerWidth <= 1024);
  await button(modal, '加入草稿').focus();
  assert(await modal.evaluate(el => {
    const content = el.querySelector('[class*="_content_"]');
    return el.scrollWidth <= el.clientWidth + 1 && (!content || content.scrollWidth <= content.clientWidth + 1)
      && document.activeElement.getBoundingClientRect().bottom <= innerHeight;
  }));
  await snap(book,'short-dialogue-narrow');
  await button(modal, '加入草稿').click();
  await modal.waitFor({state:'hidden'});
  await (await focus(book)).evaluate(win => win.setContentSize(1460,900));
  assert.equal(await read(), initial);
  await edit.waitFor();
  await button(book,'保存脚本').click();
  await until(async () => (await read()).includes('回复2，第2轮。'),'stored dialogue');
  const saved = await read();
  assert.equal(saved.match(/ -dialogue=v1:/g)?.length,2);
  assert.equal(saved.match(/ -aiBranch=/g)?.length,2);
  assert.match(saved,/告别|再见。/);
  await snap(book,'short-dialogue-saved');
  await edit.click();
  assert.equal(await field('角色名').inputValue(),'值班员');
  assert(await field('轮数').isDisabled());
  const answer = field('话题 2 第 2 轮回复');
  await answer.fill('取消修改。');
  await answer.press('Escape');
  await modal.waitFor({state:'hidden'});
  await edit.click();
  assert.equal(await answer.inputValue(),'回复2，第2轮。');
  await answer.fill('替换回复。');
  await answer.press('Control+s');
  await modal.waitFor({state:'hidden'});
  assert.equal(await read(),saved);
  await button(book,'保存脚本').click();
  await until(async () => (await read()).includes('替换回复。'),'updated dialogue');
  assert.equal(await read(),saved.replace('回复2，第2轮。','替换回复。'));
  await button(book,'撤销').click();
  await button(book,'撤销').click();
  await button(book.locator('[data-source-start-line="0"]'),'结束游戏').waitFor();
  await button(book,'保存脚本').click();
  await until(async () => (await read()) === initial,'undo dialogue as one edit');
  step('Created and reopened a short dialogue. Refused data loss, cancelled changes, edited one reply without changing IDs, and undid both transactions.');
}

async function checkBlankBranches(title, startFile) {
  const search = library.getByLabel('查找作品');
  const open = async () => {
    await search.fill(title);
    const book = await opened(() => library.getByRole('link', { name: '编辑', exact: true }).click());
    await book.emulateMedia({ colorScheme: null });
    await book.getByRole('tab', { name: '导出', exact: true }).waitFor({ timeout: 45000 });
    await (await focus(book)).evaluate(win => { win.unmaximize(); win.setContentSize(1460, 900); });
    if (!await button(book, '添加对白').isVisible()) {
      await button(book, '打开 start.txt').waitFor();
      await snap(book, 'new-editor');
      await button(book, '打开 start.txt').click();
    }
    await button(book, '添加对白').waitFor();
    return book;
  };
  let book = await open();
  await book.getByText(/^1\s*行脚本/).first().waitFor();
  await snap(book, 'blank-editor');
  if (!upgrade) await checkDialogueForm(book, startFile);
  if (!upgrade) book = await checkDraftConflict(book, startFile, open);
  if (!upgrade) await checkFieldNavigation(book, startFile);
  await checkCommandFiles(book, startFile);
  await checkCommandKeys(book, startFile);
  const position = book.getByLabel('分支插入位置');
  const first = book.locator('[data-source-start-line="0"]');
  const before = await fs.readFile(startFile);
  if (!await button(book, '分支选择').isVisible()) await book.getByRole('tab', { name: '添加语句', exact: true }).click();
  await button(book, '分支选择').press('Enter');
  assert.equal(await position.inputValue(), '0');
  await button(book.getByRole('dialog').filter({ has: position }), '取消').click();
  await position.waitFor({ state: 'hidden' });
  assert.deepEqual(await fs.readFile(startFile), before);
  await button(first, '本句前插入句子').press('Enter');
  const commandSearch = book.getByRole('searchbox', { name: '查找语句' });
  await commandSearch.fill('choose');
  await commandSearch.press('Enter');
  assert.equal(await position.inputValue(), '0');
  const end = await position.locator('option').filter({ hasText: '结束游戏' }).getAttribute('value');
  assert.ok(end && end !== 'end');
  await position.selectOption(end);
  await checkFieldContrast(book.getByLabel('选项 1 文字', { exact: true }));
  await snap(book, 'blank-wizard');
  for (const [n, label, speaker, line] of [[1, '选项一', '角色甲', '第一句对白。'], [2, '选项二', '角色乙', '第二句对白。']]) {
    const field = key => book.getByLabel('选项 ' + n + ' ' + key, { exact: true });
    for (const [key, value] of [['文字', label], ['说话人', speaker], ['对白', line]]) {
      assert.equal(await field(key).inputValue(), '');
      await field(key).fill(value);
    }
  }
  await button(book, '创建并加入草稿').click();
  await position.waitFor({ state: 'hidden' });
  await button(book, '保存脚本').click();
  const read = () => fs.readFile(startFile, 'utf8');
  await until(async () => (await read()).includes('第二句对白。'), 'save regular branch');
  const saved = await read();
  const keys = [...saved.matchAll(/^label:(mn_branch_[0-9a-f]{32}_(?:[12]|merge));/gm)].map(match => match[1]);
  assert.equal(keys.length, 3);
  await visible(book, '分支 1 · 第 2 行');
  await visible(book, '分支 2 · 第 5 行');
  assert.doesNotMatch(await book.locator('body').innerText(), /mn_branch_[a-f0-9]{32}/);
  await book.getByText(/^9\s*行脚本/).first().waitFor();
  await snap(book, 'blank-branch');
  const optionName = book.getByLabel('选项 1 名称', { exact: true });
  await optionName.fill('选项一:新目标');
  await optionName.blur();
  assert.equal(await optionName.getAttribute('aria-invalid'), 'true');
  await optionName.press('Escape');
  assert.equal(await optionName.inputValue(), '选项一');
  assert.equal(await read(), saved);
  step('Both branch entry points used the insertion row. Cancel and an invalid option label kept the original script and target.');

  const pick = book.getByRole('button', { name: '选择跳转目标', exact: true }).first();
  await pick.click();
  const manual = book.getByRole('dialog').filter({ hasText: '输入任意标签' }).getByRole('textbox');
  await manual.fill('  中文结局  ');
  const prevented = await manual.evaluate(input => {
    input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, isComposing: true, keyCode: 229 });
    input.dispatchEvent(event);
    input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
    return event.defaultPrevented;
  });
  assert.equal(prevented, false);
  assert.equal(await manual.inputValue(), '  中文结局  ');
  assert(await manual.isVisible());
  await manual.press('Escape');
  await manual.waitFor({ state: 'hidden' });
  assert.equal(await read(), saved);
  assert(await button(book, '保存脚本').isDisabled());
  step('IME confirmation retained the manual Chinese label. Escape cancelled without changing the saved target.');

  const label = book.locator('details').filter({ has: book.locator('summary[title="' + keys[0] + '"]') });
  await label.locator('summary').click();
  assert.equal(await label.locator('input').inputValue(), keys[0]);
  await label.locator('summary').click();
  await button(book, '创建选择分支').click();
  await position.waitFor();
  assert.doesNotMatch((await position.locator('option').allTextContents()).join('\n'), /mn_branch_/);
  await book.keyboard.press('Escape');
  await position.waitFor({ state: 'hidden' });

  const openForm = async (page, action) => {
    await button(page, action + '自由表达').click();
    const dialog = page.locator('[data-makenovel-ai-branch-editor]');
    const fields = [
      dialog.getByPlaceholder('需要识别的玩家意图'), dialog.getByPlaceholder('与判断有关的场景信息'),
      dialog.getByLabel('选项一的匹配意图'), dialog.getByLabel('选项二的匹配意图'),
    ];
    await fields[0].waitFor();
    const prompts = await Promise.all(fields.map(field => field.inputValue()));
    const text = await dialog.innerText();
    assert.doesNotMatch(text, /mn_branch_[a-f0-9]{32}/);
    assert.match(text, /分支 1 · 第 2 行/);
    assert.match(text, /分支 2 · 第 5 行/);
    return { dialog, fields, prompts };
  };
  const draft = await openForm(book, '添加');
  assert.deepEqual(draft.prompts, ['', '', '', '']);
  assert.equal(await draft.dialog.getByPlaceholder('无法判断时向玩家显示的问题').inputValue(), '请补充说明，或直接选择选项。');
  for (const field of draft.fields) await checkFieldContrast(field);
  await snap(book, 'ai-blank');
  for (const field of draft.fields) await field.fill('尚未应用的输入');
  await button(draft.dialog, '取消').click();
  assert.equal(await read(), saved);
  await menu(book, '窗口', '外观', '深色');
  await book.waitForFunction(() => document.documentElement.classList.contains('dark'));
  const next = await openForm(book, '添加');
  for (const field of next.fields) await checkFieldContrast(field);
  await snap(book, 'ai-dark');
  assert.deepEqual(next.prompts, draft.prompts);
  const values = ['识别路线选择', '有两项可选。', '指定第一项', '指定第二项'];
  for (const [index, field] of next.fields.entries()) await field.fill(values[index]);
  await button(next.dialog, '应用到草稿').click();
  await menu(book, '窗口', '外观', '浅色');
  await book.waitForFunction(() => !document.documentElement.classList.contains('dark'));
  await button(book, '保存脚本').click();
  await until(async () => (await read()).includes('-aiBranch'), 'save own prompts');
  const updated = await read();
  assert.equal(updated.split(' -aiBranch=')[0], saved.split(';')[0]);
  assert.equal(updated.slice(updated.indexOf('\n')), saved.slice(saved.indexOf('\n')));
  const config = JSON.parse(updated.split(' -aiBranch=')[1].split(';')[0]);
  assert.deepEqual(config.routes.map(row => row.target), keys.slice(0, 2));
  assert.doesNotMatch(updated, /第 [25] 行|尚未应用的输入/);
  await until(() => button(book, '保存脚本').isDisabled(), 'saved status');
  await closeWindow(book);
  await focus(library);
  const reopened = await open();
  const verified = await openForm(reopened, '编辑');
  assert.deepEqual(verified.prompts, values);
  await snap(reopened, 'ai-saved');
  await button(verified.dialog, '取消').click();
  await closeWindow(reopened);
  assert.equal(await read(), updated);
  step('Empty prompts in a regular project, readable branch targets, cancel, apply, save and reopen with unchanged labels.');
}

async function checkCliCreation(title, created) {
  // The packaged CLI receives no development Node, PATH or repository hints.
  const resources = path.resolve(studio, 'resources');
  const node = path.join(resources, 'node/node.exe');
  const cli = path.join(resources, 'author-tools/cli.mjs');
  const origin = 'http://127.0.0.1:' + port;
  function runCli(command, ...args) {
    const stdout = execFileSync(node, [cli, command, '--origin', origin, ...args], {
      env: packagedEnvironment(env), cwd: resources, encoding: 'utf8', windowsHide: true, timeout: 75000,
    });
    return JSON.parse(stdout);
  }

  // Never issue a creation request if Studio resolved a different library.
  const doctor = runCli('doctor', '--game', title);
  assert.equal(doctor.connected, true);
  assert.equal(await fs.realpath(doctor.profile.activeUserDataRoot), await fs.realpath(author));
  const workspace = runCli('workspace');
  assert.equal(workspace.creation.project, true);
  assert.equal(workspace.workspaceId, doctor.source.workspaceId);
  const otherTitle = '命令行作品';
  const receipt = runCli('create-project', '--workspace', workspace.workspaceId,
    '--game', 'cli-blank', '--title', otherTitle);
  assert.equal(receipt.created, true);
  const source = runCli('source', '--game', 'cli-blank');
  assert.equal(source.workspaceId, workspace.workspaceId);
  assert.equal(source.revision, receipt.starter.revision);
  assert.equal(source.text, 'end;\n');

  const other = path.join(author, 'games', 'cli-blank', 'game');
  const config = await fs.readFile(path.join(created, 'config.txt'), 'utf8');
  const alternate = await fs.readFile(path.join(other, 'config.txt'), 'utf8');
  assert(!config.includes(receipt.gameKey));
  assert.equal(alternate, config.replace('Game_name:' + title + ';', 'Game_name:' + otherTitle + ';')
    .replace(/Game_key:[^;]+;/, 'Game_key:' + receipt.gameKey + ';'));
  assert.deepEqual(await fs.readdir(path.join(other, 'scene')), ['start.txt']);
  for (const name of ['background', 'bgm', 'figure', 'se', 'video', 'vocal']) {
    assert.deepEqual(await fs.readdir(path.join(other, name)), []);
  }
  const animations = await snapshot(path.join(created, 'animation'));
  sameHashes(await snapshot(path.join(other, 'animation')), animations, '命令行新作的通用动画');
  result.cliCreation = { verified: true, animations: Object.keys(animations).length };
  step('Packaged CLI verified the isolated library. Its blank project matched the Studio settings, source, empty media and animations with a separate key.');
}

async function createRegularBook(existingTitle) {
  const title = '新建项目';
  const created = path.join(author, 'games', title, 'game');
  await focus(library);
  await button(library, '新建作品').click();
  const field = label => library.getByRole('textbox', { name: label, exact: true });
  assert.equal(await field('作品名称').inputValue(), '');
  if (existingTitle) await field('作品名称').fill(existingTitle);
  const submit = button(library, '创建');
  assert(await submit.isDisabled());
  await field('作品名称').fill(title);
  assert.equal(await field('目录名称').inputValue(), title);
  await snap(library, 'new-book');
  await submit.click();
  await button(library, '预览《' + title + '》').waitFor();
  assert.equal(await fs.readFile(path.join(created, 'scene/start.txt'), 'utf8'), 'end;\n');
  for (const dir of ['background', 'bgm', 'figure', 'se', 'video', 'vocal']) {
    assert.deepEqual(await fs.readdir(path.join(created, dir)), []);
  }
  assert.match(await fs.readFile(path.join(created, 'config.txt'), 'utf8'), /Game_key:makenovel-[a-f0-9-]{36};/);
  if (!blank && studio !== '--development' && process.platform === 'win32') await checkCliCreation(title, created);
  return { title, created };
}

async function createBlankProject() {
  const original = await fs.readFile(scene);
  const { title, created } = await createRegularBook('练习项目');
  assert.deepEqual(await fs.readFile(scene), original);
  await button(library, '封面视图').click();
  await button(library, '紧凑列表').waitFor();
  await menu(library, '窗口', '外观', '浅色');
  await library.waitForFunction(() => !document.documentElement.classList.contains('dark'));
  await editor.waitForFunction(() => !document.documentElement.classList.contains('dark'));
  await editor.waitForFunction(() => !document.querySelector('#gamePreviewIframe').contentWindow.matchMedia('(prefers-color-scheme: dark)').matches);
  await editor.waitForFunction(() =>
    getComputedStyle(document.querySelector('.monaco-editor .monaco-editor-background')).backgroundColor === 'rgb(255, 255, 255)');
  await snap(library, 'library-populated');
  // Keep the editor in the background until its theme checks above have passed.
  await focus(editor);
  await editor.waitForFunction(() => document.visibilityState === 'visible');
  await snap(editor, 'editor-light');
  await help(library, 'library');
  await focus(library);
  await checkBlankBranches(title, path.join(created, 'scene/start.txt'));
  assert.deepEqual(await fs.readFile(scene), original);
  step('Created a regular blank project through the Studio menu, refused a duplicate, and changed both windows to light mode.');
}

async function checkStudioUpgrade() {
  const version = async root => JSON.parse(await fs.readFile(path.join(root, 'resources/app/package.json'), 'utf8')).version;
  const from = await version(previousStudio), to = await version(studio);
  assert(from && to && from !== to, 'Use two different Studio versions for upgrade acceptance');
  result.upgrade = { from, to };
  const { createUpgradeBook, exerciseUpgradeForm } = await import('./studio-upgrade.mjs');
  const fixture = await createUpgradeBook(author);
  async function openExisting(previous) {
    const book = await opened(() => library.evaluate(title => window.makenovelDesktop.openProject(title), fixture.title));
    await book.getByRole('tab', { name: '导出', exact: true }).waitFor({ timeout: 45000 });
    await (await focus(book)).evaluate(win => { win.unmaximize(); win.setContentSize(1460, 900); });
    await exerciseUpgradeForm(book, fixture, { previous, snap, until });
    await closeWindow(book);
    await focus(library);
  }

  await startStudio({ previous: true });
  await openExisting(true);
  await stop();
  const before = await snapshot(fixture.game);
  result.savedBefore = before;
  step(from + ' saved five author-supplied fields in a project with its own artwork, style and identifiers.');

  await startStudio();
  const welcome = library.locator('section[aria-label="新手教程"]');
  await button(library, '新建作品').waitFor();
  if (await welcome.isVisible()) {
    await library.keyboard.press('Escape');
    await welcome.waitFor({ state: 'detached' });
  }
  await button(library, '预览《' + fixture.title + '》').waitFor();
  await openExisting(false);
  sameHashes(await snapshot(fixture.game), before, 'Opening the previous project and cancelling edits');
  step(to + ' read the same prompts without using them as placeholders. Cancel kept the project files intact.');

  const { title, created } = await createRegularBook(fixture.title);
  assert.doesNotMatch(await fs.readFile(path.join(created, 'config.txt'), 'utf8'), /independent-previous-studio|自绘|守灯|旧版作品/);
  const newScene = path.join(created, 'scene/start.txt');
  await checkBlankBranches(title, newScene);
  const text = await fs.readFile(newScene, 'utf8');
  for (const value of fixture.prompts) assert(!text.includes(value));
  await stop();
  result.savedAfter = await snapshot(fixture.game);
  sameHashes(result.savedAfter, before, 'Previous project after creating and editing a separate book');
  step('Verified all ' + Object.keys(before).length + ' original files. No author text, key or media crossed into the new project.');
}

// Exercise the actual paired Player and its single-instance forwarding path.
// Redirect only user data and network for the second process. For separate
// distributions, capture the OS association handoff without invoking it.
async function checkPackHandoff(page, file, ready) {
  const cwd = path.resolve(player);
  const paired = path.basename(path.resolve(studio)) === 'Studio' &&
    cwd === path.resolve(studio, '../Player');
  const profile = folder('handoff-profile');
  const args = ['--user-data-dir=' + profile, proxy];
  const exe = path.join(cwd, 'MakeNovel Player.exe');
  let reader;
  try {
    if (paired) {
      reader = await _electron.launch({ executablePath: exe, cwd, env: packagedEnvironment(env), args, timeout: 60000 });
      assert.equal(await reader.evaluate(({ app }) => app.getPath('userData')), profile);
      reader.on('window', page => watch(page));
      const shelf = await reader.firstWindow();
      await shelf.locator('#guide').waitFor();
    }
    await app.evaluate(({ shell }, { exe, file, args, paired, cwd }) => {
      const child = process.getBuiltinModule('node:child_process');
      const { spawn } = child, { openPath } = shell;
      globalThis.handoff = { associated: [], paired: [] };
      globalThis.resetHandoff = () => { child.spawn = spawn; shell.openPath = openPath; };
      shell.openPath = async target => { globalThis.handoff.associated.push(target); return ''; };
      child.spawn = (target, argv, options) => {
        if (!paired || target !== exe || argv.length !== 1 || argv[0] !== file || options.shell !== false || options.cwd !== cwd) {
          throw new Error('Unexpected Player launch.');
        }
        globalThis.handoff.paired.push([target, ...argv]);
        return spawn(target, [...args, ...argv], options);
      };
    }, { exe, file, args, paired, cwd });
    await page.locator('#play').click();
    await ready();
    assert.equal(await page.locator('#feedback').innerText(), '');
    const targets = await app.evaluate(() => globalThis.handoff);
    assert.deepEqual(targets, paired ? { associated: [], paired: [[exe, file]] } : { associated: [file], paired: [] });
    result.packHandoff = targets;
    if (reader) {
      const game = await until(() => reader.windows().find(w => w.url().startsWith('mnplay:')), 'forwarded pack');
      await game.locator('.html-body__title-enter').waitFor({ timeout: 30000 });
      // The shell records the book only after loadURL has completed.
      const recentPath = path.join(profile, 'recent.json');
      await until(() => exists(recentPath), 'Player shelf update');
      const recent = JSON.parse(await fs.readFile(recentPath, 'utf8'));
      assert.deepEqual(recent.entries.map(row => row.path), [file]);
      await game.locator('.html-body__title-enter').click();
      await game.getByRole('button', { name: /^(开始游戏|Start Game)$/i }).waitFor();
      const shelf = reader.windows().find(w => w !== game);
      await closeWindow(game, () => key(game, 'F10', [], reader));
      await shelf.locator('#books strong').filter({ hasText: path.basename(project) }).first().waitFor();
      await reader.close();
      reader = null;
      step('Studio launched the suite Player with no file association. The running isolated Player received the pack and returned to the shelf.');
    } else step('Separate Studio requested the OS association for the exact verified pack. No system association was changed.');
  } finally {
    await app.evaluate(() => globalThis.resetHandoff?.());
    if (reader) await reader.evaluate(({ app }) => app.exit(1)).catch(() => {});
  }
}

async function checkBlankJourney() {
  await startStudio();
  const welcome = library.locator('section[aria-label="新手教程"]');
  await welcome.waitFor();
  await library.keyboard.press('Escape');
  await welcome.waitFor({ state: 'detached' });
  await library.locator('section[aria-label="空作品库"]').waitFor();
  const { title, created } = await createRegularBook();
  assert.equal(path.dirname(created), project);
  assert(!await exists(path.join(author, 'games/练习项目')));
  async function openBook() {
    await library.getByLabel('查找作品').fill(title);
    editor = await opened(() => library.getByRole('link', { name: '编辑', exact: true }).click());
    await editor.getByRole('tab', { name: '导出', exact: true }).waitFor({ timeout: 45000 });
    assert.equal(await lesson().count(), 0);
  }
  await openBook();
  await (await focus(editor)).evaluate(win => { win.unmaximize(); win.setContentSize(1460, 900); });
  if (!await button(editor, '添加对白').isVisible()) await button(editor, '打开 start.txt').click();
  await button(editor, '添加对白').waitFor();
  await snap(editor, 'regular');
  const { checkRibbon } = await import('./studio-ribbon.mjs');
  await checkRibbon({ editor, scene, result, button, snap, until, resizeProduction });
  step('Started in an empty library. Closed onboarding, opened a blank project and checked its ribbon at ten sizes, in two languages and in system colors.');
  await writeDialogues();
  await arrangeStage();
  await createBranch();
  await tryPreview();
  const saved = await fs.readFile(scene);
  await closeWindow(editor);
  await stop();
  await startStudio();
  await openBook();
  assert.deepEqual(await fs.readFile(scene), saved);
  const { publishBlank } = await import('./studio-blank.mjs');
  const pack = await publishBlank({ app, editor, project, folder, result, button, accept, opened, menu, snap, step, closeWindow, focus,
    handoff: checkPackHandoff });
  assert.deepEqual(await fs.readFile(scene), saved);
  await stop();
  await playPublishedWindows(pack);
  await playDelivered(pack);
}

async function checkStudioAndPlayer() {
  await createLesson();
  await writeStory();
  await tryPreview();
  const file = await createPack();
  if (studio !== '--development') await tryWebRelease();
  await stop();
  if (result.web) {
    const { checkPublishedWeb } = await import('./web-published.mjs');
    result.hostedWeb = await checkPublishedWeb({ directory: result.web, folder });
    step('Served the released website on loopback. Checked a nested path, corrupt file, restart, continue, quick load and both endings without an editor connection.');
  }
  if (result.zip) {
    await playPublishedWindows(file);
    const { checkReaderDelivery } = await import('./reader-handoff.mjs');
    assert.deepEqual(Object.keys(result.readerChecks), twoExtractions ? ['pack', 'zip'] : ['pack', 'directory', 'zip']);
    result.readerVerified = await checkReaderDelivery(readerDeliveries.map(item => ({
      ...item, directory: item.kind === 'zip' ? result.extracted : item.kind === 'directory' ? result.directory : undefined,
    })), snap);
    assert.equal(result.readerVerified.filter(item => item.sha256).length, 3);
    assert.equal(result.readerVerified.filter(item => item.count).length, twoExtractions ? 1 : 2);
    step('Checked the actual pack, credits, Windows ZIP and game folders on the offline reader pages after closing Studio.');
  }
  if (player) {
    await playDelivered(file);
    await finishLesson();
    await checkOfflineReview();
    await createBlankProject();
  }
}

try {
  if (denial) {
    result.simulation = await denial.prepareCopyDenial(path.resolve(studio), run);
    step('Verified the disposable Studio copy before simulating two denied writes. Real directory export is checked separately.');
  }
  if (upgrade) await checkStudioUpgrade();
  else if (independentEditor) {
    const check = templates ? (await import('./studio-templates.mjs')).checkTemplates
      : flowchart ? (await import('./studio-flowchart.mjs')).checkFlowchart : (await import('./studio-json.mjs')).checkJson;
    await check({
      author, studio, folder, result, button, snap, step, until, focus, stop, menu, opened, closeWindow, resizeProduction,
      accept, calls, stageText, advance, help, key, openGame, zipOnly, extractDelivery,
      openPack: editorWithPack && player ? async file => {
        await stop();
        const cwd = path.resolve(player);
        const shelf = await launch({ cwd, executablePath: path.join(cwd, 'MakeNovel Player.exe'), env,
          args: ['--user-data-dir=' + folder('player'), proxy, file] });
        return until(() => app.windows().find(page => page !== shelf), 'Player window');
      } : null,
      async start() {
        await startStudio();
        await button(library, '新建作品').waitFor();
        const welcome = library.locator('section[aria-label="新手教程"]');
        if (await welcome.isVisible()) {
          await library.keyboard.press('Escape');
          await welcome.waitFor({ state: 'detached' });
        }
        return library;
      },
    });
  }
  else if (customEngine) {
    const { checkProjectEngine } = await import('./studio-project-engine.mjs');
    await checkProjectEngine({
      studio, project, folder, snap, step, button, opened, menu, accept, closeWindow, stop, result,
      extractDelivery, openGame, play, savedClose, resumeIn, zipOnly,
      async start() {
        await startStudio();
        await button(library, '新建作品').waitFor();
        const welcome = library.locator('section[aria-label="新手教程"]');
        if (await welcome.isVisible()) {
          await library.keyboard.press('Escape');
          await welcome.waitFor({ state: 'detached' });
        }
        editor = await opened(() => library.getByRole('link', { name: '编辑', exact: true }).click());
        await editor.getByRole('tab', { name: '导出', exact: true }).waitFor({ timeout: 45000 });
        return { app, editor };
      },
    });
  }
  else if (blank) await checkBlankJourney();
  else if (production) {
    const { checkProduction } = await import('./studio-production.mjs');
    await checkProduction({
      author, project, scene, folder, result, button, help, visible, step, snap, until, opened, resizeProduction,
      closeWindow, menu, accept, stop, stageText, advance, focus, calls, checkProductionExports, packaged: studio !== '--development',
      async selectReplacement(filename) {
        await app.evaluate(({dialog}, filename) => {
          dialog.showOpenDialog = async (...args) => args.at(-1).title === '选择替换素材'
            ? { canceled:false,filePaths:[filename] } : { canceled:true };
        },filename);
      },
      async open() {
        await startStudio();
        await app.evaluate(({dialog},filePath) => {
          dialog.showSaveDialog = async (...args) => args.at(-1).title === '导出素材检查清单'
            ? {canceled:false,filePath} : {canceled:true};
        },folder('review.json'));
        await button(library, '新建作品').waitFor();
        const welcome = library.locator('section[aria-label="新手教程"]');
        if (await welcome.isVisible()) {
          await library.keyboard.press('Escape');
          await welcome.waitFor({ state: 'detached' });
        }
        editor = await opened(() => library.evaluate(name => window.makenovelDesktop.openProject(name), path.basename(project)));
        await editor.getByRole('tab', { name: '导出', exact: true }).waitFor({ timeout: 45000 });
        await resizeProduction(editor, 1420, 890);
        const start = button(editor, '打开 start.txt');
        await start.or(button(editor, '添加对白')).first().waitFor();
        if (await start.isVisible()) await start.click();
        await button(editor, '添加对白').waitFor();
        return editor;
      },
    });
  }
  else await checkStudioAndPlayer();
  await stop();
  assert(!result.dialogs.some(item => item.sync), 'Exercise should finish with no unresolved draft');
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.external, []);
  result.passed = true;
} catch (error) {
  result.failure = error.stack;
  if (app) {
    for (const [i, page] of app.windows().entries()) {
      await page.screenshot({ path: folder('failure-' + i + '.png'), timeout: 3000, scale: 'css' }).catch(() => {});
      console.log(page.url(), (await page.locator('body').innerText({ timeout: 1000 }).catch(() => '')).slice(0, 550));
    }
    console.log(await calls().catch(() => []));
  }
  throw error;
} finally {
  try { await stop(); }
  finally { await fs.writeFile(folder('result.json'), JSON.stringify(result, null, 2)); }
}

/** Template review, simultaneous edits, offline recovery and the game configuration entry point. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { sameHashes, snapshot } from '../../desktop/deliver-export.cjs';

// End an isolated writer immediately after a real rename. Bypass cleanup to leave
// both the original lock claim and the on-disk transaction for a fresh Studio.
const here = fileURLToPath(import.meta.url);
const interrupted = '项目四', published = '项目五';
async function stopWriter(backend, author, id) {
  const relative = path.relative(path.resolve(path.dirname(here), '../../.scratch/studio-experience'), await fs.realpath(author));
  assert.match(relative.replaceAll('\\', '/'), /^run-[A-Za-z0-9]{6}\/(?:作品 #100% %20|author)$/);
  assert.ok([interrupted, published].includes(id));
  const game = path.join(author, 'games', id, 'game');
  const current = path.join(game, 'template');
  assert.equal(await fs.readFile(path.join(game, 'config.txt'), 'utf8'), configText(id));
  const load = createRequire(path.join(backend, 'package.json'));
  const { UserDataService } = load('./dist/src/Modules/user-data/user-data.service.js');
  const { WebgalFsService } = load('./dist/src/Modules/webgal-fs/webgal-fs.service.js');
  const { ManageTemplateService } = load('./dist/src/Modules/manage-template/manage-template.service.js');
  UserDataService.state = { activeUserDataRoot: author };
  const service = new ManageTemplateService(console, new WebgalFsService(console));
  const template = '样式 方案';
  const review = await service.applyTemplateToGame(template, id, { operation: 'apply', mode: 'preview' });
  assert.ok(review.planHash && review.changed && !review.committed);
  const rename = fs.rename;
  fs.rename = async (from, to) => {
    await rename(from, to);
    if (id === interrupted && from === current && path.basename(to) === 'before') process.exit(81);
    if (id === published && to === current && path.basename(from) === 'next') process.exit(82);
  };
  await service.applyTemplateToGame(template, id, { operation: 'apply', mode: 'commit', expectedPlanHash: review.planHash });
  throw new Error('Expected an interrupted template change');
}
const configText = id => 'Game_name:' + id + ';\nGame_key:template-' + id + ';\nDefault_Language:zh_CN;\n';
if (process.argv[1] === here && process.argv[2] === '--stop-template-writer') {
  await stopWriter(...process.argv.slice(3));
}

async function makeTemplate(root, name, original = false) {
  await fs.mkdir(path.join(root, 'assets'), { recursive: true });
  await fs.mkdir(path.join(root, 'Stage', 'TextBox'), { recursive: true });
  await fs.mkdir(path.join(root, 'Stage', 'Choose'));
  await fs.mkdir(path.join(root, 'UI', 'Title'), { recursive: true });
  const files = {
    'template.json': JSON.stringify({ name }),
    'Stage/TextBox/textbox.scss': '.readTextOuter { color: ' + (original ? '#354254' : '#343e4e') + '; }\n',
    'Stage/Choose/choose.scss': '\n',
    'UI/Title/title.scss': '\n',
    [original ? 'assets/原稿.dat' : 'assets/样式.dat']: Buffer.from([0, 255, name.length]),
  };
  for (const [file, bytes] of Object.entries(files)) await fs.writeFile(path.join(root, file), bytes, { flag: 'wx' });
}

export async function checkTemplates({ author, studio, folder, result, button, snap, step, until, focus,
  stop, menu, opened, closeWindow, start, help }) {
  const games = path.join(author, 'games');
  const serviceRoot = studio === '--development'
    ? path.resolve('vendor/WebGAL_Terre/packages/terre2')
    : path.resolve(studio, 'resources/services/terre');
  const templates = path.join(author, 'templates');
  const first = '排版 甲', second = '排版 乙';
  const location = id => path.join(games, id, 'game');
  const theme = id => path.join(location(id), 'template');
  const sourceName = '样式%20方案';
  const literal = path.join(author, 'templates', sourceName);
  const spaced = path.join(author, 'templates', '样式 方案');
  await makeTemplate(literal, '阅读样式');
  await makeTemplate(spaced, '备用样式');
  const hidden = path.join(templates, '已用目录');
  await fs.mkdir(hidden);
  await fs.writeFile(path.join(hidden, '设计稿'), '保留');
  const baseline = await snapshot(literal);
  const reserved = await snapshot(spaced);
  const scene = '旁白:核对界面。;\nend;\n';
  for (const id of [first, second, '项目一', '项目二', '项目三', '项目四', '项目五']) {
    await makeTemplate(theme(id), '原有样式', true);
    await fs.mkdir(path.join(location(id), 'scene'));
    await fs.writeFile(path.join(location(id), 'config.txt'), configText(id));
    await fs.writeFile(path.join(location(id), 'scene', 'start.txt'), scene);
  }
  const original = await snapshot(theme(first));
  const dialog = page => page.getByRole('dialog').filter({ has: page.getByRole('button', { name: /取消|关闭/ }) }).last();
  const finish = async panel => {
    await button(panel, '关闭').click();
    await panel.waitFor({ state: 'hidden' });
  };
  const verify = async (id, expected) => {
    sameHashes(await snapshot(theme(id)), expected, id);
    assert.equal(await fs.readFile(path.join(location(id), 'config.txt'), 'utf8'), configText(id));
    assert.equal(await fs.readFile(path.join(location(id), 'scene', 'start.txt'), 'utf8'), scene);
  };
  const layout = async panel => {
    const status = await panel.evaluate(el => ({
      horizontal: el.scrollWidth - el.clientWidth,
      outside: [...el.querySelectorAll('button')].filter(button => {
        const { left, top, bottom, right } = button.getBoundingClientRect();
        return left < 0 || top < 0 || right > innerWidth + 1 || bottom > innerHeight + 1;
      }).map(button => button.innerText),
    }));
    assert.ok(status.horizontal <= 1, JSON.stringify(status));
    assert.deepEqual(status.outside, []);
  };

  let library = await start();
  await menu(library, '窗口', '外观', '深色');
  await until(async () => (await library.evaluate(() => window.makenovelDesktop.studio('state'))).theme === 'dark', 'dark mode');
  await library.getByRole('tab', { name: '模板', exact: true }).click();
  await help(library, 'templates', '应用到作品');
  await help(library, 'templates', '模板历史', () => button(library, '帮助中心').click());
  await library.getByRole('tab', { name: '作品', exact: true }).click();
  await help(library, 'library', '新建作品');

  // Reproduce F1 between navigation and the dashboard render. pushState
  // updates the real window address without delivering hashchange yet.
  const oldTab = library.getByRole('tab', { name: '作品', exact: true, selected: true });
  await oldTab.waitFor();
  const previous = library.url();
  await library.evaluate(() => history.pushState(history.state, '', '#/dashboard/template'));
  await library.waitForURL(url => url.hash === '#/dashboard/template');
  assert(await oldTab.isVisible());
  await help(library, 'templates', '应用到作品');
  assert(await oldTab.isVisible());
  await library.evaluate(oldURL => window.dispatchEvent(
    new HashChangeEvent('hashchange', { oldURL, newURL: location.href }),
  ), previous);
  await library.getByRole('tab', { name: '模板', exact: true, selected: true }).waitFor();
  const collection = library.getByRole('region', { name: '模板库' });
  await button(collection, '新建模板').click();
  const form = dialog(library);
  await form.getByLabel('模板名称').fill('新排版');
  const dir = form.getByLabel('模板目录');
  await dir.fill('已用目录');
  await button(form, '创建').click();
  await form.getByText(/目录已存在/).waitFor();
  assert.equal(await form.getByLabel('模板名称').inputValue(), '新排版');
  assert.deepEqual(await fs.readdir(hidden), ['设计稿']);
  assert.equal(await fs.readFile(path.join(hidden, '设计稿'), 'utf8'), '保留');
  await dir.fill('新建 %20');
  await dir.press('Enter');
  await form.waitFor({ state: 'hidden' });
  await button(collection, '管理模板《新排版》').waitFor();
  assert.equal(JSON.parse(await fs.readFile(path.join(templates, '新建 %20', 'template.json'), 'utf8')).name, '新排版');
  await button(collection, '管理模板《阅读样式》').click();
  await library.getByRole('menuitem', { name: '复制模板' }).click();
  await form.getByLabel('模板名称').fill('排版副本');
  await form.getByLabel('模板目录').fill('复制 #1');
  await snap(library, 'template-copy');
  await button(form, '创建副本').click();
  await form.waitFor({ state: 'hidden' });
  await button(collection, '管理模板《排版副本》').waitFor();
  const copy = path.join(templates, '复制 #1');
  const fileMap = await snapshot(copy);
  const meta = JSON.parse(await fs.readFile(path.join(copy, 'template.json'), 'utf8'));
  assert.equal(meta.name, '排版副本');
  assert.ok(meta.id);
  sameHashes({ ...fileMap, 'template.json': baseline['template.json'] }, baseline, 'Copied template assets');
  sameHashes(await snapshot(literal), baseline, 'Source after copy');
  const Zip = createRequire(path.join(serviceRoot, 'package.json'))('adm-zip');
  const archive = new Zip();
  archive.addFile('template.json', Buffer.from(JSON.stringify({ name: '导入样式' })));
  archive.addFile('assets/原件.dat', Buffer.from([3, 1, 4, 9, 0]));
  const zip = { name: '样式.zip', mimeType: 'application/zip', buffer: archive.toBuffer() };
  const uploader = collection.locator('input[type=file]');
  await uploader.setInputFiles(zip);
  await button(collection, '管理模板《导入样式》').waitFor();
  await uploader.setInputFiles(zip);
  await library.getByText(/未能导入，请检查模板 ZIP/).first().waitFor();
  assert.deepEqual(await fs.readFile(path.join(templates, '导入样式', 'assets', '原件.dat')), Buffer.from([3, 1, 4, 9, 0]));
  step('Created from the default template without merging a hidden directory, cloned a named template and imported a ZIP once.');
  await button(collection, '刷新模板').click();
  await collection.locator('[id="' + sourceName + '"]').getByText('编辑模板', { exact: true }).click();
  const apply = button(library, '应用到作品');
  await apply.waitFor();
  const preview = await library.locator('#templatePreviewIframe').evaluate(async iframe => {
    const read = async rel => {
      const response = await fetch(new URL(rel, iframe.src));
      if (!response.ok) throw new Error(rel + ' ' + response.status);
      return response.text();
    };
    return { name: JSON.parse(await read('game/template/template.json')).name, config: await read('game/config.txt') };
  });
  assert.equal(preview.name, '阅读样式');
  assert.match(preview.config, /Title_img:preview\.svg;/);
  assert.doesNotMatch(preview.config, /\.mp3/);
  await apply.click();
  let panel = dialog(library);
  await panel.getByLabel('筛选作品').waitFor();
  assert.equal(await panel.locator('input:checked').count(), 0);
  assert.ok(await button(panel, '检查改动').isDisabled());
  await panel.getByLabel('筛选作品').fill('排版');
  assert.equal(await panel.getByRole('checkbox').count(), 2);
  const box = panel.getByRole('checkbox', { name: /排版 甲/ });
  await box.focus();
  await box.press('Space');
  await panel.getByRole('checkbox', { name: /排版 乙/ }).check();
  await snap(library, 'template-select');
  await button(panel, '检查改动').click();
  await button(panel, '应用到 2 个作品').waitFor();
  await panel.locator('summary').first().click();
  await panel.getByText('assets/原稿.dat', { exact: true }).first().waitFor();
  await layout(panel);
  await snap(library, 'template-review');
  for (const id of [first, second]) await verify(id, original);
  sameHashes(await snapshot(literal), baseline, 'Review must not rewrite the source');
  step('Reviewed file changes for two selected projects. Checked keyboard, search, neutral selection and read-only preview.');

  await fs.writeFile(path.join(theme(second), 'assets', '新增.dat'), Buffer.from([253, 128, 1, 0]), { flag: 'wx' });
  const concurrent = await snapshot(theme(second));
  await button(panel, '应用到 2 个作品').click();
  await panel.getByText(/作品或模板已变化/).waitFor();
  await panel.getByText('已应用', { exact: true }).waitFor();
  await verify(first, baseline);
  await verify(second, concurrent);
  await snap(library, 'template-conflict');
  await button(panel, '重新检查').click();
  await button(panel, '应用到 1 个作品').click();
  await panel.getByText('已完成 2', { exact: true }).waitFor();
  await verify(second, baseline);
  await finish(panel);
  await verify('项目三', original);
  step('An external edit stopped only its own target. Retried that target without applying the successful one again.');
  await stop();

  for (const [id, code] of [[interrupted, 81], [published, 82]]) {
    const writer = spawnSync(process.execPath, [here, '--stop-template-writer', serviceRoot, author, id],
      { cwd: serviceRoot, windowsHide: true, encoding: 'utf8', timeout: 30000 });
    assert.ifError(writer.error);
    assert.equal(writer.status, code, writer.stderr + writer.stdout);
  }
  await assert.rejects(fs.lstat(theme(interrupted)), { code: 'ENOENT' });
  await verify(published, reserved);
  await fs.rename(literal, folder('移出的样式'));
  library = await start();
  await menu(library, '窗口', '外观', '浅色');
  const recover = button(library, '恢复《' + interrupted + '》的模板');
  await recover.waitFor();
  assert.equal(await library.getByText('模板切换中断', { exact: true }).count(), 1);
  await snap(library, 'template-pending');
  for (const id of [interrupted, first, second, published]) {
    if (id === interrupted) {
      await recover.click();
    } else {
      await button(library, '管理《' + id + '》').click();
      await library.getByRole('menuitem', { name: '恢复模板' }).click();
    }
    panel = dialog(library);
    await button(panel, '确认恢复').waitFor();
    if (id === first) {
      await library.keyboard.press('Escape');
      await panel.waitFor({ state: 'hidden' });
      await verify(first, baseline);
      const edit = path.join(theme(first), 'assets', '自定义.dat');
      await fs.writeFile(edit, '本机更改', { flag: 'wx' });
      const edited = await snapshot(theme(first));
      await button(library, '管理《' + id + '》').click();
      await library.getByRole('menuitem', { name: '恢复模板' }).click();
      await panel.getByText(/作品模板已单独修改/).waitFor();
      await panel.getByText('查看备份位置').click();
      const backup = await panel.locator('code').innerText();
      assert.match(backup, /^\.makenovel-template-history\/[0-9a-f]{64}\/\d{16}-[0-9a-f]{64}\/before$/);
      sameHashes(await snapshot(path.join(author, backup)), original, 'Advertised backup');
      await verify(first, edited);
      await snap(library, 'template-modified');
      await fs.rename(edit, folder('另存的文件.dat'));
      await button(panel, '重新检查').click();
      await button(panel, '确认恢复').waitFor();
      step('Warned on separately edited files, displayed a verified backup location and preserved the changed copy.');
    }
    if (id === interrupted) {
      await panel.getByText(/上次切换中断/).waitFor();
      assert.equal(await panel.getByRole('combobox', { name: '备份版本' }).count(), 0);
      await snap(library, 'template-interrupted');
    }
    await panel.locator('summary').click();
    await layout(panel);
    if (id === second) await snap(library, 'template-restore');
    await button(panel, '确认恢复').click();
    await panel.getByText('已恢复', { exact: true }).waitFor();
    await finish(panel);
    await verify(id, id === second ? concurrent : original);
    if (id === interrupted) {
      await recover.waitFor({ state: 'hidden' });
      await library.locator('[id="' + id + '"]').getByText('编辑', { exact: true }).waitFor();
    }
  }
  step('Restarted without the source, cancelled with Escape, then restored both projects and all prior assets from the library.');

  step('Recovered after process exits on both sides of publication. A fresh Studio reclaimed the interrupted write locks.');

  const editor = await opened(() => library.evaluate(id => window.makenovelDesktop.openProject(id), first));
  const tab = editor.getByRole('tab', { name: '配置', exact: true });
  await tab.waitFor({ timeout: 45000 });
  await (await focus(editor)).evaluate(win => { win.unmaximize(); win.setContentSize(1024, 680); });
  const select = editor.getByRole('combobox', { name: '选择模板' });
  if (!await select.isVisible()) await tab.click();
  await select.click();
  await editor.getByRole('option', { name: '备用样式', exact: true }).click();
  await button(editor, '检查改动').click();
  panel = dialog(editor);
  await button(panel, '确认应用').waitFor();
  await layout(panel);
  await fs.rename(spaced, folder('临时改名'));
  await button(panel, '确认应用').click();
  await panel.getByText(/找不到模板/).waitFor();
  await snap(editor, 'template-source-missing');
  await verify(first, original);
  await fs.rename(folder('临时改名'), spaced);
  await button(panel, '重新检查').click();
  await button(panel, '确认应用').click();
  await panel.getByText('已应用', { exact: true }).waitFor();
  await finish(panel);
  await verify(first, reserved);
  const restore = button(editor, '恢复模板');
  // Fluent keeps the rest of the window out of the accessibility tree while
  // its dialog exits. Testing isVisible() here could toggle off the active tab.
  const showConfig = async () => {
    await tab.waitFor();
    if (await tab.getAttribute('aria-selected') !== 'true') await tab.click();
    await restore.waitFor();
  };
  await showConfig();
  await restore.click();
  await button(panel, '确认恢复').click();
  await panel.getByText('已恢复', { exact: true }).waitFor();
  await finish(panel);
  await verify(first, original);
  await showConfig();
  await editor.getByText(/当前模板\s*原有样式/).first().waitFor();
  // The most recent backup is now the applied copy. Switch once more, and
  // restore it from the library while keeping this editor open.
  await restore.click();
  await button(panel, '确认恢复').click();
  await panel.getByText('已恢复', { exact: true }).waitFor();
  await finish(panel);
  await showConfig();
  await editor.getByText(/当前模板\s*备用样式/).first().waitFor();
  await verify(first, reserved);
  await focus(library);
  await button(library, '管理《' + first + '》').click();
  await library.getByRole('menuitem', { name: '恢复模板' }).click();
  const libraryReview = dialog(library);
  await button(libraryReview, '确认恢复').click();
  await libraryReview.getByText('已恢复', { exact: true }).waitFor();
  await editor.getByText(/当前模板\s*原有样式/).first().waitFor();
  await finish(libraryReview);
  await focus(editor);
  await verify(first, original);
  await snap(editor, 'template-synced');
  await showConfig();
  await restore.click();
  const history = panel.getByRole('combobox', { name: '备份版本' });
  const options = history.locator('option');
  await history.waitFor();
  assert(await options.count() >= 4);
  assert.match(await options.first().innerText(), /^最近 .*备用样式/);
  const latestId = await history.inputValue();
  const older = options.filter({ hasText: '阅读样式' }).last();
  const selectedId = await older.getAttribute('value');
  assert(selectedId && selectedId !== latestId);
  const equal = options.filter({ hasText: '原有样式' }).first();
  await history.selectOption(await equal.getAttribute('value'));
  await panel.getByText('模板一致，无需更改').waitFor();
  assert.equal(await button(panel, '确认恢复').count(), 0);
  await history.selectOption(selectedId);
  await panel.getByText(/原有样式 → 阅读样式/).waitFor();
  await panel.locator('summary').click();
  assert.equal(await history.inputValue(), selectedId);
  await layout(panel);
  await snap(editor, 'template-history');
  await help(editor, 'templates', '备份版本');
  assert.equal(await history.inputValue(), selectedId);
  await panel.getByText(/原有样式 → 阅读样式/).waitFor();
  await verify(first, original);
  await button(panel, '取消').click();
  await panel.waitFor({ state: 'hidden' });
  await verify(first, original);
  await showConfig();
  await restore.click();
  await history.waitFor();
  assert.equal(await history.inputValue(), latestId);
  await history.selectOption(selectedId);
  await panel.getByText(/原有样式 → 阅读样式/).waitFor();
  await button(panel, '确认恢复').click();
  await panel.getByText('已恢复', { exact: true }).waitFor();
  await finish(panel);
  await verify(first, baseline);
  await showConfig();
  await editor.getByText(/当前模板\s*阅读样式/).first().waitFor();
  await restore.click();
  await history.waitFor();
  assert.notEqual(await history.inputValue(), selectedId);
  await button(panel, '确认恢复').click();
  await panel.getByText('已恢复', { exact: true }).waitFor();
  await finish(panel);
  await verify(first, original);
  step('Selected an earlier template, compared identical files, cancelled without a write, then restored and undid the chosen version.');
  step('The open editor reflected a library restore without a manual reload or any change to scene and config bytes.');
  await closeWindow(editor);
  result.templates = { literal: baseline, spaced: reserved, first: original, second: concurrent, crashes: [81, 82] };
  step('A disappeared template failed safely in game settings. Rechecked, applied the distinct space-named folder and restored.');
  await checkTemplateEditing({ library, copy, button, snap, step, until, focus, stop, start, menu, result, help });
  sameHashes(await snapshot(copy), result.templateEditing.source, 'Final template editor state');
}

// Inspect the actual game document. A saved file or an event acknowledgement
// cannot tell us whether the engine displayed a valid image or loaded a font.
async function titleStyle(page, until, accent, imageWidth = 1) {
  const style = await until(() => page.evaluate(expected => {
    const frame = document.querySelector('#templatePreviewIframe');
    if (!frame?.contentDocument?.body) return;
    for (const node of frame.contentDocument.querySelectorAll('div,button,span')) {
      const css = frame.contentWindow.getComputedStyle(node);
      if (css.getPropertyValue('--accent').trim() === expected && css.backgroundImage.startsWith('url(') && node.offsetWidth) {
        return { image: css.backgroundImage.slice(5, -2), font: css.fontFamily };
      }
    }
  }, accent), 'rendered title style ' + accent);
  assert.equal(await page.evaluate(async url => {
    const win = document.querySelector('#templatePreviewIframe').contentWindow;
    const image = new win.Image();
    image.src = url;
    await image.decode();
    return image.naturalWidth;
  }, style.image), imageWidth);
  return style;
}

async function checkComponents({ page, button, until, snap, step }) {
  const choose = async (section, child) => {
    const group = page.locator('button[aria-expanded]').filter({ hasText: new RegExp('^' + section + '$') });
    if (await group.getAttribute('aria-expanded') !== 'true') await group.click();
    await page.locator('button[aria-pressed]').filter({ hasText: child }).first().click();
  };
  const state = () => page.evaluate(() => {
    const frame = document.querySelector('#templatePreviewIframe');
    const doc = frame.contentDocument;
    const avatar = doc?.querySelector('#miniAvatar img');
    const spans = [...(doc?.querySelectorAll('span') ?? [])];
    return {
      time: frame.contentWindow.performance.timeOrigin,
      avatar: avatar?.naturalWidth, src: avatar?.src,
      overlay: !!doc?.querySelector('.makenovel-preview-status'),
      text: (doc?.body?.innerText ?? '').replace(/\s/g, ''),
      read: spans.some(el => el.textContent === '对' && frame.contentWindow.getComputedStyle(el).color === 'rgb(52, 62, 78)'),
    };
  });
  await choose('文本框', /^已读文本外层$/);
  await until(async () => (await state()).avatar === 480, 'neutral sample avatar');
  assert.equal((await state()).overlay, false, 'Studio already identifies the embedded sample');
  assert.match((await state()).src, /\/game\/figure\/avatar\.svg$/);
  await button(page, '预览已读文本').click();
  await until(async () => (await state()).read, 'read text color');
  await snap(page, 'template-read');
  const height = async () => Number(await splitter.getAttribute('aria-valuenow'));
  const splitter = page.getByRole('separator', { name: '调整模板预览高度' });
  const size = await height();
  await splitter.press('ArrowUp');
  assert.equal(await height(), size - 16);
  await splitter.press('ArrowDown');
  assert.equal(await height(), size);
  await splitter.press('Home');
  assert.equal(await height(), Number(await splitter.getAttribute('aria-valuemin')));
  await splitter.press('End');
  assert.equal(await height(), Number(await splitter.getAttribute('aria-valuemax')));
  await splitter.press('Enter');
  assert.equal(await height(), size);
  const box = await splitter.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 36, { steps: 4 });
  await page.mouse.up();
  assert.ok(Math.abs(await height() - (size - 36)) <= 1);
  await splitter.dblclick();
  await until(async () => await height() === size, 'double click restores preview size');
  const changes = await state();
  const frame = page.locator('#templatePreviewIframe');
  const small = await frame.boundingBox();
  const expand = button(page, '放大预览');
  await expand.click();
  const larger = page.getByRole('dialog', { name: '模板预览' });
  await button(larger, '返回编辑').waitFor();
  const big = await frame.boundingBox();
  assert.ok(big.width > small.width * 1.5 && big.height > small.height * 1.5, JSON.stringify({ small, big }));
  assert.ok(Math.abs(big.width / big.height - 16 / 9) < .01);
  assert.equal((await state()).time, changes.time);
  assert.equal((await state()).read, true);
  await snap(page, 'template-expanded');
  await frame.evaluate(iframe => iframe.contentWindow.focus());
  await page.keyboard.press('Escape');
  await larger.waitFor({ state: 'hidden' });
  assert.equal(await expand.evaluate(element => element === document.activeElement), true);
  assert.equal(await height(), size);
  assert.equal((await state()).time, changes.time);
  assert.equal((await state()).read, true);
  await expand.press('Enter');
  await button(larger, '返回编辑').click();
  assert.equal((await state()).time, changes.time);
  step('Used pointer and keyboard resizing and expanded the same frame. Escape returned focus without reloading the sample.');
  const before = (await state()).time;
  await button(page, '刷新预览').click();
  await until(async () => {
    const next = await state();
    return next.time > before && next.avatar === 480 && next.read;
  }, 'component and read state after preview refresh');
  await button(page, '预览未读文本').click();
  await until(async () => !(await state()).read, 'unread mode');
  await choose('文本框', /^文本框（小头像关闭时）$/);
  await until(async () => !(await state()).src, 'avatar off');
  await choose('选项', /^选项按钮$/);
  await until(async () => (await state()).text.includes('不可选项'), 'disabled choice');
  await snap(page, 'template-choices');
  await choose('文本框', /^已读文本外层$/);
  await choose('选项', /^选项按钮$/);
  await choose('标题', /^标题按钮$/);
  await titleStyle(page, until, 'blue');
  const tabs = page.getByRole('tablist', { name: '模板文件' });
  const title = tabs.getByRole('tab', { name: '标题按钮', exact: true });
  const choice = tabs.getByRole('tab', { name: '选项按钮', exact: true });
  await title.press('End');
  assert.equal(await choice.getAttribute('aria-selected'), 'true');
  await choice.press('Delete');
  await choice.waitFor({ state: 'detached' });
  const selected = tabs.getByRole('tab', { selected: true });
  await until(() => selected.evaluate(node => document.activeElement === node), 'tab focus after close');
  await selected.press('Home');
  assert.equal(await title.getAttribute('aria-selected'), 'true');
  await titleStyle(page, until, 'blue');
  step('Switched title, sample portrait, read and unread text, and choice previews. Refreshed and retained the selected component.');
}

/** Edit a clone. Only the selected declaration and submitted draft may change. */
async function checkTemplateEditing({ library, copy, button, snap, step, until, focus, stop, start, menu, result, help }) {
  const sheet = path.join(copy, 'UI', 'Title', 'title.scss');
  const metadata = path.join(copy, 'template.json');
  const original = [
    '\uFEFF/* 设计署名 */', '.Title_button {', '  --accent: red;', '  color: white;',
    '  background-image: url("data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==");',
    '  font-family: serif;', '  /* 状态说明 */', '  &:hover { color: pink; }', '}', '.Other { color: black; }', '',
  ].join('\r\n');
  await fs.writeFile(sheet, original);
  const art = '背景 (1) #2 %20.svg';
  await fs.writeFile(path.join(copy, 'assets', art),
    '<svg xmlns="http://www.w3.org/2000/svg" width="37" height="23"><rect width="37" height="23" fill="#356491"/></svg>',
    { flag: 'wx' });
  const read = () => fs.readFile(sheet, 'utf8');
  const config = () => fs.readFile(metadata, 'utf8');
  const enter = async page => {
    await page.getByRole('tab', { name: '模板', exact: true }).click();
    await page.locator('[id="复制 #1"]').getByText('编辑模板', { exact: true }).click();
    await button(page, '配置模板').waitFor();
  };
  const area = page => page.locator('#templateEditorAria');
  const saved = page => area(page).getByText('已保存', { exact: true }).waitFor();
  await focus(library);
  await enter(library);
  const window = await focus(library);
  await window.evaluate(win => { win.unmaximize(); win.setContentSize(1024, 680); });
  await button(area(library), '标题').waitFor();
  await library.getByRole('region', { name: '模板预览', exact: true }).getByRole('status')
    .filter({ hasText: /^模板预览$/ }).waitFor();
  await snap(library, 'template-workspace');
  await help(library, 'templates', '放大预览');
  const group = library.locator('button[aria-expanded]').filter({ hasText: /^标题$/ });
  await group.focus();
  await group.press('Enter');
  const title = button(library, '标题按钮');
  await title.focus();
  await title.press('Space');
  const props = area(library);
  const accent = props.getByRole('textbox', { name: '--accent', exact: true });
  await accent.waitFor();
  assert.equal(await accent.inputValue(), 'red');
  assert.match((await titleStyle(library, until, 'red')).image, /^data:image\/gif;base64,R0lGODlh/);
  assert.equal(await read(), original);
  await accent.fill('blue');
  await accent.press('Enter');
  const blue = original.replace('accent: red', 'accent: blue');
  await until(async () => await read() === blue, 'one changed property');
  await saved(library);
  await titleStyle(library, until, 'blue');
  await snap(library, 'template-properties');
  await button(props, '撤销').click();
  await until(async () => await read() === original, 'undo property');
  assert.equal(await accent.inputValue(), 'red');
  await titleStyle(library, until, 'red');
  await button(props, '重做').click();
  await until(async () => await read() === blue, 'redo property');
  await titleStyle(library, until, 'blue');
  const background = props.getByRole('row').filter({ hasText: '背景图像' });
  const widths = await background.getByRole('cell').evaluateAll(cells => cells.map(cell => cell.getBoundingClientRect().width));
  assert.ok(widths[1] > 2 * widths[0] && widths[0] > 110, JSON.stringify(widths));
  await button(background, '选择').click();
  await button(library, art).click();
  await button(background, '提交修改').click();
  const encoded = encodeURIComponent(art).replace('(', '%28').replace(')', '%29');
  const custom = blue.replace(/data:image\/gif;base64,[^"]+/, 'game/template/assets/' + encoded);
  await until(async () => await read() === custom, 'picked image path');
  await until(() => library.evaluate(() => {
    const doc = document.querySelector('#templatePreviewIframe').contentDocument;
    return [...doc.querySelectorAll('div,button,span')].some(el =>
      doc.defaultView.getComputedStyle(el).backgroundImage.includes('%2520.svg'));
  }), 'custom image reached the preview');
  assert.ok((await titleStyle(library, until, 'blue', 37)).image.endsWith('/' + encoded));
  await snap(library, 'template-image');
  await button(props, '撤销').click();
  await until(async () => await read() === blue, 'undo image selection');
  await background.getByText('内嵌图像', { exact: true }).waitFor();
  await checkComponents({ page: library, button, until, snap, step });
  await button(props, '源码').click();
  const frame = library.frameLocator('iframe[title="模板源码"]');
  const source = frame.locator('.monaco-editor .view-lines').first();
  await source.getByText(/设计署名/).first().waitFor();
  await source.click({ position: { x: 8, y: 10 } });
  await library.keyboard.press('Control+Home');
  await library.keyboard.insertText('/* 源码 */');
  await library.keyboard.press('Control+s');
  const edited = blue.replace('/* 设计署名 */', '/* 源码 *//* 设计署名 */');
  await until(async () => await read() === edited, 'Monaco save preserves original BOM and line endings');
  await saved(library);
  await snap(library, 'template-source');
  await menu(library, '窗口', '外观', '深色');
  await button(props, '属性').click();
  assert.equal(await accent.inputValue(), 'blue');
  step('Keyboard navigation, undo, redo, graphical and source editing retained attribution, embedded data, unrelated rules, BOM and CRLF.');

  const outside = edited.replace('accent: blue', 'accent: orange');
  const local = edited.replace('accent: blue', 'accent: purple');
  await fs.writeFile(sheet, outside);
  await accent.fill('purple');
  await accent.press('Enter');
  await props.getByText('版本冲突', { exact: true }).waitFor();
  const pendingTab = props.getByRole('tab', { name: '标题按钮', exact: true });
  await pendingTab.press('Delete');
  await pendingTab.waitFor();
  await props.getByRole('tablist').getByRole('img', { name: '版本冲突' }).waitFor();
  assert.equal(await pendingTab.getAttribute('aria-selected'), 'true');
  await button(library, '应用到作品').click();
  await library.getByText('请先处理未保存的文件。', { exact: true }).waitFor();
  assert.equal(await library.getByRole('dialog').count(), 0);
  assert.equal(await read(), outside);
  await window.evaluate(win => win.setContentSize(1300, 800));
  await button(props, '比较版本').click();
  const review = library.getByRole('dialog', { name: '比较版本' });
  await review.getByText('磁盘版本', { exact: false }).first().waitFor();
  await review.locator('.monaco-diff-editor').first().waitFor();
  await snap(library, 'template-compare');
  await button(review, '保留草稿继续编辑').click();
  await review.waitFor({ state: 'hidden' });
  assert.equal(await read(), outside);
  await props.getByText('未保存', { exact: true }).waitFor();
  const leave = library.getByRole('dialog', { name: '有修改尚未保存' });
  await button(library, '返回模板库').click();
  await button(leave, '继续编辑').click();
  await leave.waitFor({ state: 'hidden' });
  await props.getByText('未保存', { exact: true }).waitFor();
  await button(library, '返回模板库').click();
  await button(leave, '仍然返回').click();
  await library.getByRole('region', { name: '模板库' }).waitFor();
  await stop();
  assert.equal(await read(), outside);
  step('An external change blocked application. Compared both versions and left a recoverable draft without overwriting the disk.');

  library = await start();
  await enter(library);
  const restored = area(library);
  await button(restored, '本机草稿').click();
  const copies = library.getByRole('dialog', { name: '版本与恢复' });
  const draft = copies.locator('li').filter({ hasText: '自动暂存' }).filter({ hasText: 'purple' });
  await button(draft, '恢复到草稿').waitFor();
  const spacing = await draft.evaluate(el => ({
    gap: parseFloat(getComputedStyle(el.querySelector('span')).marginLeft),
    height: el.querySelector('button').getBoundingClientRect().height,
    overflow: el.scrollWidth - el.clientWidth,
  }));
  assert.ok(spacing.gap >= 8 && spacing.height >= 32 && spacing.overflow <= 1, JSON.stringify(spacing));
  await snap(library, 'template-drafts');
  await button(draft, '恢复到草稿').click();
  await restored.getByText('未保存', { exact: true }).waitFor();
  assert.equal(await read(), outside);
  await button(restored, '保存').click();
  await until(async () => await read() === local, 'explicit recovery after restart');
  await saved(library);
  step('Restarted Studio, found the previous draft and saved the selected copy explicitly.');

  const originalConfig = await config();
  await button(library, '配置模板').click();
  const form = library.getByRole('dialog', { name: '配置模板' });
  await form.getByLabel('模板名称').fill('新名称');
  const externalConfig = originalConfig.replace('排版副本', '外部名称');
  await fs.writeFile(metadata, externalConfig);
  await button(form, '保存').click();
  await restored.getByText('版本冲突', { exact: true }).waitFor();
  assert.equal(await config(), externalConfig);
  await snap(library, 'template-config-conflict');
  await button(restored, '比较版本').click();
  const compare = library.getByRole('dialog', { name: '比较版本' });
  await button(compare, '载入磁盘版本').click();
  await compare.waitFor({ state: 'hidden' });
  await saved(library);
  await button(library, '配置模板').click();
  assert.equal(await form.getByLabel('模板名称').inputValue(), '外部名称');
  await form.getByLabel('模板名称').fill('最终名称');
  await button(form, '新增字体').click();
  await form.getByLabel('font-family').fill('示例字体');
  const font = { name: '字体 #1 %20.ttf', mimeType: 'font/ttf',
    buffer: await fs.readFile(path.resolve('vendor/WebGAL/packages/webgal/src/assets/fonts/ResourceHanRoundedCN-Regular.ttf')) };
  const input = form.locator('input[type=file]');
  await form.getByLabel('字体类型').selectOption('woff2');
  await input.setInputFiles(font);
  await until(async () => (await form.getByLabel('字体文件 URL').inputValue()) === 'assets/' + font.name, 'font path');
  assert.equal(await form.getByLabel('字体类型').inputValue(), 'truetype');
  await input.setInputFiles({ ...font, buffer: Buffer.from('different') });
  await form.getByRole('alert').filter({ hasText: '已有同名文件' }).waitFor();
  assert.deepEqual(await fs.readFile(path.join(copy, 'assets', font.name)), font.buffer);
  await snap(library, 'template-font');
  await button(form, '保存').click();
  await form.waitFor({ state: 'hidden' });
  const savedConfig = JSON.parse(await config());
  assert.equal(savedConfig.name, '最终名称');
  assert.equal(savedConfig.fonts[0].url, 'assets/' + font.name);
  assert.equal(savedConfig.id, JSON.parse(originalConfig).id);
  const fontStyle = () => library.evaluate(() => document.querySelector('#templatePreviewIframe')
    .contentDocument.querySelector('style[data-webgal-template-fonts]')?.textContent ?? '');
  await until(async () => (await fontStyle()).includes('%231 %2520.ttf'), 'hot-reloaded font path');
  const loaded = await library.evaluate(async () => {
    const doc = document.querySelector('#templatePreviewIframe').contentDocument;
    const matches = await doc.fonts.load('16px "示例字体"', '字');
    return matches.map(face => face.status);
  });
  assert.deepEqual(loaded, ['loaded']);
  const titleGroup = library.locator('button[aria-expanded]').filter({ hasText: /^标题$/ });
  if (await titleGroup.getAttribute('aria-expanded') !== 'true') await titleGroup.click();
  await library.locator('button[aria-pressed]').filter({ hasText: /^标题按钮$/ }).click();
  const fonts = restored.getByRole('row').filter({ has: library.getByRole('combobox', { name: '字体 1' }) });
  const family = fonts.getByRole('combobox', { name: '字体 1' });
  await family.click();
  await library.getByRole('option', { name: '示例字体', exact: true }).click();
  await button(fonts, '提交修改').click();
  await until(async () => await read() === local.replace('font-family: serif', 'font-family: "示例字体"'), 'selected font');
  await until(async () => (await titleStyle(library, until, 'purple')).font.includes('示例字体'), 'applied font');
  await snap(library, 'template-font-applied');
  await button(restored, '撤销').click();
  await until(async () => await read() === local, 'undo selected font only');
  await saved(library);
  await button(library, '配置模板').click();
  await button(form, '删除').click();
  await button(form, '保存').click();
  await form.waitFor({ state: 'hidden' });
  assert.deepEqual(JSON.parse(await config()).fonts, []);
  await until(async () => !(await fontStyle()), 'last font style removed');
  assert.deepEqual(await fs.readFile(path.join(copy, 'assets', font.name)), font.buffer);
  await button(library, '返回模板库').click();
  await button(library, '管理模板《最终名称》').waitFor();
  result.templateEditing = { source: await snapshot(copy), recovered: true, font: font.name, loaded, art, imageWidths: [1, 37] };
  step('Reconciled external metadata, guarded a duplicate font and removed its final registration without deleting the font file.');
}

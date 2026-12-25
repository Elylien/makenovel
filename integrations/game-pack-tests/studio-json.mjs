/** Real Studio, Monaco and local API. The test library includes look-alike filenames. */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';

export async function checkJson({ author, start, opened, closeWindow, resizeProduction, button, snap, step, until, result, menu,
  accept, calls, openPack, folder: runFile, stageText, help }) {
  const project = '资源 #1 %20';
  const game = path.join(author, 'games', project, 'game');
  const folder = path.join(game, 'animation');
  const name = '位移 #1 %20.json', similar = '位移 #1  .json';
  const index = 'animationTable.json';
  const animation = n => '\uFEFF[\r\n  {"duration": ' + n + '}\r\n]\r\n';
  await fs.mkdir(folder, { recursive: true });
  await fs.mkdir(path.join(game, 'scene'));
  const template = path.join(game, 'template');
  const art = '按钮 #1 %20.svg', font = '字体 #1 %20.ttf';
  await fs.mkdir(path.join(template, 'UI/Title'), { recursive: true });
  await fs.mkdir(path.join(template, 'assets'));
  await fs.writeFile(path.join(game, 'config.txt'), 'Game_name:资源编辑;\nGame_key:resource-edit;\nDefault_Language:zh_CN;\n');
  await fs.writeFile(path.join(game, 'scene', 'start.txt'), '旁白:检查编辑结果。;\nend;\n');
  await fs.writeFile(path.join(template, 'template.json'), JSON.stringify({ name: '测试',
    fonts: [{ 'font-family': '测试字体', url: 'assets/' + font, type: 'truetype' }] }));
  await fs.copyFile(path.resolve('vendor/WebGAL/packages/webgal/src/assets/fonts/ResourceHanRoundedCN-Regular.ttf'),
    path.join(template, 'assets', font));
  await fs.writeFile(path.join(template, 'assets', art),
    '<svg xmlns="http://www.w3.org/2000/svg" width="37" height="23"><rect width="37" height="23" fill="#324866"/></svg>');
  await fs.writeFile(path.join(template, 'UI/Title/title.scss'), [
    '.Title_button { color: white; font-family: "测试字体";',
    '  background-image: url("game/template/assets/' + encodeURIComponent(art) + '");',
    '  &:hover { color: #daefff; }', '}', '',
  ].join('\n'));
  for (const [file, source] of [[name, animation(100)], [similar, animation(101)],
    [index, JSON.stringify([name, similar].map(n => n.slice(0, -5)), null, 2) + '\n']]) {
    await fs.writeFile(path.join(folder, file), source, { flag: 'wx' });
  }

  const read = (file = name) => fs.readFile(path.join(folder, file), 'utf8');
  const library = await start();
  const editor = await opened(() => library.evaluate(id => window.makenovelDesktop.openProject(id), project));
  const seen = [];
  editor.on('response', response => {
    const endpoint = new URL(response.url()).pathname.split('/').at(-1);
    if (['saveTextSnapshot', 'editTextFile'].includes(endpoint)) {
      const { path: file } = response.request().postDataJSON();
      seen.push([endpoint, file, response.status()]);
    }
  });
  const resources = editor.getByRole('tab', { name: '资源', exact: true });
  const entry = file => editor.locator('div[draggable="true"]').getByText(file, { exact: true });
  const tabs = editor.getByRole('tablist', { name: '作品文件' });
  const tab = file => tabs.getByRole('tab', { name: file, exact: true });
  const panel = editor.locator('#game-editor-panel');
  const lines = editor.frameLocator('iframe[title="JSON 源码"]').locator('.monaco-editor .view-lines').first();
  const view = pattern => lines.getByText(pattern).first().waitFor();
  const status = label => panel.getByRole('status').filter({ hasText: label }).waitFor();
  // Change just the duration with real keystrokes. CDP insertText on several
  // lines runs Monaco's auto-pairing rules, unlike a clipboard paste.
  const editDuration = async (value, selected = 3, save = true) => {
    await lines.click({ position: { x: 9, y: 7 } });
    for (const key of ['Control+Home', 'ArrowDown', 'End', 'ArrowLeft']) await editor.keyboard.press(key);
    for (let i = 0; i < selected; i++) await editor.keyboard.press('Shift+ArrowLeft');
    if (value) await editor.keyboard.type(value);
    else await editor.keyboard.press('Backspace');
    if (save) await editor.keyboard.press('Control+s');
  };
  await resources.waitFor({ timeout: 45000 });
  await resizeProduction(editor, 1024, 680);
  await resources.click();
  await entry('animation').click();
  await entry(name).click();
  await view(/100/);
  await status('已保存');
  await editDuration('');
  await status('保存失败');
  await panel.getByRole('alert').filter({ hasText: 'JSON 格式无效' }).waitFor();
  assert.equal(await read(), animation(100));
  assert.deepEqual(seen, []);
  await tab(name).press('Delete');
  await tab(name).waitFor();
  await tabs.getByRole('img', { name: '文件错误' }).waitFor();
  await snap(editor, 'json-invalid');
  await help(editor, 'json-files', 'JSON 格式无效');
  await status('保存失败');
  await editor.getByRole('tab', { name: '导出', exact: true }).click();
  await button(editor, '网页目录').click();
  const blocked = editor.getByText('请先处理未保存的 JSON 文件 animation/' + name, { exact: true });
  await blocked.waitFor();
  await snap(editor, 'json-export-blocked');
  await button(editor.locator('.fui-Toast').filter({ has: blocked }), '关闭').click();
  await blocked.waitFor({ state: 'hidden' });
  await resources.click();
  await entry(index).click();
  await status('动画索引由编辑器自动生成');
  await view(/位移/);
  const table = await read(index);
  await lines.click({ position: { x: 9, y: 7 } });
  await editor.keyboard.press('Control+a');
  await editor.keyboard.press('Backspace');
  await editor.keyboard.press('Control+s');
  await view(/位移/);
  assert.equal(await read(index), table);
  assert.deepEqual(seen, []);
  await snap(editor, 'json-readonly');
  await tab(index).press('ArrowLeft');
  await view(/duration/);
  await status('保存失败');
  assert.equal(await tab(name).getAttribute('aria-selected'), 'true');
  assert.equal(await tab(name).evaluate(el => el === document.activeElement), true);
  step('An incomplete animation stayed local across tab changes and blocked publishing. The animation table stayed read-only.');

  await editDuration('200', 0);
  await until(async () => await read() === animation(200), 'valid Ctrl+S, literal name and original BOM/CRLF');
  await status('已保存');
  await button(panel, '撤销').click();
  await view(/duration/);
  await status('保存失败');
  assert.equal(await read(), animation(200));
  await button(panel, '重做').click();
  await status('已保存');
  await view(/200/);
  await editDuration('250', 3, false);
  await until(async () => await read() === animation(250), 'typing settles and writes automatically');
  await status('已保存');
  await snap(editor, 'json-saved');
  assert.equal(await read(similar), animation(101));
  step('Saved a literal percent filename, exercised undo/redo and autosave, and retained mixed punctuation, BOM and CRLF.');

  await fs.writeFile(path.join(folder, name), animation(300));
  await editDuration('400');
  await status('版本冲突');
  await tab(name).press('Delete');
  await tabs.getByRole('img', { name: '版本冲突' }).waitFor();
  await button(panel, '比较版本').click();
  const review = editor.getByRole('dialog', { name: '比较版本' });
  await review.locator('.monaco-diff-editor').first().waitFor();
  await snap(editor, 'json-conflict');
  await button(review, '保留草稿继续编辑').click();
  await review.waitFor({ state: 'hidden' });
  await status('未保存');
  await tab(index).click();
  await status('动画索引由编辑器自动生成');
  await tab(name).click();
  await status('未保存');
  await view(/400/);
  assert.equal(await read(), animation(300));
  await button(panel, '保存').click();
  await until(async () => await read() === animation(400), 'explicit save after a version conflict');
  await status('已保存');
  await button(panel, '版本与恢复').click();
  const copies = editor.getByRole('dialog', { name: '版本与恢复' });
  const prior = copies.locator('li').filter({ hasText: '切换前的磁盘版本' }).filter({ hasText: '300' });
  await button(prior, '恢复到草稿').waitFor();
  await snap(editor, 'json-recovery');
  await button(prior, '恢复到草稿').click();
  await status('版本冲突');
  await view(/300/);
  assert.equal(await read(), animation(400));
  await button(panel, '比较版本').click();
  await button(review, '载入磁盘版本').click();
  await review.waitFor({ state: 'hidden' });
  await status('已保存');
  await view(/400/);
  await tab(name).press('Delete');
  await tab(name).waitFor({ state: 'hidden' });
  await status('动画索引由编辑器自动生成');
  await tab(index).press('Delete');
  await tab(index).waitFor({ state: 'hidden' });
  assert.equal(await read(), animation(400));
  assert.equal(await read(similar), animation(101));
  assert.equal(await read(index), table);
  assert.deepEqual(seen, [200, 200, 409, 200].map(code => ['saveTextSnapshot', 'game/animation/' + name, code]));
  result.jsonFiles = { project, name, similar, requests: seen, bom: true, crlf: true };
  step('Compared an external edit, retained both versions, explicitly saved, recovered the earlier disk copy, then closed the file.');

  // A new animation must be valid before an author types a single character.
  const extra = '新动画 #2 %20.json';
  const extraLabel = extra.slice(0, -5);
  await button(editor, '新建文件').click();
  const filename = editor.getByPlaceholder('新文件名', { exact: true });
  await filename.fill(extraLabel);
  await filename.press('Enter');
  await entry(extra).waitFor();
  await until(async () => (JSON.parse(await read(index))).includes(extraLabel), 'new animation in index');
  assert.equal(await read(extra), '[]\n');
  await entry(extra).click();
  await status('已保存');
  await view(/\[/);
  const item = editor.locator('div[draggable="true"]').filter({ has: editor.getByText(extra, { exact: true }) });
  await item.hover();
  await button(item, '重命名').click();
  const rename = editor.locator('.fui-PopoverSurface input');
  await rename.fill('另一名称.json');
  await rename.press('Enter');
  await editor.getByRole('status').filter({ hasText: '请先关闭文件 ' + extra + ' 再操作。' }).waitFor();
  if (await rename.isVisible()) await editor.keyboard.press('Escape');
  assert.equal(await read(extra), '[]\n');
  await button(editor, '忽略提示').click();
  await menu(editor, '窗口', '外观', '深色');
  await lines.click({ position: { x: 9, y: 7 } });
  await editor.keyboard.press('Control+Home');
  await editor.keyboard.press('ArrowRight');
  await editor.keyboard.type('0');
  await editor.keyboard.press('Control+s');
  await status('保存失败');
  await panel.getByRole('alert').filter({ hasText: '关键帧对象' }).waitFor();
  await snap(editor, 'json-frame-error');
  assert.equal(await read(extra), '[]\n');
  step('Created an immediately valid animation, refreshed its index and protected the open editor against a rename.');

  const moved = path.join(author, 'moved.json');
  await fs.rename(path.join(folder, extra), moved);
  await lines.click({ position: { x: 9, y: 7 } });
  await editor.keyboard.press('Control+Home');
  await editor.keyboard.press('ArrowRight');
  await editor.keyboard.press('Delete');
  await editor.keyboard.type('{}');
  await editor.keyboard.press('Control+s');
  await panel.getByRole('alert').filter({ hasText: '找不到该文件' }).waitFor();
  await button(panel, '版本与恢复').click();
  await button(copies, '保留副本并重新读取').click();
  await button(panel, '本机副本').click();
  const archived = copies.locator('li').filter({ hasText: '切换前的草稿' }).filter({ hasText: '[{}]' });
  await button(archived, '下载此副本').waitFor();
  await copies.getByText('可下载副本。原文件可用后，请重新读取再恢复草稿。', { exact: true }).waitFor();
  assert.equal(await button(archived, '恢复到草稿').isDisabled(), true);
  assert.doesNotMatch(await copies.innerText(), /基于其他版本|请先保存当前草稿/);
  await snap(editor, 'json-moved');
  await button(copies, '关闭').click();
  await fs.rename(moved, path.join(folder, extra));
  await button(panel, '重新读取').click();
  await status('已保存');
  assert.equal(await read(extra), '[]\n');
  await button(panel, '版本与恢复').click();
  await button(archived, '恢复到草稿').click();
  await status('未保存');
  await button(panel, '保存').click();
  await until(async () => await read(extra) === '[{}]\n', 'recover archived edits only on explicit save');
  await status('已保存');
  await tab(extra).press('Delete');
  await tab(extra).waitFor({ state: 'hidden' });
  assert.deepEqual(seen.slice(4), [404, 200].map(code => ['saveTextSnapshot', 'game/animation/' + extra, code]));
  step('Moved the file from outside Studio, retained a downloadable draft and saved it after the file returned.');

  // Start the actual embedded engine and inspect the bytes fetched for both
  // files. They must not collapse to the same URL.
  const requests = new Map();
  const trace = result.animationRequests = [];
  editor.on('response', response => {
    const path = decodeURIComponent(new URL(response.url()).pathname);
    if (path.includes('/game/animation/')) trace.push([response.request().method(), path, response.status()]);
    if (response.request().method() !== 'GET' || !path.includes('/game/animation/')) return;
    requests.set(path.split('/').pop(), response);
  });
  const preview = editor.frameLocator('#gamePreviewIframe');
  // The engine preloads the animation table before the first user click.
  const loadedAt = () => editor.locator('#gamePreviewIframe').evaluate(frame => frame.contentWindow.performance.timeOrigin);
  const before = await loadedAt();
  await editor.getByTitle('刷新游戏', { exact: true }).click();
  await until(async () => await loadedAt() > before, 'fresh engine after animation changes');
  await preview.getByText('开始预览', { exact: true }).click();
  await until(() => [name, similar, extra].every(file => requests.has(file)), 'literal animation GETs');
  for (const file of [name, similar, extra]) {
    const response = requests.get(file);
    assert.equal(response.status(), 200);
    const expected = await fs.readFile(path.join(folder, file));
    // Chromium's text response inspection may remove a UTF-8 BOM. Check
    // decoded content there and the exact HTTP bytes at the very same URL.
    assert.equal((await response.text()).replace(/^\uFEFF/, ''), expected.toString().replace(/^\uFEFF/, ''));
    assert.equal(new URL(response.url()).origin, new URL(editor.url()).origin);
    const raw = await fetch(response.url(), { redirect: 'error' });
    assert.equal(raw.status, 200);
    assert.deepEqual(Buffer.from(await raw.arrayBuffer()), expected);
  }
  await snap(editor, 'json-play');
  result.animations = [...requests.keys()];
  step('The Studio preview fetched byte-identical animations with a literal #, percent pair and look-alike spaces.');
  if (!openPack) {
    await closeWindow(editor);
    return;
  }
  await accept('封存并制作作品包');
  await menu(editor, '创作工具', '制作当前作品的轻量作品包…');
  await until(async () => (await calls()).some(item => item.title === '作品包已就绪'), 'seal edited resources', 50000);
  const [pack] = (await fs.readdir(runFile('delivery'))).filter(name => name.endsWith('.mnpkg'));
  assert(pack);
  await closeWindow(editor);
  // Shut Studio down first. Only the new package and a clean Player profile
  // are available to the reader. Verify the bytes using its own URL scheme.
  const window = await openPack(runFile('delivery/' + pack));
  await window.locator('.html-body__title-enter').click({ timeout: 25000 });
  const play = window.getByText(/^(开始游戏|Start Game)$/i).first().locator('..');
  await play.waitFor();
  const rendered = await window.evaluate(async () => {
    const title = [...document.querySelectorAll('div,button,span')].find(node =>
      node.offsetWidth && getComputedStyle(node).fontFamily.includes('测试字体') &&
      getComputedStyle(node).backgroundImage.startsWith('url('));
    if (!title) throw new Error('The sealed title did not use the selected template.');
    const image = new Image();
    image.src = getComputedStyle(title).backgroundImage.slice(5, -2);
    await image.decode();
    const faces = await document.fonts.load('16px "测试字体"', '字');
    return { width: image.naturalWidth, fonts: faces.map(face => face.status) };
  });
  assert.deepEqual(rendered, { width: 37, fonts: ['loaded'] });
  for (const file of [name, similar, extra]) {
    const bytes = await window.evaluate(async name => {
      const response = await fetch('./game/animation/' + encodeURIComponent(name));
      if (!response.ok) throw new Error(name + ' ' + response.status);
      return [...new Uint8Array(await response.arrayBuffer())];
    }, file);
    assert.deepEqual(Buffer.from(bytes), await fs.readFile(path.join(folder, file)));
  }
  result.sealed = { pack, ...rendered, animations: [name, similar, extra] };
  await snap(window, 'json-player');
  await play.click();
  await stageText(window, '检查编辑结果。').waitFor();
  step('After Studio exited, Player rendered the packaged title image and font, read all three exact animations and started the scene.');
}

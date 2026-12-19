/** Publish a project made through regular Studio controls. All names and
 * registrations belong to this disposable test, including the credit text. */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';

async function checkRegistration(page, { project, button, opened, snap, step, closeWindow, focus }) {
  const ledger = path.join(project, 'makenovel-asset-credits.json');
  const findings = page.locator('#findings li');
  const animation = findings.filter({ hasText: '与内置模板一致' });
  const figures = findings.filter({ hasText: /立绘.*未登记来源和许可/ });
  const link = row => button(row, '核对署名');
  const assets = path.join(project, 'game/animation');
  const files = (await fs.readdir(assets)).sort().map(name => 'game/animation/' + name);
  assert.equal(files.length, 18);
  assert.equal(await findings.filter({ has: page.getByRole('button', { name: '核对署名' }) }).count(), 3);
  assert.match(await animation.innerText(), /18 项/);
  assert.match(await figures.innerText(), /2 项/);
  await animation.locator('summary').click();
  assert.deepEqual((await animation.locator('details small').textContent()).split('\n'), files);
  await animation.locator('summary').click();
  await snap(page, 'publish-groups');
  await (await focus(page)).evaluate(win => { win.unmaximize(); win.setContentSize(760, 560); });
  assert(await page.evaluate(() => document.querySelector('main').scrollWidth <= document.querySelector('main').clientWidth));
  await snap(page, 'publish-groups-small');
  const credits = await opened(() => link(animation).click());
  const field = id => credits.locator('#' + id);
  const visiblePaths = () => credits.locator('#items strong').allTextContents();
  const ready = () => credits.locator('#workspace:enabled').waitFor({ timeout: 35000 });
  const inView = control => control.evaluate(node => {
    const bounds = node.getBoundingClientRect();
    return bounds.height > 0 && bounds.top >= 0 && bounds.bottom <= innerHeight;
  });
  // Simulate an external replacement on this isolated project only. Return
  // the exact original contents before continuing the delivery comparison.
  const replacement = 'game/animation/blur.json';
  assert(files.includes(replacement));
  const filename = path.join(project, replacement);
  const original = await fs.readFile(filename);
  async function replaceWhile(check) {
    try {
      await fs.writeFile(filename, Buffer.concat([original, Buffer.from(' ')]));
      await field('refresh').click();
      await ready();
      await check();
    } finally {
      await fs.writeFile(filename, original);
    }
  }
  await ready();
  await field('release-scope').waitFor();
  assert.deepEqual(await visiblePaths(), files);
  assert.equal(await field('select-all').isChecked(), false);
  assert(await field('edit').isDisabled());
  await snap(credits, 'credit-scope');
  await field('show-all').click();
  assert.equal((await visiblePaths()).length, files.length + 3);
  await link(figures).click();
  await field('scope-label').filter({ hasText: '立绘' }).waitFor();
  assert.deepEqual(await visiblePaths(), ['game/figure/角色A.png', 'game/figure/角色B.png']);
  await link(animation).click();
  await field('scope-label').filter({ hasText: '内置模板' }).waitFor();
  await ready();
  await field('select-all').check();
  await replaceWhile(async () => {
    assert.match(await field('status').innerText(), /1 项.*取消勾选/);
    assert.match(await field('selection-count').innerText(), /选中 17 项/);
    assert(!await credits.getByRole('checkbox', { name: '选择 ' + replacement }).isChecked());
  });
  await field('clear').click();
  await link(animation).click();
  await field('scope-label').filter({ hasText: '内置模板' }).waitFor();
  await ready();
  await field('select-all').check();
  await field('edit').click();
  await field('entry-status').selectOption('ready');
  await field('author').fill('隔离测试');
  await field('source').fill('内置模板比对样本');
  await field('license').fill('TEST_ONLY_DO_NOT_DISTRIBUTE');
  await link(figures).click();
  await field('status').filter({ hasText: '请先结束当前编辑' }).waitFor();
  assert(await inView(field('status')), 'Blocked navigation must be visible');
  assert.equal(await field('license').inputValue(), 'TEST_ONLY_DO_NOT_DISTRIBUTE');
  assert.deepEqual(await visiblePaths(), files);
  await field('preview').click();
  assert.equal(await credits.locator('#originals summary').count(), files.length);
  await field('back').click();
  await assert.rejects(fs.stat(ledger), { code: 'ENOENT' });
  await field('preview').click();
  await replaceWhile(async () => {
    assert(await field('preview').isDisabled());
    assert(!await field('review').isVisible());
    assert.match(await field('conflict').innerText(), /1 项素材已更换/);
    assert(await inView(field('conflict')));
    assert.equal(await field('license').inputValue(), 'TEST_ONLY_DO_NOT_DISTRIBUTE');
    await assert.rejects(fs.stat(ledger), { code: 'ENOENT' });
  });
  await field('refresh').click();
  await ready();
  await field('preview').click();
  step('Replaced a same-name animation after selection and during review. Prevented accidental registration, preserved draft, then restored the exact original bytes.');
  await field('save').click();
  await field('status').filter({ hasText: '已保存 18 项' }).waitFor();
  await ready();
  assert(await field('edit').isDisabled());
  assert(!await field('release-scope').isVisible());
  assert.equal(await field('issues').innerText(), '3');
  assert(await field('credits').isDisabled());
  const saved = JSON.parse(await fs.readFile(ledger, 'utf8'));
  assert.deepEqual(Object.keys(saved.entries).sort(), files);
  assert(Object.values(saved.entries).every(row => row.status === 'ready' && row.license === 'TEST_ONLY_DO_NOT_DISTRIBUTE'));
  await page.locator('#checked-assets').filter({ hasText: '18 个已核对来源' }).waitFor({ timeout: 35000 });
  assert.equal(await animation.count(), 0);
  assert.equal(await figures.count(), 1);
  await button(page, '公开署名').click();
  await page.locator('#rights').waitFor();
  assert.match(await page.locator('#credit-state').innerText(), /18 \/ 21/);
  assert(!await page.locator('#credit-option').isVisible());
  assert(await page.locator('#include-credits').isDisabled());
  assert.equal(await page.locator('#credit-text').textContent(), '');
  await button(page, '检查结果').click();
  await link(figures).click();
  await field('scope-label').filter({ hasText: '立绘' }).waitFor();
  assert.equal((await visiblePaths()).length, 2);
  await closeWindow(credits);
  step('Matched all 18 template animations, scoped both groups, protected an active draft and previewed before saving. Release refreshed with three unregistered images.');
}

export async function publishBlank(controls) {
  const { app, editor, folder, result, accept, opened, menu, snap, step, closeWindow, handoff } = controls;
  const destination = folder('release');
  await fs.mkdir(destination);
  const select = dir => app.evaluate(({ dialog }, dir) => {
    dialog.showOpenDialog = async (...args) => args.at(-1).buttonLabel === '选择此文件夹'
      ? { canceled: false, filePaths: [dir] } : { canceled: true };
  }, dir);
  async function deliver(format) {
    await accept('确认发布');
    const page = await opened(() => menu(editor, '创作工具', '发布作品…'));
    const ready = () => page.locator('main[aria-busy="false"]').waitFor({ timeout: 150000 });
    await ready();
    await page.locator('input[name=format][value=' + format + ']').check();
    await ready();
    if (format === 'pack') await checkRegistration(page, controls);
    else assert(!await page.locator('#keep-directory').isChecked());
    await ready();
    await snap(page, 'publish-' + format);
    assert(await page.locator('#publish').isEnabled(), await page.locator('#findings').innerText());
    if (format === 'pack') {
      const program = folder('dummy-player');
      const nested = path.join(program, 'resources');
      await fs.mkdir(nested, { recursive: true });
      await fs.writeFile(path.join(program, 'makenovel-player.json'), '{}');
      await select(nested);
      await accept();
      const count = () => app.evaluate(() => globalThis.calls.filter(call => call.title === '确认发布').length);
      const before = await count();
      await page.locator('#publish').click();
      await ready();
      assert.match(await page.locator('#feedback').innerText(), /程序目录外/);
      assert.equal(await count(), before);
      assert.deepEqual(await fs.readdir(nested), []);
      assert(await page.locator('#publish').isEnabled());
      await accept('确认发布');
      step('Rejected a Player subfolder before confirmation and preserved the review for another choice.');
    }
    await select(destination);
    await page.locator('#publish').click();
    await ready();
    assert(await page.locator('#completed').isVisible(), (await page.locator('main').innerText()).slice(0, 1120));
    const file = (await page.locator('#location').innerText()).trim();
    assert.equal(path.dirname(file), destination);
    assert((await fs.stat(file)).isFile());
    if (format === 'pack') await handoff(page, file, ready);
    await closeWindow(page);
    return file;
  }
  const pack = await deliver('pack');
  result.zip = await deliver('zip');
  assert.deepEqual((await fs.readdir(destination)).sort(), [pack, result.zip].map(file => path.basename(file)).sort());
  assert(!(await fs.readFile(pack)).includes('TEST_ONLY_DO_NOT_DISTRIBUTE'));
  step('Reopened Studio and published a pack and a standalone ZIP with no directory or private ledger.');
  return pack;
}

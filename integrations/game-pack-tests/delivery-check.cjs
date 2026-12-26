'use strict';
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { test } = require('node:test');
const { pathToFileURL } = require('node:url');
const { chromium } = require(process.env.MAKENOVEL_PLAYWRIGHT_CORE || 'playwright-core');
const { localBrowser } = require('./help-browser.cjs');
const { buildCheckPage } = require('../../desktop/release-check.cjs');
const { fileDigest } = require('../../desktop/delivery-digest.cjs');

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const data = text => Buffer.concat([Buffer.alloc(8 * 1024 * 1024), Buffer.from(text)]);

test('a refused Windows copy offers a fresh ZIP review without publishing or carrying over choices', async t => {
  const browser = await chromium.launch({ executablePath: localBrowser(chromium), headless: true });
  t.after(() => browser.close());
  const release = pathToFileURL(path.resolve(__dirname, '../../desktop/release.html')).href;
  for (const [kind, keep, code, offer, file = 'd3dcompiler_47.dll'] of [
    ['directory', false, 'EPERM', true],
    ['zip', true, 'EACCES', true],
    ['directory', false, 'EPERM', true, '未公开工程名”（EACCES）.txt'],
    ['directory', false, 'EPERM', false, null],
    ['zip', false, 'EACCES', false],
    ['directory', false, 'EIO', false],
  ]) {
    const page = await browser.newPage({ offline: true, viewport: { width: 760, height: 560 },
      timezoneId: keep ? 'America/St_Johns' : 'Asia/Shanghai' });
    page.setDefaultTimeout(7000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('request', r => { if (!r.url().startsWith('file:')) errors.push(r.url()); });
    // Only the desktop bridge is simulated. A check must never double as consent to write.
    await page.addInitScript(({ kind, code, file }) => {
      const actions = window.releaseActions = [];
      window.copied = [];
      Object.defineProperty(navigator, 'clipboard', { value: { async writeText(text) {
        if (window.refuseClipboard) throw new Error('clipboard disabled');
        window.copied.push(text);
      } } });
      window.studioRelease = {
        onFormat: show => show(kind),
        onCreditsChanged() {},
        check(format) {
          actions.push(['check', format]);
          return { data: {
            kind: format, token: 'review-' + actions.length, gameName: '测试工程', previousHash: 'a'.repeat(64),
            counts: { error: 0, warning: 0, info: 0 }, issues: [], sceneCount: 1, routeCount: 0,
            files: [{ path: 'WebGAL.exe', scope: 'runtime', size: 512 }],
            credits: { total: 1, ready: 1, missing: 0 }, creditText: '公开署名',
            creditEntry: { scope: 'credits', size: 12, path: '素材署名.txt' },
          } };
        },
        publish(token, credits, directory) {
          actions.push(['publish', token, credits, directory]);
          if (actions.length === 2) return {
            stale: true, error: code === 'EIO' ? '写入失败'
              : 'Windows 拒绝复制“' + (file || 'message-only') + '”（' + code + '）。\nC:\\private\\fixture',
            copyDenial: file && { stage: directory ? 'delivery' : 'export', at: '2026-12-22T17:20:19.687Z', file, code },
          };
          return { data: { kind: 'zip', fileCount: 3, location: 'D:\\game.zip',
            instructions: '完整解压', manifestHash: 'a'.repeat(64) } };
        },
      };
    }, { kind, code, file });
    await page.goto(release);
    const control = id => page.locator('#' + id);
    const actions = () => page.evaluate(() => window.releaseActions);
    await control('review').waitFor();
    await page.locator('[data-panel="rights"]').click();
    await control('include-credits').check();
    if (keep) await control('keep-directory').check();
    await control('publish').click();
    await control('waiting').waitFor();
    assert(await control('completed').isHidden());
    assert(await control('publish').isDisabled());
    assert.equal(await control('review-zip').isVisible(), offer);
    const expected = [['check', kind], ['publish', 'review-1', true, keep]];
    assert.deepEqual(await actions(), expected);
    if (offer) {
      const notice = await control('waiting').innerText();
      const display = file === 'd3dcompiler_47.dll' ? file : '其他文件';
      assert(notice.includes(display === '其他文件' ? '复制文件' : display) && notice.includes(code));
      assert.equal(await control('review-zip').innerText(), keep ? '检查 ZIP（不含试玩目录）' : '检查 Windows ZIP');
      assert.equal(await page.evaluate(() => document.activeElement.id), 'review-zip');
      assert.doesNotMatch(await page.locator('body').innerText(), /private|未公开工程名/);
      assert(await control('copy-diagnostic').isHidden());
      await page.locator('#diagnostic summary').click();
      assert.match(await control('reason').innerText(), /private/);
      const summary = await control('diagnostic-summary').textContent();
      const stage = keep ? 'Windows ZIP + 试玩目录 · 复制到交付目录' : 'Windows 目录 · 生成播放器';
      const when = keep ? '2026-12-22 13:50:19 UTC-03:30' : '2026-12-23 01:20:19 UTC+08:00';
      assert.equal(summary, `MakeNovel Studio · ${stage}\n${when} · ${code} · ${display}`);
      assert.deepEqual(await page.evaluate(() => window.copied), []);
      await control('copy-diagnostic').press('Enter');
      await page.getByText('已复制诊断摘要。', { exact: true }).waitFor();
      assert.deepEqual(await page.evaluate(() => window.copied), [summary]);
      await page.evaluate(() => { window.refuseClipboard = true; });
      await control('copy-diagnostic').press('Enter');
      await page.getByText('请按 Ctrl+C 复制。', { exact: true }).waitFor();
      assert.equal(await page.evaluate(() => window.getSelection().toString()), summary);
      assert.equal(await page.evaluate(() => document.activeElement.id), 'diagnostic-summary');
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
        document.querySelector('main').scrollWidth <= document.querySelector('main').clientWidth + 1));
      await control('review-zip').press('Enter');
      await control('review').waitFor();
      assert(await page.locator('[name="format"][value="zip"]').isChecked());
      assert(!await control('keep-directory').isChecked());
      assert(!await control('include-credits').isChecked());
      assert(await control('diagnostic').isHidden());
      assert.equal(await control('reason').textContent(), '');
      assert.equal(await control('diagnostic-summary').textContent(), '');
      assert.equal(await page.locator('#diagnostic details').evaluate(el => el.open), false);
      expected.push(['check', 'zip']);
      assert.deepEqual(await actions(), expected);
      await control('publish').click();
      await control('completed').waitFor();
      assert.deepEqual(await actions(), [...expected, ['publish', 'review-3', false, false]]);
      assert(await control('play').isHidden());
      assert(await control('verify-extraction').isVisible());
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
});

test('offline Windows records retain old save checks without marking the new process exit check as tested', async t => {
  const browser = await chromium.launch({ executablePath: localBrowser(chromium), headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ offline: true, acceptDownloads: true });
  page.setDefaultTimeout(7000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => { if (!request.url().startsWith('file:')) errors.push(request.url()); });
  await page.goto(pathToFileURL(path.resolve(__dirname, '../../docs/evidence/AT49_WINDOWS.html')).href);
  const save = async () => {
    const [file] = await Promise.all([page.waitForEvent('download'), page.locator('#save').click()]);
    return JSON.parse(await fs.readFile(await file.path(), 'utf8'));
  };
  const open = async data => {
    await page.locator('#file').setInputFiles({
      name: '验收记录.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)),
    });
    await page.waitForFunction(() => !document.getElementById('open').disabled);
    return page.locator('#message').innerText();
  };
  const blank = await save();
  assert.equal(blank.schema, 'makenovel.windows-observation/2');
  assert.equal(Object.keys(blank.checks).length, 22);
  const legacy = structuredClone(blank);
  legacy.schema = 'makenovel.windows-observation/1';
  legacy.environment.device = 'QA-01';
  legacy.checks.slots = { state: '符合', note: '普通槽和快档已读回。' };
  delete legacy.checks.quickExit;
  assert.match(await open(legacy), /快速退出待测/);
  const upgraded = await save();
  assert.deepEqual(upgraded, {
    ...legacy, schema: blank.schema, checks: { ...legacy.checks, quickExit: { state: '未测', note: '' } },
  });
  await page.locator('#expand').click();
  const exit = page.locator('[data-case="quickExit"]');
  await exit.locator('select').selectOption('异常');
  await exit.locator('textarea').fill('关窗后仍有进程');
  // A truncated new file or a mislabeled old one must not replace unsaved work.
  for (const data of [{ ...legacy, schema: blank.schema }, { ...blank, schema: legacy.schema }]) {
    assert.match(await open(data), /当前记录保留/);
  }
  const updated = await save();
  assert.deepEqual(updated.checks.quickExit, { state: '异常', note: '关窗后仍有进程' });
  assert.deepEqual(updated.checks.slots, legacy.checks.slots);
  await page.reload();
  assert.match(await open(updated), /已打开记录/);
  assert.deepEqual(await save(), updated);
  assert.deepEqual(errors, []);
});

test('reader checks the chosen game directory offline and names missing, changed and unexpected files', async t => {
  const root = path.resolve(__dirname, '../../docs/evidence/local/delivery-check');
  await fs.mkdir(root, { recursive: true });
  const run = await fs.mkdtemp(path.join(root, 'folder-'));
  console.log('directory screenshots', run);
  const selected = path.join(run, '改名 #100% %20');
  const file = name => path.join(selected, name);
  await fs.mkdir(file('resources'), { recursive: true });
  const items = [
    ['WebGAL.exe', 'test'], ['d3dcompiler_47.dll', 'fixture'],
    ['resources/app.asar', data('example')], ['许可 & 说明.txt', ''], ['开始游戏.txt', '说明'],
  ];
  const entries = [];
  for (const [name, value] of items) {
    const bytes = Buffer.from(value);
    await fs.writeFile(file(name), bytes, { flag: 'wx' });
    const digest = fileDigest();
    digest.update(bytes.subarray(0, 17));
    digest.update(bytes.subarray(17));
    entries.push(digest.finish(name));
  }
  const zip = path.join(run, '游戏.zip');
  await fs.writeFile(zip, 'test archive', { flag: 'wx' });
  const save = async (kind, inputs, entries) => {
    const { html } = await buildCheckPage('Windows', 'test', inputs, { kind, entries });
    const filename = path.join(run, kind + '.html');
    await fs.writeFile(filename, html, { flag: 'wx' });
    return pathToFileURL(filename).href;
  };
  const archive = await save('zip', [{ location: zip }], entries);
  const directory = await save('directory', [], entries.slice(0, -1));
  const browser = await chromium.launch({ executablePath: localBrowser(chromium), headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ offline: true });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('request', r => { if (!r.url().startsWith('file:')) errors.push(r.url()); });
  page.setDefaultTimeout(7000);
  const check = async (folder, expected) => {
    const picker = page.waitForEvent('filechooser');
    await page.locator('#choose-folder').click();
    await (await picker).setFiles(folder);
    await page.getByRole('status').filter({ hasText: expected }).waitFor();
  };
  await page.goto(archive);
  assert.equal(await page.locator('#choose-folder').textContent(), '选择解压目录');
  await page.locator('#picker').setInputFiles(zip);
  await page.getByRole('status').filter({ hasText: '文件一致' }).waitFor();
  await check(selected, '5 个文件一致');
  await fs.unlink(file('d3dcompiler_47.dll'));
  await fs.writeFile(file('resources/app.asar'), data('examplx'));
  await fs.writeFile(file('多出 & #1.txt'), 'extra', { flag: 'wx' });
  await check(selected, '缺少 1');
  const issues = page.locator('#issues');
  assert.match(await issues.innerText(), /缺少.*d3dcompiler_47\.dll/);
  assert.match(await issues.innerText(), /内容不符.*resources\/app\.asar/);
  assert.match(await issues.innerText(), /多出.*多出 & #1\.txt/);
  for (const [width, colorScheme] of [[880, 'light'], [320, 'dark']]) {
    await page.setViewportSize({ width, height: 680 });
    await page.emulateMedia({ colorScheme });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: path.join(run, width + '.png'), fullPage: true });
  }
  await check(run, /请选择.*WebGAL\.exe/);
  assert.equal(await issues.textContent(), '');
  await fs.writeFile(file('d3dcompiler_47.dll'), 'fixture', { flag: 'wx' });
  await fs.writeFile(file('resources/app.asar'), data('example'));
  await fs.unlink(file('多出 & #1.txt'));
  await fs.unlink(file('开始游戏.txt'));
  await check(selected, '缺少 1');
  assert.match(await issues.innerText(), /开始游戏\.txt/);
  await page.goto(directory);
  assert(await page.locator('#choose').isHidden());
  assert.equal(await page.locator('#choose-folder').textContent(), '选择游戏目录');
  await check(selected, '4 个文件一致');
  await page.locator('#folder-list > summary').click();
  assert.equal(await page.locator('#folder-list code').count(), 4);
  assert.equal(await issues.textContent(), '');
  assert.deepEqual(errors, []);
});

test('local delivery page checks the entire file, handles renamed copies and discards stale results', async t => {
  const folder = path.resolve(__dirname, '../../docs/evidence/local/delivery-check');
  await fs.mkdir(folder, { recursive: true });
  const run = await fs.mkdtemp(path.join(folder, 'run-'));
  console.log('screenshots', run);
  // Same size and first block, different final partial blocks.
  const files = [{ name: 'Player.zip', bytes: data('abcdefg') }, { name: 'Player-setup.exe', bytes: data('abcdefo') },
    { name: "作者 & $' #1.txt", bytes: Buffer.from('credit') }];
  const inputs = files.map(file => ({ location: path.join(run, file.name) }));
  for (const [i, { location }] of inputs.entries()) await fs.writeFile(location, files[i].bytes, { flag: 'wx' });
  const { html } = await buildCheckPage('MakeNovel Player', '1.0.0', inputs);
  const pageFile = path.join(run, '核对文件.html');
  await fs.writeFile(pageFile, html, { flag: 'wx' });
  const browser = await chromium.launch({ executablePath: localBrowser(chromium), headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ offline: true });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => { if (!request.url().startsWith('file:')) errors.push(request.url()); });
  page.setDefaultTimeout(6000);
  await page.goto(pathToFileURL(pageFile).href);
  const status = page.getByRole('status');
  const select = async (name, text, kind) => {
    // A synthetic drop avoids repeatedly serializing 8 MiB through Playwright.
    await page.evaluate(({ name, text }) => {
      const parts = text.length === 7 ? [new Uint8Array(8 * 1024 * 1024), text] : [text];
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File(parts, name));
      document.dispatchEvent(new DragEvent('drop', { dataTransfer, cancelable: true }));
    }, { name, text });
    await page.locator('#state[data-state="' + kind + '"]').waitFor();
    return status.textContent();
  };
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'choose');
  const chooser = page.waitForEvent('filechooser');
  await page.keyboard.press('Enter');
  await (await chooser).setFiles(inputs[0].location);
  await page.locator('#state[data-state="success"]').waitFor();
  assert.equal(await status.textContent(), '文件一致');
  assert.match(await select('Player.zip', 'bad', 'error'), /大小不符/);
  assert.match(await select('Player.zip', 'abcdefx', 'error'), /内容不符/);
  assert.match(await select('Player.zip', 'xbcdefg', 'error'), /内容不符/);
  assert.match(await select('Player.zip', 'abcdefo', 'error'), /文件名与内容不符/);
  assert.match(await select('PLAYER-SETUP.EXE', 'abcdefg', 'error'), /文件名与内容不符/);
  assert.match(await select('Player.zip', 'credit', 'error'), /文件名与内容不符/);
  assert.match(await select('副本 #1 <img>.exe', 'abcdefo', 'success'), /Player-setup\.exe.*文件名不同/);
  assert.equal(await page.locator('img').count(), 0);
  assert.equal(await select('Player-setup.exe', 'abcdefo', 'success'), '文件一致');
  // Let a valid operation finish late after cancellation or a replacement drop.
  for (const cancel of [true, false]) {
    await page.evaluate(cancel => {
      const drop = (...texts) => {
        const dataTransfer = new DataTransfer();
        for (const text of texts) dataTransfer.items.add(new File([new Uint8Array(8 * 1024 * 1024), text], 'Player.zip'));
        document.dispatchEvent(new DragEvent('drop', { dataTransfer, cancelable: true }));
      };
      drop('abcdefg');
      if (cancel) document.getElementById('choose').click();
      else drop('abc', 'abc');
    }, cancel);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    assert.match(await status.textContent(), cancel ? /已取消/ : /每次选择一个/);
  }
  await select('Player.zip', 'abcdefg', 'success');
  for (const summary of await page.locator('summary').all()) await summary.click();
  assert.deepEqual(await page.locator('code').allTextContents(), files.map(f => hash(f.bytes)));
  for (const [width, colorScheme] of [[880, 'light'], [320, 'dark']]) {
    await page.setViewportSize({ width, height: 680 });
    await page.emulateMedia({ colorScheme });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: path.join(run, width + '.png'), fullPage: true });
  }
  await page.addInitScript(() => Object.defineProperty(window, 'crypto', { value: {} }));
  await page.reload();
  assert.match(await status.textContent(), /手动核对/);
  assert.doesNotMatch(await status.textContent(), /SHA256SUMS/);
  assert(await page.locator('#choose').isDisabled());
  assert(await page.locator('#controls').isHidden());
  const manual = await browser.newPage({ javaScriptEnabled: false, offline: true });
  await manual.goto(pathToFileURL(pageFile).href);
  assert(await manual.locator('#controls').isHidden());
  assert.match(await manual.locator('body').innerText(), /手动核对/);
  assert.deepEqual(await manual.locator('bdi').allTextContents(), files.map(f => f.name));
  for (const summary of await manual.locator('summary').all()) await summary.click();
  assert.deepEqual(await manual.locator('code').allInnerTexts(), files.map(f => hash(f.bytes)));
  await manual.close();
  assert.deepEqual(errors, []);
});

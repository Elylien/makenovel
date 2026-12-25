/** Edit a work in Studio and open its gallery in both desktop players. */
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { makeToneWav } from '../stage-demo/generate.mjs';
import { settledAutomaticSave } from './browser-state.mjs';
import { stageContains } from './stage-text.mjs';
import { editionOnDisk } from './reader-reset.mjs';

async function galleryPack({ author, studio, folder, start, stop, button, snap, step, until, accept, menu,
  opened, closeWindow, resizeProduction, calls, help, zipOnly, extractDelivery, result }) {
  const project = '鉴赏 #2 %20';
  const root = path.join(author, 'games', project);
  const pathInGame = name => path.join(root, 'game', name);
  for (const dir of ['scene', 'bgm', 'background', 'video', 'template']) await fs.mkdir(pathInGame(dir), { recursive: true });
  await fs.writeFile(pathInGame('template/template.json'), '{"name":"项目样式"}');
  await fs.writeFile(pathInGame('config.txt'), [
    'Game_name:鉴赏检查;', 'Game_key:gallery-check;', 'Default_Language:zh_CN;',
    'Enable_Continue:true;', 'Enable_Appreciation:true;', 'Title_bgm:首页.wav;', '',
  ].join('\n'));
  for (const [name, tone] of [['首页', 262], ['轨道', 294], ['乐曲', 330]]) {
    await fs.writeFile(pathInGame('bgm/' + name + '.wav'), makeToneWav([tone, tone], 6, { gain: 0.01 }));
  }
  for (const [source, name] of [['背景', '背景'], ['角色A', '立绘甲'], ['角色B', '立绘乙']]) {
    await fs.copyFile(new URL('../../desktop/lesson-assets/' + source + '.png', import.meta.url),
      pathInGame('background/' + name + '.png'));
  }
  // Local VP8 fixture, 96 × 54. A solid square crosses a solid background
  // in 12 frames from a canvas capture. No audio or external assets.
  await fs.copyFile(new URL('../../desktop/tests/fixtures/gallery-motion.webm', import.meta.url),
    pathInGame('video/位移.webm'));
  await fs.copyFile(pathInGame('video/位移.webm'), pathInGame('background/位移.webm'));
  await fs.writeFile(pathInGame('bgm/错误.wav'), 'not a sound');
  const more = ['画面 #100% %20', '画面二', '画面三', '画面四', '画面五', '画面六', '画面七', '画面八'];
  for (const name of more) await fs.copyFile(pathInGame('background/背景.png'), pathInGame('background/' + name + '.png'));
  await fs.writeFile(pathInGame('scene/start.txt'), [
    'unlockCg:背景.png -name=背景图;',
    'unlockCg:立绘乙.png -name=表情二 -series=人物系列 -order=2;',
    'unlockCg:立绘甲.png -name=表情一 -series=人物系列 -order=1;',
    ...more.map((name, i) => 'unlockCg:' + name + '.png -name=' + (i ? name : '特殊文件名') + ';'),
    'unlockCg:缺失.png -name=未收录文件;',
    'unlockCg:位移.webm -name=背景影片;',
    'unlockBgm:轨道.wav -name=试听一;', 'unlockBgm:乐曲.wav -name=试听二;',
    'unlockBgm:错误.wav -name=损坏音轨;',
    'say:保留这句。;', 'say:下一句。;', 'end;', '',
  ].join('\n'));
  const file = pathInGame('scene/start.txt');
  const read = () => fs.readFile(file, 'utf8');
  const initial = await read();
  await stop();
  const library = await start();
  const ready = async () => {
    const book = await opened(() => library.evaluate(id => window.makenovelDesktop.openProject(id), project));
    await book.getByRole('tab', { name: '导出', exact: true }).waitFor({ timeout: 45000 });
    await resizeProduction(book, 1366, 820);
    if (!await button(book, '添加对白').isVisible()) await button(book, '打开 start.txt').click();
    await button(book, '添加对白').waitFor();
    return book;
  };
  let editor = await ready();
  const first = () => editor.locator('[data-source-start-line="0"]');
  const picker = editor.locator('[data-command-dialog="true"]');
  const insert = button(first(), '本句前插入句子');
  const add = async () => {
    await insert.press('Enter');
    const search = picker.getByRole('searchbox', {name: '查找语句'});
    await search.fill('unlockCg');
    await search.press('Enter');
    await button(picker, '背景目录').waitFor();
    await button(picker, '影片目录').click();
    await button(picker, '位移.webm').waitFor();
  };
  await add();
  await snap(editor, 'gallery-picker');
  await button(picker, '关闭').first().click();
  await picker.waitFor({state:'hidden'});
  assert.equal(await read(), initial);
  await add();
  await button(picker, '位移.webm').press('Enter');
  await picker.waitFor({state:'hidden'});
  const input = () => first().getByRole('textbox', {name: '解锁名称'});
  await input().waitFor();
  const nextRow = () => editor.locator('[data-source-start-line="1"]');
  assert.equal(await nextRow().getByRole('textbox', { name: '解锁名称' }).inputValue(), '背景图');
  await button(first(), '选择音乐').click();
  await button(editor, '轨道.wav').waitFor();
  await editor.keyboard.press('Escape');
  await button(editor, '轨道.wav').waitFor({state:'hidden'});
  await first().getByText('位移.webm', { exact: true }).waitFor();
  await input().fill('无效;参数');
  await first().getByRole('alert').waitFor();
  await input().press('Escape');
  assert.equal(await input().inputValue(), '');
  await input().fill('位移动画');
  await input().press('Enter');
  await until(async () => await input().inputValue() === '位移动画', 'video name');
  await button(editor, '撤销').click();
  await until(async () => await input().inputValue() === '', 'undo video name');
  await button(editor, '重做').click();
  await until(async () => await input().inputValue() === '位移动画', 'redo video name');
  await input().focus();
  await help(editor, 'gallery', '影片目录');
  assert.equal(await input().inputValue(), '位移动画');
  assert.equal(await read(), initial);
  await snap(editor, 'gallery-form');
  await button(editor, '保存脚本').click();
  await until(async () => (await read()).includes('位移动画'), 'authored video unlock');
  const saved = await read();
  const [line, ...rest] = saved.split('\n');
  assert.match(line, /^unlockCg:位移\.webm /);
  assert.match(line, / -video(?: |;)/);
  assert.match(line, / -name=位移动画(?: |;)/);
  assert.match(line, /@makenovel-node /);
  assert.equal(rest.join('\n'), initial);
  await closeWindow(editor);
  editor = await ready();
  await first().getByText('位移.webm', {exact:true}).waitFor();
  assert.equal(await input().inputValue(), '位移动画');
  const prior = new Set(await fs.readdir(folder('delivery')));
  await accept('封存并制作作品包');
  await menu(editor, '创作工具', '制作当前作品的轻量作品包…');
  await until(async () => (await calls()).some(row => row.title === '作品包已就绪'), 'seal authored gallery', 50000);
  const packs = (await fs.readdir(folder('delivery'))).filter(name => name.endsWith('.mnpkg') && !prior.has(name));
  assert.equal(packs.length, 1);
  let directory;
  if (studio !== '--development') {
    const release = await opened(() => menu(editor, '创作工具', '发布作品…'));
    const idle = (timeout = 35000) => release.locator('main[aria-busy="false"]').waitFor({ timeout });
    await idle();
    const kind = zipOnly ? 'zip' : 'directory';
    await release.locator(`input[name=format][value=${kind}]`).check();
    await idle();
    const publish = release.locator('#publish');
    // The light pack keeps a missing reference for the reader's error case.
    // Windows release must block this version. Supply the original and review again.
    assert(await publish.isDisabled());
    assert.match(await release.locator('#findings').innerText(), /缺少素材 · 缺失\.png/);
    await fs.copyFile(pathInGame('background/背景.png'), pathInGame('background/缺失.png'));
    await release.locator('#check').click();
    await idle();
    assert(await publish.isEnabled(), await release.locator('#findings').innerText());
    if (zipOnly) assert(!await release.locator('#keep-directory').isChecked());
    await accept('确认发布');
    await publish.click();
    await idle(180000);
    assert(await release.locator('#completed').isVisible(), await release.locator('main').innerText());
    const output = await release.locator('#location').innerText();
    assert.equal(path.dirname(output), folder('delivery'));
    if (zipOnly) {
      assert.equal(path.extname(output), '.zip');
      await assert.rejects(fs.stat(output.slice(0, -4)), { code: 'ENOENT' });
      result.zip = output;
      directory = await extractDelivery(output, '鉴赏试玩 #100% %20');
      result.extracted = directory;
    } else {
      directory = output;
    }
    await fs.access(path.join(directory, 'WebGAL.exe'));
    await closeWindow(release);
    step('Blocked Windows publication with a missing image, supplied that image, rechecked and ' +
      (zipOnly ? 'extracted the reviewed ZIP.' : 'exported the reviewed directory.'));
  }
  assert.equal(await read(), saved);
  await closeWindow(editor);
  step('Chose the video folder, cancelled an audio replacement, undid and redid the name and reopened the saved command in Studio.');
  return { pack: folder('delivery/' + packs[0]), directory };
}

export async function checkGallery(context) {
  const { openPack, openGame, stop, result } = context;
  const { pack, directory } = await galleryPack(context);
  result.gallery = { player: await checkReader(context, () => openPack(pack), 'mnplay:') };
  if (directory) {
    const standalone = async () => {
      await stop();
      return openGame(directory, 'gallery-game');
    };
    result.gallery.standalone = await checkReader(context, standalone, 'file:');
    assert.deepEqual(result.gallery.standalone, result.gallery.player);
  }
}

async function checkReader(context, launch, protocol) {
  const { button, stageText, advance, until } = context;
  const snap = (page, name) => context.snap(page, protocol === 'file:' ? 'standalone-' + name : name);
  const step = note => context.step((protocol === 'file:' ? 'Standalone' : 'Player') + ': ' + note);
  const page = await launch();
  await page.locator('.html-body__title-enter').click({ timeout: 25000 });
  assert.equal(await button(page, '鉴赏模式').getAttribute('aria-disabled'), 'true');
  await button(page, '开始游戏').click();
  await stageText(page, '保留这句。').waitFor();
  await page.getByText('标题', { exact: true }).first().locator('..').click();
  await button(page, '是').click();
  const title = () => page.locator('#currentBgm').evaluate(el => ({
    src: el.getAttribute('src'), muted: el.muted, paused: el.paused, time: el.currentTime,
  }));
  const open = button(page, '鉴赏模式');
  await open.waitFor();
  await settledAutomaticSave(page, '保留这句。');
  const ns = await page.evaluate(() => new URL(location.href).protocol);
  assert.equal(ns, protocol);
  const before = await editionOnDisk(page);
  assert(before.rows.some(([k]) => k === '-saves-fast'));
  assert(before.rows.some(([k]) => k === ''));
  const original = await title();
  assert.equal(original.src, './game/bgm/首页.wav');
  await page.evaluate(() => { window.titleTrack = document.getElementById('currentBgm'); });
  const checkTitle = async (muted = false) => {
    const state = await title();
    assert.equal(await page.evaluate(() => window.titleTrack === document.getElementById('currentBgm')), true);
    assert.equal(state.src, original.src);
    assert.equal(state.muted, muted);
    assert.equal(state.paused, original.paused);
  };
  await open.press('Enter');

  const gallery = page.getByRole('dialog', {name: '鉴赏模式', exact: true});
  const click = name => button(gallery, name).click();
  const filter = gallery.getByRole('searchbox');
  const art = gallery.getByRole('region', {name: '画面'});
  const tab = name => gallery.locator('nav').getByRole('button', {name: new RegExp('^' + name)});
  const focused = el => el.evaluate(node => node === document.activeElement);
  await gallery.waitFor();
  assert(await focused(tab('画面')));
  assert.equal(await art.getByRole('button').count(), 8);
  await until(() => art.locator('img').evaluateAll(images => images.length === 8 && images.every(img =>
    img.complete && img.naturalWidth && getComputedStyle(img).objectFit === 'contain')), 'uncropped thumbnails');
  assert.equal(await gallery.locator('video, audio').count(), 0);
  await snap(page, 'gallery-art');
  await click('下一页');
  await click('未收录文件');
  if (protocol === 'mnplay:') {
    await gallery.getByRole('alert').filter({hasText:'当前版本缺少此文件'}).waitFor();
  } else {
    await until(() => gallery.getByRole('dialog').locator('img').evaluate(img =>
      img.complete && img.naturalWidth > 0 && decodeURIComponent(img.getAttribute('src')) === './game/background/缺失.png'),
    'image added before Windows release');
  }
  await click('返回列表');
  assert(await focused(button(gallery, '未收录文件')));
  await click('上一页');
  await click('特殊文件名');
  const viewer = gallery.getByRole('dialog');
  const openedImage = async (name, file) => {
    await until(() => viewer.locator('img').evaluate((el, expected) =>
      el.alt.includes(expected) && el.complete && el.naturalWidth > 0, name), 'full image ' + name);
    assert.equal(decodeURIComponent(await viewer.locator('img').getAttribute('src')), './game/background/' + file + '.png');
  };
  await openedImage('特殊文件名', '画面 #100% %20');
  await page.keyboard.press('Escape');
  await filter.fill('人物系列');
  assert.equal(await art.getByRole('button').count(), 1);
  await button(art, '人物系列').press('Enter');
  await openedImage('表情一', '立绘甲');
  await page.keyboard.press('ArrowRight');
  await openedImage('表情二', '立绘乙');
  await snap(page, 'gallery-series');
  // A native scrollbar can reduce the available width and height after zoom.
  // Compare in CSS pixels with the current scrollport in each host.
  const imageSize = async factor => {
    await viewer.getByText(factor * 100 + '%', { exact: true }).waitFor();
    const size = await viewer.locator('img').evaluate(img => {
      const frame = img.closest('button').parentElement;
      return {
        width: img.offsetWidth, height: img.offsetHeight,
        viewWidth: frame.clientWidth, viewHeight: frame.clientHeight,
        x: frame.scrollLeft - (frame.scrollWidth - frame.clientWidth) / 2,
        y: frame.scrollTop - (frame.scrollHeight - frame.clientHeight) / 2,
      };
    });
    const detail = JSON.stringify({ factor, ...size });
    assert(size.viewWidth > 0 && size.viewHeight > 0, detail);
    assert(Math.abs(size.width - factor * size.viewWidth) <= 2, detail);
    assert(Math.abs(size.height - factor * size.viewHeight) <= 2, detail);
    assert(Math.abs(size.x) <= 2 && Math.abs(size.y) <= 2, detail);
    return [size.width, size.height];
  };
  const initialSize = await imageSize(1);
  await click('放大');
  const zoomed = await imageSize(1.5);
  assert(zoomed.every((length, index) => length > initialSize[index]));
  await page.keyboard.press('0');
  assert.deepEqual(await imageSize(1), initialSize);
  await viewer.locator('img').click();
  await button(viewer, '显示控件').waitFor();
  assert.equal(await button(viewer, '返回列表').count(), 0);
  await snap(page, 'gallery-full');
  await page.keyboard.press('Escape');
  await button(viewer, '返回列表').waitFor();
  await page.keyboard.press('Escape');
  assert(await focused(button(art, '人物系列')));
  await filter.fill('不匹配');
  await gallery.getByText('无匹配项').waitFor();
  await filter.press('Escape');
  assert.equal(await filter.inputValue(), '');
  await checkTitle();
  step('Filtered unlocked artwork, paged, ' + (protocol === 'mnplay:' ? 'diagnosed a missing file' : 'viewed the repaired image') +
    ', opened literal # and %20, changed variants, zoomed and restored focus.');

  await tab('音乐').click();
  const audio = gallery.locator('audio');
  const playing = el => until(() => el.evaluate(media => !media.paused && media.currentTime > .06), 'media playback');
  const checkSeek = async (media, slider, kind) => {
    await until(() => slider.isEnabled(), kind + ' duration');
    const position = await media.evaluate(el => el.currentTime);
    const thumb = await slider.evaluate(el => el.valueAsNumber);
    assert(Math.abs(thumb - position) <= .05001, JSON.stringify({ kind, position, thumb }));
    const check = async (target, prior = -1) => {
      await until(() => media.evaluate(el => !el.seeking), kind + ' seek');
      const actual = await media.evaluate(el => ({ time: el.currentTime, paused: el.paused }));
      const value = await slider.evaluate(el => el.valueAsNumber);
      assert(actual.paused && actual.time > prior && Math.abs(actual.time - target) < .001 &&
        Math.abs(value - target) < .001, JSON.stringify({ kind, prior, target, ...actual, value }));
    };
    await slider.press('ArrowRight');
    await check(thumb + .1, position);
    await slider.press('Home');
    await check(0);
    // No waits between key presses. A delayed timeupdate must not reset the thumb.
    for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowRight');
    await check(.6);
    await page.keyboard.press('ArrowLeft');
    await check(.5);
    await checkTitle();
  };
  await click('试听一');
  await playing(audio);
  await checkTitle(true);
  await click('暂停');
  await checkTitle();
  const musicSeek = gallery.getByRole('slider', { name: '播放进度' });
  await checkSeek(audio, musicSeek, 'music');
  await musicSeek.press('End');
  await musicSeek.press('Home');
  await click('单曲循环');
  assert(await audio.evaluate(el => el.loop && el.currentTime < .2));
  await click('播放');
  await playing(audio);
  await click('下一首');
  await playing(audio);
  assert.equal(decodeURIComponent(await audio.getAttribute('src')), './game/bgm/乐曲.wav');
  await checkTitle(true);
  await snap(page, 'gallery-music');
  await filter.fill('试听一');
  await audio.waitFor({state:'detached'});
  await checkTitle();
  await filter.clear();
  await click('损坏音轨');
  const failed = gallery.getByRole('alert').filter({hasText:'无法读取媒体文件'});
  await failed.waitFor();
  await checkTitle();
  await snap(page, 'gallery-failure');
  await click('重试');
  await failed.waitFor();
  await click('试听二');
  await playing(audio);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await until(() => audio.evaluate(el => el.paused), 'music paused on blur');
  await checkTitle();
  await click('播放');
  await playing(audio);
  await click('停止试听');
  await audio.waitFor({state:'detached'});
  await checkTitle();
  await click('试听一');
  await playing(audio);
  await tab('影片').click();
  await checkTitle();
  step('Tested pause, seek, repeat, next song, search, damaged audio, retry, blur and stop without replacing title music.');

  assert.equal(await gallery.locator('video, audio').count(), 0);
  await click('背景影片');
  await until(() => viewer.locator('video').evaluate(el => el.readyState >= 1), 'motion background');
  assert.equal(decodeURIComponent(await viewer.locator('video').getAttribute('src')), './game/background/位移.webm');
  await click('上一个');
  const video = viewer.locator('video');
  await until(() => video.evaluate(el => el.readyState >= 1), 'video metadata');
  assert.equal(decodeURIComponent(await video.getAttribute('src')), './game/video/位移.webm');
  assert(await video.evaluate(el => el.paused && !el.autoplay && !el.controls && el.videoWidth === 96 && el.videoHeight === 54));
  await checkTitle();
  await button(viewer, '播放').press('Space');
  await playing(video);
  await checkTitle(true);
  await click('暂停');
  await checkTitle();
  const seek = viewer.getByRole('slider', {name: '播放进度'});
  await checkSeek(video, seek, 'movie');
  await click('静音');
  assert(await video.evaluate(el => el.muted));
  await click('播放');
  await playing(video);
  await snap(page, 'gallery-video');
  await click('隐藏控件');
  await button(viewer, '显示控件').waitFor();
  assert.equal(await viewer.getByRole('slider').count(), 0);
  await page.keyboard.press('Escape');
  await seek.waitFor();
  await page.keyboard.press('Escape');
  await video.waitFor({state:'detached'});
  await checkTitle();
  await tab('音乐').click();
  await page.evaluate(() => { window.titleTrack.muted = true; });
  await click('试听一');
  await playing(audio);
  await page.keyboard.press('Escape');
  await gallery.waitFor({state:'detached'});
  await checkTitle(true);
  await page.evaluate(() => { window.titleTrack.muted = false; });
  assert(await focused(open));
  assert.deepEqual(await editionOnDisk(page), before);
  await button(page, '继续游戏').click();
  await stageText(page, '保留这句。').waitFor();
  await snap(page, 'gallery-return');
  step('Played video only on request, exited while music was playing and compared every saved record before continuing.');
  await testQuickReturn({ page, button, stageText, advance, until, step, snap });
  const restarted = await launch();
  await restarted.locator('.html-body__title-enter').click({ timeout: 25000 });
  await button(restarted, '继续游戏').click();
  await stageText(restarted, '下一句。').waitFor();
  assert(await restarted.evaluate(stageContains, '下一句。'));
  await snap(restarted, 'gallery-continue-restart');
  step('Reopened the same work in a fresh process and confirmed the saved line.');
  await testReturnRetry({ page: restarted, button, stageText, until, step, snap });
  return { title: original.src, unchanged: before.rows.length, film: [96, 54], grouped: 2 };
}

async function testQuickReturn({ page, button, stageText, advance, until, step, snap }) {
  const previous = stageText(page, '保留这句。');
  const later = stageText(page, '下一句。');
  await previous.waitFor();
  await settledAutomaticSave(page, '保留这句。');
  // Delay the original version check. Never substitute data or alter the
  // packaged work. A second read during the hold should not cancel the writer.
  await page.evaluate(() => {
    const original = window.fetch;
    let release;
    const pending = new Promise(resolve => { release = resolve; });
    window.heldValidation = 0;
    window.releaseValidation = () => { window.fetch = original; release(); };
    window.fetch = async (...args) => {
      if (String(args[0]).endsWith('/game/makenovel-manifest.json')) {
        window.heldValidation++;
        await pending;
      }
      return original(...args);
    };
  });
  await advance(page, later);
  await page.getByText('标题', { exact: true }).first().locator('..').click();
  await button(page, '是').click();
  const resume = button(page, '继续游戏');
  await resume.waitFor();
  await until(() => page.evaluate(() => window.heldValidation >= 1), 'native return validation');
  try {
    assert.equal(await resume.getAttribute('aria-disabled'), 'false');
    assert.equal(await resume.getAttribute('aria-busy'), 'true');
    await resume.press('Enter');
    await page.getByText('正在保存进度…', { exact: true }).waitFor();
    await snap(page, 'pending-continue');
  } finally { await page.evaluate(() => window.releaseValidation()); }
  await resume.waitFor({ state: 'hidden' });
  await until(async () => (await page.evaluate(stageContains, '保留这句。') || await page.evaluate(stageContains, '下一句。')), 'visible restored line');
  await snap(page, 'after-continue');
  assert(await page.evaluate(stageContains, '下一句。'), 'continue cancelled the title checkpoint and loaded the prior line');
  await settledAutomaticSave(page, '下一句。');
  step('Continued on the current line while the return-to-title save was still validating.');
}

async function testReturnRetry({ page, button, stageText, until, step, snap }) {
  await stageText(page, '下一句。').waitFor();
  await settledAutomaticSave(page, '下一句。');
  const before = await editionOnDisk(page);
  await page.evaluate(() => {
    const original = window.fetch;
    window.restoreReads = () => { window.fetch = original; };
    window.rejectedManifests = 0;
    window.fetch = async (...args) => {
      if (String(args[0]).endsWith('/game/makenovel-manifest.json')) {
        window.rejectedManifests++;
        throw new TypeError('simulated read failure');
      }
      return original(...args);
    };
  });
  const resume = button(page, '继续游戏');
  const warning = page.getByRole('alert').filter({ hasText: '续玩点未保存' });
  try {
    await page.getByText('标题', { exact: true }).first().locator('..').click();
    await button(page, '是').click();
    await warning.waitFor();
    assert.equal(await page.getByRole('alert').count(), 1);
    assert.match(await warning.innerText(), /作品核验失败/);
    await snap(page, 'title-retry');
    const attempts = await page.evaluate(() => window.rejectedManifests);
    await resume.click();
    await until(() => page.evaluate(count => window.rejectedManifests > count, attempts), 'still cannot read manifest');
    await warning.waitFor();
    assert.equal(await resume.getAttribute('aria-busy'), 'false');
    assert.deepEqual(await editionOnDisk(page), before);
  } finally { await page.evaluate(() => window.restoreReads()); }
  await resume.click();
  await resume.waitFor({ state: 'hidden' });
  await stageText(page, '下一句。').waitFor();
  await snap(page, 'title-retried');
  assert.equal(await page.getByRole('alert').count(), 0, 'stale save failure after retry');
  step('Failed the version read twice, checked the unchanged edition and resumed after retry without a stale warning.');
}

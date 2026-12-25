/** Real Studio windows, an isolated project and no desktop clipboard. */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createLessonProject } from '../../desktop/lesson-project.cjs';
import { restoreTestWindow } from './browser-state.mjs';

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const { PNG } = createRequire(import.meta.url)('../../vendor/WebGAL_Terre/node_modules/pngjs');

// Compare actual artwork in stage coordinates. Omit the text box, status
// overlay and letterboxing. Independent halves catch a single missing actor.
async function compareFrames({ folder, result }, reference, sample, threshold) {
  const read = async name => PNG.sync.read(await fs.readFile(folder(name + '.png')));
  const [a,b] = await Promise.all([read(reference), read(sample)]);
  const index = (image, x, y) => {
    const ratio = Math.min(image.width / 2560, image.height / 1440);
    const col = Math.floor(image.width / 2 + (x - 1280) * ratio);
    const row = Math.floor(image.height / 2 + (y - 720) * ratio);
    return 4 * (row * image.width + col);
  };
  const stats = [];
  for (const left of [360, 1280]) {
    let error = 0, count = 0, high = 0, low = 255;
    for (let x = left; x < left + 920; x += 4) for (let y = 180; y < 970; y += 4) {
      const i = index(a,x,y), j = index(b,x,y);
      for (let ch = 0; ch < 3; ++ch) {
        high = Math.max(high, a.data[i + ch]);
        low = Math.min(low, a.data[i + ch]);
        error += Math.abs(a.data[i + ch] - b.data[j + ch]);
        count++;
      }
    }
    assert.ok(high-low>120, 'Missing reference image');
    stats.push(error/count);
  }
  (result.frames ??= []).push({ reference, sample, stats });
  assert(stats.every(mean => mean < threshold), sample+' diverged from '+reference+' '+JSON.stringify(stats));
}
const original = [
  'changeBg:背景.png -next;  保留背景注释',
  'changeFigure:角色A.png -left -next; 左侧 ; @makenovel-node actor.left',
  'changeFigure:角色B.png -right -next; 右侧',
  'say:第一句对白。 -speaker=角色甲;',
  'say:第二句对白。 -speaker=角色乙;',
  'end;', '',
].join('\r\n');

async function setup({ project, scene }) {
  await createLessonProject({ gamesRoot: path.dirname(project), gameName: path.basename(project) });
  const prefix = 'game/figure/';
  const source = await fs.readFile(path.join(project,prefix,'角色A.png'));
  const variants = ['角色A.png','校准 #1%.png','表情.png'];
  const items = variants.map((name,i) => ({
    path: prefix + name, revision: hash(source), anchor: { x: i === 1 ? 390 : 360, y: i === 1 ? 530 : 510 },
  }));
  for (const item of items.slice(1)) await fs.writeFile(path.join(project,item.path), source, { flag: 'wx' });
  const file = path.join(project,'makenovel-figure-layouts','校准 A.json');
  await fs.mkdir(path.dirname(file));
  const plan = JSON.stringify({ schemaVersion: 1, items }, null, 2) + '\n';
  await fs.writeFile(file,plan);
  await fs.writeFile(scene,original);
  return { file, plan, items };
}

async function layoutOf(board) {
  return board.evaluate(root => {
    const visible = selector => {
      const el = root.querySelector(selector);
      const rect = el.getBoundingClientRect();
      const { x, y, width, height } = rect;
      if (width <= 1 || height <= 1 || x < -1 || y < -1 || rect.right > innerWidth + 1 || rect.bottom > innerHeight + 1) {
        throw new Error(selector + ' outside client area: ' + JSON.stringify(rect));
      }
      return { x, y, width, height };
    };
    const canvas = visible('[data-stage-canvas]');
    const timeline = visible('[data-stage-timeline]');
    const inspector = visible('aside');
    const apply = [...root.querySelectorAll('button')].find(el => el.textContent === '应用到草稿');
    const pos = apply.getBoundingClientRect();
    if (pos.bottom > innerHeight || !apply.contains(document.elementFromPoint(pos.x + 10,pos.y + 10))) throw new Error('Apply is obstructed');
    if (root.scrollWidth > root.clientWidth + 1 || document.documentElement.scrollWidth > innerWidth) throw new Error('Horizontal overflow');
    if (Math.abs(canvas.width - canvas.height * 16/9) > 1 || canvas.height < 135 || timeline.height < 140 ||
      canvas.y + canvas.height > timeline.y + 1 || timeline.x + timeline.width > inspector.x + 1) throw new Error('Stage allocation is incorrect');
    return { canvas, timeline, inspector, client: [innerWidth, innerHeight] };
  });
}

export async function checkProduction(context) {
  const { project, scene, button, opened, menu, snap, step, until, open, result, focus, help, stop, closeWindow, stageText, advance } = context;
  const { file, plan, items } = await setup(context);
  let editor = await open();
  const panel = () => editor.locator('[data-makenovel-director-panel]');
  const board = () => panel().locator('[data-stage-board]');
  const click = title => button(board(),title).click();
  const go = async (line, mode) => {
    const row = editor.locator('[data-source-start-line="' + line + '"]');
    await until(async () => {
      if (await row.count()) return true;
      await editor.locator('[data-source-start-line]').first().evaluate((first,n) => {
        let scroller = first.parentElement;
        while (scroller && !/auto|scroll/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
        if (scroller) scroller.scrollBy(0,(n < Number(first.dataset.sourceStartLine) ? -1 : 1) * scroller.clientHeight);
      }, line);
    }, 'scroll to source line ' + line);
    await row.scrollIntoViewIfNeeded();
    await row.hover();
    await button(row,'舞台与声音').click();
    await button(panel(),mode).click();
    await board().waitFor();
    await board().getByText('读取素材…',{ exact:true }).waitFor({state:'hidden'});
  };
  const field = name => board().getByRole('spinbutton',{name,exact:true});
  const number = async (name,value) => {
    await field(name).fill(String(value));
    await field(name).press('Enter');
    assert.equal(Number(await field(name).inputValue()),value);
  };
  const combo = name => board().getByRole('combobox',{name,exact:true});
  const moveRows = () => board().locator('[data-stage-action=move]');
  const timeline = () => board().locator('[data-stage-timeline]');
  const at = index => timeline().locator('[data-action-index="' + index + '"]');
  const actor = key => board().locator('[data-stage-canvas] [data-move-figure="' + key + '"]');
  const plans = () => board().locator('[data-stage-marks]');
  const resize = (width,height) => context.resizeProduction(editor,width,height);
  await menu(editor,'窗口','外观','深色');
  await editor.waitForFunction(() => document.documentElement.classList.contains('dark'));
  await go(3,'摆放立绘');
  await actor('fig-left').waitFor();
  await plans().locator('summary').click();
  await button(plans(),'校准 #1%.png').waitFor();
  await snap(editor,'stage-marks');
  await click('对齐并替换');
  await until(async () => Number(await field('X 偏移').inputValue()) === -40,'actor moved around mark');
  assert.ok(Math.abs(Number(await field('Y 偏移').inputValue()) + 26.667)<.001);
  await click('撤销摆放');
  await combo('缩放基点').selectOption('mark');
  await number('缩放 %',85);
  assert.equal(Number(await field('Y 偏移').inputValue()),-6);
  await click('撤销摆放');
  await number('缩放 %',85);
  await number('层级',3);
  await number('X 偏移',100);
  await click('选中右侧立绘');
  await number('X 偏移',-100);
  await number('缩放 %',90);
  await number('层级',2);
  await click('选中左侧立绘');
  await plans().locator('summary').evaluate(el => { if (!el.parentElement.open) el.click(); });
  await button(plans(),'表情.png').click();
  await fs.writeFile(file,plan+'\n');
  await click('追加表情');
  await board().getByText(/校准方案已改变/).waitFor();
  assert.equal(await timeline().count(),0);
  await fs.writeFile(file,plan);
  await click('追加表情');
  await timeline().waitFor();
  assert.equal(await board().locator('[data-stage-action=expression]').count(),1);
  await snap(editor,'stage-expression');
  await click('重播动作');
  await click('停止');
  assert.equal(await fs.readFile(scene,'utf8'),original);
  step('Swapped around a calibrated mark, anchored the scale, rejected a changed plan, appended an expression and replayed it without writing the scene.');

  await click('移动');
  await number('X 偏移',400);
  await number('时长 ms',900);
  await combo('缓动').selectOption('easeOut');
  await combo('衔接').selectOption('with');
  await combo('追加动作的立绘').selectOption('fig-right');
  await click('移动');
  await number('时长 ms',900);
  const clip = await board().locator('[data-stage-canvas]').boundingBox();
  const right = await actor('fig-right').boundingBox();
  const center = { x:right.x+right.width/2, y:right.y+right.height/2 };
  await editor.mouse.move(center.x,center.y);
  await editor.mouse.down();
  await editor.mouse.move(center.x-210*clip.width/2560,center.y,{steps:6});
  await editor.mouse.up();
  const placed = Number(await field('X 偏移').inputValue());
  assert.ok(placed < -290 && placed > -333,'motion drag '+placed);
  await click('等待');
  await number('时长 ms',320);
  await board().getByRole('checkbox',{name:'禁止跳过'}).check();
  await click('上移');
  assert.equal(await at(6).getAttribute('data-stage-action'),'wait');
  await click('撤销');
  assert.equal(await at(7).getAttribute('data-stage-action'),'wait');
  await click('重做');
  await at(6).press('Alt+ArrowDown');
  assert.equal(await at(7).getAttribute('data-stage-action'),'wait');
  await at(7).dragTo(at(6));
  assert.equal(await at(6).getAttribute('data-stage-action'),'wait');
  await click('撤销');
  await at(7).press('Home');
  assert.equal(await at(0).getAttribute('aria-pressed'),'true');
  await at(0).press('End');
  assert.equal(await at(7).getAttribute('aria-pressed'),'true');
  await at(7).press('Space');
  await button(board(),'暂停').waitFor();
  await click('停止');
  await moveRows().first().click();
  assert.equal(await combo('缓动').inputValue(),'easeOut');
  await number('时长 ms',810);
  await field('时长 ms').fill('3.5');
  assert.ok(await button(board(),'应用到草稿').isDisabled());
  await field('时长 ms').press('Escape');
  assert.equal(await field('时长 ms').inputValue(),'810');
  await snap(editor,'stage-timeline-dark');
  result.layouts = [await layoutOf(board())];
  await help(editor,'stage','立绘');
  await menu(editor,'窗口','外观','浅色');
  await editor.waitForFunction(() => !document.documentElement.classList.contains('dark'));
  await resize(1000,680);
  await delay(250);
  result.layouts.push(await layoutOf(board()));
  await snap(editor,'stage-timeline-small');
  await resize(1420,890);
  await snap(editor,'stage-timeline-light');
  await click('重播本段');
  await click('暂停');
  const slider = board().getByRole('slider',{name:'时间轴位置'});
  await slider.press('Home');
  await slider.press('ArrowRight');
  assert.equal(Number(await slider.inputValue()),1);
  await click('继续');
  await until(async () => await slider.inputValue() === await slider.getAttribute('max'),'end of local replay');
  const frame = name => board().locator('[data-stage-canvas]').screenshot({path:context.folder(name+'.png'),scale:'css',animations:'disabled'});
  await frame('board-first');
  await click('停止');
  await at(3).click();
  await click('移除');
  await click('撤销');
  assert.equal(await at(3).getAttribute('data-stage-action'),'wait');
  assert.equal(await fs.readFile(scene,'utf8'),original);
  await click('应用到草稿');
  await panel().waitFor({state:'detached'});
  await button(editor,'撤销').click();
  await until(() => button(editor,'保存脚本').isDisabled(),'single undo for the complete layout');
  await button(editor,'重做').click();
  await button(editor,'保存脚本').click();
  const text = await until(async () => {
    const text = await fs.readFile(scene,'utf8');
    return text.includes('setTransform:') && text;
  },'stage persisted');
  assert.equal(text.replaceAll('\r\n','').includes('\n'),false);
  assert.ok(text.includes('左侧 ; @makenovel-node actor.left'));
  assert.match(text,/changeFigureDiff:(表情|%E8%A1%A8%E6%83%85)\.png/);
  assert.ok(text.includes('ease=easeOut'));
  assert.ok(text.includes('wait:320 -nobreak'));
  assert.equal(text.split('setTransform:').length,3);
  assert.ok(text.endsWith(original.slice(original.indexOf('say:'))));
  result.motion = { left:400, right:placed, script:hash(text) };
  step('Edited simultaneous endpoints, cue order, waits and easing, sought and replayed the local track. Whole-draft undo and redo preserved notes and CRLF.');

  await stop();
  editor = await open();
  const lineOf = (text,part) => text.split('\n').findIndex(line => line.startsWith(part));
  const firstLine = lineOf(text,'say:');
  await go(firstLine,'动作编排');
  await moveRows().last().click();
  assert.equal(Number(await field('X 偏移').inputValue()),placed);
  await click('取消编排');
  await button(panel(),'取消').click();
  await go(firstLine+1,'摆放立绘');
  await click('选中右侧立绘');
  await click('本句追加移动');
  assert.equal(Number(await field('X 偏移').inputValue()),placed);
  await number('X 偏移',-60);
  await click('退场');
  await snap(editor,'stage-inherited');
  await board().getByRole('slider',{name:'时间轴位置'}).press('End');
  await frame('board-exit');
  await click('停止');
  await click('应用到草稿');
  await button(editor,'保存脚本').click();
  const finalText = await until(async () => {
    const updated = await fs.readFile(scene,'utf8');
    return updated.includes('changeFigure:none') && updated;
  },'inherited move and exit');
  const previous = finalText.split('say:第二')[0];
  assert.ok(previous.startsWith(text.split('say:第二')[0]));
  assert.ok(finalText.includes('-target=fig-right'));
  assert.equal(await fs.readFile(file,'utf8'),plan);
  for (const item of items) assert.equal(hash(await fs.readFile(path.join(project,item.path))),item.revision);
  await snap(editor,'stage-saved');
  const preview = await opened(() => menu(editor,'游玩','在独立窗口游玩当前作品'));
  const fullscreenTool = page => page.getByText(/^(全屏|Full ?Screen)$/i).first().locator('..');
  // Simulate a previous version having saved "on" for this draft. The only
  // writable profile here is an isolated F6 fixture created by this test.
  const displayPreference = (page, seed = false) => page.evaluate(async seed => {
    const read = req => new Promise((resolve,reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const db = await read(indexedDB.open('localforage'));
    try {
      const area = db.transaction('keyvaluepairs',seed ? 'readwrite' : 'readonly').objectStore('keyvaluepairs');
      const keys = (await read(area.getAllKeys())).filter(k => /^makenovel-(unverified-)?v1:([a-f0-9-]{36}:)?[a-f0-9]{64}$/.test(k));
      if (keys.length !== 1) throw new Error('Expected one isolated preference, found '+keys.length);
      const value = await read(area.get(keys[0]));
      if (seed) {
        if (location.hostname !== '127.0.0.1' || !new URL(location.href).searchParams.has('makenovelPreviewSession')) {
          throw new Error('Expected an isolated Studio preview');
        }
        value.optionData.fullScreen = 0;
        await read(area.put(value,keys[0]));
      }
      return value.optionData.fullScreen;
    } finally { db.close(); }
  }, seed);
  async function toggleFullscreen(page, host) {
    const win = await focus(page);
    const before = await win.evaluate(w => w.getContentBounds());
    const tool = fullscreenTool(page);
    await tool.click();
    await page.waitForFunction(() => Boolean(document.fullscreenElement), null, { timeout:6000 });
    await until(() => win.evaluate(w => w.isFullScreen()), host + ' fullscreen', 6000);
    await stageText(page,'第二句对白').waitFor({ timeout:4000 });
    await tool.click();
    await page.waitForFunction(() => !document.fullscreenElement, null, { timeout:6000 });
    const after = await until(async () => {
      const { active, bounds } = await win.evaluate(w => ({ active:w.isFullScreen(), bounds:w.getContentBounds() }));
      return !active && Object.keys(before).every(key => Math.abs(before[key]-bounds[key]) <= 2) && bounds;
    }, host + ' restore window', 6000);
    await stageText(page,'第二句对白').waitFor({ timeout:4000 });
    (result.fullscreen ??= []).push({ host, before, after });
    step(host+' entered fullscreen and returned to the same window and dialogue.');
  }
  async function play(page, prefix) {
    const title = page.locator('.html-body__title-enter');
    await title.waitFor({ timeout:25000 });
    const win = await focus(page);
    const describe = async phase => {
      await restoreTestWindow(page, win, result, prefix + ' ' + phase);
      const display = await win.evaluate(w => ({ fullscreen:w.isFullScreen(), maximized:w.isMaximized(), bounds:w.getContentBounds() }));
      const html = await page.evaluate(() => Boolean(document.fullscreenElement));
      (result.startup ??= []).push({ prefix, phase, ...display, html });
      assert(!display.fullscreen && !html, prefix+' unexpectedly full screen during '+phase);
      return display.bounds;
    };
    await describe('entry');
    await title.click();
    if (prefix === 'player-resume') {
      await page.waitForFunction(() => Boolean(document.fullscreenElement), null, { timeout:6000 });
      await until(() => win.evaluate(w => w.isFullScreen()), 'Player restored fullscreen', 6000);
      await page.getByText(/^(继续游戏|Continue)$/i).first().locator('..').click();
      await stageText(page,'第二句对白').waitFor({ timeout:18000 });
      await fullscreenTool(page).click();
      await page.waitForFunction(() => !document.fullscreenElement, null, { timeout:6000 });
      await until(async () => await displayPreference(page) === 1, 'Player saved window mode');
      await stageText(page,'第二句对白').waitFor({ timeout:4000 });
      step('Player restored fullscreen, resumed the second line and saved the return to window mode.');
      return;
    }
    await page.getByText(/^(开始游戏|Start Game)$/i).first().locator('..').click();
    await stageText(page,'第一句对白').waitFor({ timeout:18000 });
    await delay(900);
    const first = await describe('first line');
    if (prefix === 'production') {
      // Exercise the same F6 preview after minimize/restore on every DPI run.
      await win.evaluate(w => w.minimize());
      await until(() => win.evaluate(w => w.isMinimized()), 'minimize preview', 5000);
    }
    await snap(page,prefix+'-first');
    if (prefix === 'production') {
      const after = await win.evaluate(w => w.getContentBounds());
      assert(Object.keys(first).every(key => Math.abs(first[key] - after[key]) <= 2), 'F6 content bounds changed after minimizing');
      assert(result.restoredWindows?.some(r => r.name === 'production-first.png' && r.before.minimized));
      await stageText(page,'第一句对白').waitFor();
    }
    await advance(page,stageText(page,'第二句对白'));
    await delay(900);
    await snap(page,prefix+'-exit');
    for (const stop of ['first','exit']) {
      const ref = prefix === 'production' ? 'board' : 'production';
      await compareFrames(context,ref+'-'+stop,prefix+'-'+stop,ref === 'board' ? 9 : 4);
    }
    step(prefix+' matched '+(prefix === 'production' ? 'the local timeline' : 'F6')+' at both dialogue stops.');
    if (prefix !== 'moved') await toggleFullscreen(page, prefix);
    if (prefix === 'production') assert.equal(await displayPreference(page, true), 0);
    if (prefix === 'moved') {
      assert.equal(await displayPreference(page), 0);
      step('F6 stayed windowed and left an existing fullscreen preference intact.');
    }
    if (prefix === 'player') {
      await fullscreenTool(page).click();
      await page.waitForFunction(() => Boolean(document.fullscreenElement), null, { timeout:6000 });
      await until(async () => await displayPreference(page) === 0, 'Player saved fullscreen');
    }
  }
  await play(preview,'production');
  await closeWindow(preview);
  await focus(editor);
  assert.equal(await fs.readFile(scene,'utf8'),finalText);
  step('Reopened the saved track, appended a move and exit to the next line without rewriting the previous one. F6 played both dialogue stops.');
  const { checkMedia } = await import('./studio-media.mjs');
  await checkMedia(context,{
    file, plan, items, play, editor,
    async checkMarks(name) {
      await go(firstLine,'摆放立绘');
      await click('选中左侧立绘');
      await plans().locator('summary').click();
      await plans().getByTitle(new RegExp(name.replace('.png',''))).first().waitFor();
      const src = await actor('fig-left').locator('img').getAttribute('src');
      assert.ok(decodeURIComponent(src).endsWith(name),src);
      await snap(editor,'media-relinked');
      await click('取消摆放');
      await button(panel(),'取消').click();
    },
  });
}

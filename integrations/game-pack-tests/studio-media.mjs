import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const missing = filename => fs.stat(filename).then(() => false, error => {
  if (error.code !== 'ENOENT') throw error;
  return true;
});

async function checkLayout(page) {
  await delay(200);
  return page.locator('#asset-manager').evaluate(root => {
    if (root.scrollWidth > root.clientWidth + 1 || document.documentElement.scrollWidth > innerWidth + 1) {
      throw new Error('Media tools overflow');
    }
    const visible = [...root.querySelectorAll('button,select,input')].filter(el => el.getClientRects().length);
    for (const control of visible) {
      const box = control.getBoundingClientRect();
      if (box.left < 0 || box.right > innerWidth || box.width <= 2 || box.height <= 2) throw new Error('Outside workbench: '+control.id);
    }
    return { width:innerWidth, height:innerHeight, controls:visible.length };
  });
}

export async function checkMedia(context, stage) {
  const { project, scene, opened, menu, snap, step, until, open, result, focus, help, stop, closeWindow, accept, calls, button, folder } = context;
  const { file, plan, items, play, checkMarks } = stage;
  let { editor } = stage, page;
  const prefix = 'game/figure/';
  const original = await fs.readFile(scene,'utf8');
  const ledger = path.join(project,'makenovel-asset-credits.json');
  const credits = await fs.readFile(ledger,'utf8');
  const catalog = async () => Object.fromEntries(await Promise.all((await fs.readdir(path.join(project,prefix))).sort().map(async name => [
    prefix + name, hash(await fs.readFile(path.join(project,prefix,name))),
  ])));
  const before = await catalog();
  assert.equal(Object.keys(before).length,4);
  const group = '分组 #1%', dest = '人物/立绘 #2%';
  const invalidRequests = [];
  const entry = name => editor.locator('div[draggable="true"]').getByText(name,{exact:true});
  const tab = name => editor.locator('#tags-container').getByText(name,{exact:true});
  const assets = async () => {
    await focus(editor);
    editor.on('response',response => {
      if (!response.ok() && response.url().includes('/readAssets/')) {
        invalidRequests.push([response.status(),decodeURIComponent(new URL(response.url()).pathname)]);
      }
    });
    await editor.getByRole('tab',{name:'资源',exact:true}).click();
    await entry('figure').click();
  };
  const image = async (file, revision) => {
    await tab(relativeName(file)).waitFor();
    await editor.waitForFunction(({file,revision}) => {
      const img = document.querySelector('img[alt="Resource"]');
      if (!img?.complete || !img.naturalWidth) return false;
      const url = new URL(img.src);
      return decodeURIComponent(url.pathname).endsWith('/'+file) && (!revision || url.searchParams.get('v') === revision);
    },{file,revision});
  };
  const control = id => page.locator('#'+id);
  const click = id => control(id).click();
  const status = text => control('status').filter({hasText:text}).waitFor({timeout:55000});
  const review = async count => {
    await control('asset-plan').waitFor({timeout:45000});
    assert.equal(await control('asset-blockers').textContent(),'');
    assert.equal(await control('asset-pairs').getByText(/KiB|MiB/).count(),count);
    assert(await control('asset-commit').isEnabled());
    await control('asset-plan-summary').filter({hasText:'更新 3 个文件'}).waitFor();
    assert.match(await control('asset-files').textContent(),/start.txt/);
    assert.match(await control('asset-files').textContent(),/asset-credits/);
  };
  const locate = () => control('asset-manager').evaluate(root => root.scrollIntoView({block:'start'}));
  const size = async (width,height) => {
    await context.resizeProduction(page,width,height);
    await locate();
    result.mediaLayouts.push(await checkLayout(page));
  };
  const workbench = async (onlyHistory = false) => {
    page = await opened(() => menu(editor, '创作工具', '素材管理…'));
    await page.locator('#context-state').filter({hasText:'已读取保存版本'}).waitFor({timeout:30000});
    await page.locator('#asset-manager[open]').waitFor();
    await control('asset-category').selectOption('figure');
    await control('asset-state').filter({hasText:onlyHistory ? '仅显示移动记录' : '4 个文件'}).waitFor({timeout:25000});
  };

  result.mediaLayouts = [];
  await workbench();
  await click('asset-mode-batch');
  await control('batch-search').fill('角色');
  assert.equal(await control('batch-items').getByRole('checkbox').count(),2);
  await control('batch-all').check();
  await control('batch-search').fill('');
  assert.equal(await control('batch-items').getByRole('checkbox',{checked:true}).count(),2);
  await control('batch-all').check();
  await control('batch-target').fill(group);
  await control('batch-naming').selectOption('sequence');
  await control('batch-prefix').fill('立绘 ');
  await control('batch-start').fill('11');
  await control('batch-width').fill('2');
  await size(1250,870);
  await snap(page,'media-batch');
  await size(850,740);
  await snap(page,'media-small');
  await help(page,'assets','批量整理');
  await menu(editor,'窗口','外观','深色');
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
  await size(1280,920);
  await snap(page,'media-dark');
  await click('batch-preview');
  await review(4);
  assert.equal(await fs.readFile(scene,'utf8'),original);
  assert(await missing(path.join(project,prefix,group)));
  if (!await control('asset-diffs').evaluate(node => node.open)) await page.locator('#asset-diffs>summary').click();
  await control('asset-diff-lines').filter({hasText:'立绘%20'}).waitFor();
  await locate();
  await snap(page,'media-diff');
  await click('asset-export');
  await status('检查清单已导出');
  const report = JSON.parse(await fs.readFile(folder('review.json'),'utf8'));
  assert.equal(report.mappings.length,4);
  assert.equal(report.committed,false);
  assert(report.impacts.some(item => item.line && item.sourcePath === 'game/scene/start.txt'));
  assert.equal(report.diffs.length,8);
  assert(!JSON.stringify(report).includes(project));
  const count = (await calls()).length;
  await focus(editor);
  await button(editor,'添加对白').click();
  await until(() => button(editor,'保存脚本').isEnabled(),'unsaved script');
  await focus(page);
  await click('asset-commit');
  await status(/请先保存剧本、配置[^。]*关闭编辑中的对话框后重试/);
  assert.equal((await calls()).length,count);
  assert.equal(await fs.readFile(scene,'utf8'),original);
  assert.equal(await fs.readFile(file,'utf8'),plan);
  assert(await missing(path.join(project,prefix,group)));
  await focus(editor);
  await button(editor,'撤销').click();
  await until(() => button(editor,'保存脚本').isDisabled(),'undo unsaved script');
  await focus(page);
  await accept('确认素材更改');
  await fs.writeFile(file,plan+'\n');
  await click('asset-commit');
  await status('重新预览');
  assert.equal(await fs.readFile(scene,'utf8'),original);
  assert.equal(await fs.readFile(file,'utf8'),plan+'\n');
  assert.equal(await control('batch-target').inputValue(),group);
  assert.equal(await control('batch-prefix').inputValue(),'立绘 ');
  assert.equal(await control('batch-items').getByRole('checkbox',{checked:true}).count(),4);
  await fs.writeFile(file,plan);
  await click('batch-preview');
  await review(4);
  const current = items[2].path;
  await assets();
  await entry(relativeName(current)).click();
  await image(current);
  await focus(page);
  await click('asset-commit');
  await status('已移动 4 个文件');
  const moved = await fs.readFile(scene,'utf8');
  assert.equal(moved.split('分组%20%231%25/立绘%20').length,4);
  assert.equal(moved.replaceAll('\r\n','').includes('\n'),false);
  assert(moved.includes('左侧 ; @makenovel-node actor.left'));
  const paths = new Map(report.mappings.map(item => [item.path,item.destination]));
  for (const [from, to] of paths) {
    assert(await missing(path.join(project,from)));
    assert.equal(hash(await fs.readFile(path.join(project,to))),before[from]);
  }
  const movedPlan = await fs.readFile(file,'utf8');
  const movedLedger = JSON.parse(await fs.readFile(ledger,'utf8'));
  for (const [asset,entry] of Object.entries(JSON.parse(credits).entries)) {
    assert.deepEqual(movedLedger.entries[paths.get(asset) || asset],entry);
  }
  assert.deepEqual(JSON.parse(movedPlan).items, items.map(item => ({...item,path:paths.get(item.path)})));
  step('Filtered and numbered four images, exported the reviewed differences, refused an unsaved script and stale calibration, then applied without losing naming input.');

  await focus(editor);
  await image(paths.get(current));
  await entry(group).hover();
  await button(editor,'移动或重命名目录 '+group).click();
  await page.waitForFunction(path => document.getElementById('folder-source').value === path &&
    document.getElementById('asset-mode-folder').getAttribute('aria-pressed') === 'true' &&
    !document.getElementById('folder-target').disabled, prefix+group);
  assert.equal(await control('folder-target').inputValue(),group);
  await focus(editor);
  await entry(group).click();
  const activeName = relativeName(paths.get(current));
  await entry(activeName).waitFor();
  await editor.waitForFunction(name => [...document.querySelectorAll('input')].some(el=>el.value===name),'figure/'+group);
  await snap(editor,'media-before-folder');
  await focus(page);
  await control('folder-target').fill(group+'/子目录');
  assert(await control('folder-preview').isDisabled());
  await control('folder-target').fill(dest);
  await locate();
  await snap(page,'media-folder');
  await click('folder-preview');
  await review(4);
  await click('asset-commit');
  await status('已移动 4 个文件');
  assert(await missing(path.join(project,prefix,group)));
  const grouped = await fs.readFile(scene,'utf8');
  assert.equal(grouped.split('人物/立绘%20%232%25/').length,4);
  assert(!grouped.includes('分组'));
  await closeWindow(page);
  await focus(editor);
  await image(prefix+dest+'/'+activeName);
  await snap(editor,'media-after-folder');
  assert.deepEqual(invalidRequests,[]);
  await editor.waitForFunction(name => [...document.querySelectorAll('input')].some(el=>el.value===name),'figure/'+dest);
  await entry(activeName).waitFor();
  await tab('start.txt').click();
  await button(editor,'添加对白').waitFor();
  await checkMarks(relativeName(paths.get(items[2].path)));
  const preview = await opened(() => menu(editor,'游玩','在独立窗口游玩当前作品'));
  await play(preview,'moved');
  await closeWindow(preview);
  await focus(editor);
  step('Renamed the image directory, refreshed the open scene, looked up the moved plan and replayed both stops with encoded paths.');

  if (context.packaged) await context.checkProductionExports(play);
  else await stop();
  editor = await open();
  const oversized = path.join(project,prefix,'catalog-limit.bin');
  const handle = await fs.open(oversized,'wx');
  try { await handle.truncate(128*1024*1024+1); }
  finally { await handle.close(); }
  await workbench(true);
  assert(await control('asset-file').isDisabled());
  assert(await control('asset-replace').isDisabled());
  assert(await control('asset-one').isHidden());
  assert(await control('asset-mode-batch').isHidden());
  assert(await control('asset-record').isVisible());
  assert(await control('asset-reload').isVisible());
  assert(await control('asset-undo').isEnabled());
  await snap(page,'media-history-only');
  await accept('确认素材更改');
  await click('asset-undo');
  await review(4);
  await locate();
  await snap(page,'media-undo');
  await click('asset-commit');
  await status('已恢复 4 个文件');
  assert.equal(await fs.readFile(scene,'utf8'),moved);
  assert.equal(await fs.readFile(file,'utf8'),movedPlan);
  await control('asset-state').filter({hasText:'仅显示移动记录'}).waitFor();
  assert.equal((await fs.stat(oversized)).size,128*1024*1024+1);
  await fs.unlink(oversized);
  await click('asset-reload');
  await control('asset-state').filter({hasText:'4 个文件'}).waitFor({timeout:25000});
  await control('asset-mode-batch').waitFor();
  await control('asset-file').waitFor();
  step('Recovered the previous folder with only history available, then reloaded the catalog after removing the oversized fixture.');
  await click('asset-undo');
  await review(4);
  await click('asset-commit');
  await status('已恢复 4 个文件');
  assert.equal(await fs.readFile(scene,'utf8'),original);
  assert.equal(await fs.readFile(file,'utf8'),plan);
  assert.equal(await fs.readFile(ledger,'utf8'),credits);
  assert.deepEqual(await catalog(),before);
  await control('asset-history').waitFor({state:'hidden'});
  await closeWindow(page);
  step('After restart, undid both moves in reverse order. Exact media, script and calibration bytes were restored and the created folders removed.');

  await assets();
  const selected = relativeName(current);
  await entry(selected).click();
  await image(current);
  await entry(selected).hover();
  page = await opened(() => button(editor,'管理素材 '+selected).click());
  await page.waitForFunction(file => document.getElementById('asset-file').value === file,current);
  const alternate = prefix+'角色B.png';
  assert.notEqual(before[current],before[alternate]);
  const saved = folder('original.png');
  await fs.copyFile(path.join(project,current),saved);
  for (const [replacement, expected] of [[path.join(project,alternate),before[alternate]],[saved,before[current]]]) {
    await context.selectReplacement(replacement);
    await accept('确认素材更改');
    await click('asset-replace');
    await control('asset-plan').waitFor();
    assert.equal(await control('asset-blockers').textContent(),'');
    await click('asset-commit');
    await status('已替换');
    await image(current,expected);
    assert.equal(hash(await fs.readFile(path.join(project,current))),expected);
  }
  await closeWindow(page);
  assert.deepEqual(await catalog(),before);
  assert.deepEqual(invalidRequests,[]);
  assert.equal(await fs.readFile(scene,'utf8'),original);
  await focus(editor);
  await tab('start.txt').click();
  step('Opened the actual resource row controls. The active tab and nested browser followed both moves, and two replacements refreshed the image without reloading the editor.');

  function relativeName(path) { return path.split('/').at(-1); }
}

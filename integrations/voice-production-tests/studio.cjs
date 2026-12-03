'use strict';
// Run against this checkout's desktop code with the compiled resources from a local Studio package.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { ensurePortFree } = require('../../desktop/backend-service.cjs');
const root = path.resolve(__dirname, '../..');
async function run() {
  const [runtime, studio, playwright, portText = '3218'] = process.argv.slice(2);
  if (!runtime || !studio || !playwright) throw Error('Pass electron.exe, a Studio package directory, playwright-core directory, and optionally a port.');
  const { _electron } = require(path.resolve(playwright));
  const port = Number(portText), origin = 'http://127.0.0.1:' + port;
  await Promise.all([ensurePortFree(port), ensurePortFree(port-1)]);
  const scratch = path.join(root,'.scratch','voice-studio');
  await fs.mkdir(scratch,{recursive:true});
  const runDir = await fs.mkdtemp(path.join(scratch,'run-'));
  const author = path.join(runDir,'author'), gameName = 'harbor-cast';
  const game = path.join(author,'games',gameName,'game'), resources = path.resolve(studio,'resources');
  const repo = path.join(runDir,'compiled-dependencies'), output = path.join(runDir,'out');
  for (const [link, dest] of [['vendor/WebGAL_Terre/packages/terre2','services/terre'],['vendor/WebGAL_Terre/packages/origine2/dist','services/editor'],['integrations/author-tools','author-tools'],['integrations/game-manifest','game-manifest']]) {
    const local = path.join(repo,link);
    await fs.mkdir(path.dirname(local),{recursive:true});
    await fs.symlink(path.join(resources,dest),local,'junction');
  }
  await fs.mkdir(path.join(game,'scene'),{recursive:true});
  await fs.mkdir(output);
  const scenePath = path.join(game,'scene/start.txt');
  const source = '林:请开门 -vocal=harbor.wav; @makenovel-node gate\n林:我等你; @makenovel-node wait\n林:天亮了; @makenovel-node dawn\n';
  await fs.writeFile(scenePath,source);
  await fs.writeFile(path.join(game,'config.txt'),'Game_name:港口;\nGame_key:harbor-cast;\n');
  const env = {...process.env, MAKENOVEL_REPO_ROOT:repo, MAKENOVEL_AUTHOR_DATA:author,
    MAKENOVEL_NODE_PATH:path.join(resources,'node/node.exe'), MAKENOVEL_DESKTOP_PORT:portText,
    MAKENOVEL_DESKTOP_DATA:path.join(runDir,'profile')};
  for (const key of ['ELECTRON_RUN_AS_NODE','NODE_OPTIONS']) delete env[key];
  console.log('Studio fixture:',runDir);
  let app, page;
  const record = {runDir,origin,steps:[]};
  const step = name => { record.steps.push(name); console.log(name); };
  try {
    app = await _electron.launch({executablePath:path.resolve(runtime),args:[path.join(root,'desktop')],env,timeout:60000});
    const library = await app.firstWindow();
    await library.waitForURL(url=>url.origin===origin,{timeout:65000});
    const open = app.waitForEvent('window');
    await library.evaluate(name=>window.makenovelDesktop.openProject(name),gameName);
    const editor = await open; await editor.waitForURL(url=>url.hash.includes(gameName));
    const opening = app.waitForEvent('window');
    const owner = await app.browserWindow(editor); await owner.evaluate(win=>win.focus());
    await app.evaluate(({Menu,BrowserWindow})=>{
      const menu = Menu.getApplicationMenu().items.find(i=>i.label==='创作工具').submenu;
      const item = menu.items.find(i=>i.label==='配音交接…'); item.click(item,BrowserWindow.getFocusedWindow(),{});
    });
    page = await opening;
    page.setDefaultTimeout(15000);
    await page.waitForFunction(()=>document.querySelectorAll('tbody tr').length===3);
    step('Read three saved lines through the Studio menu and packaged Terre');
    await page.locator('#query').fill('天亮');
    assert.equal(await page.locator('tbody tr').count(),1);
    await page.locator('#query').fill('');
    async function choose(dir) {
      await app.evaluate(({dialog}, fixtureDir)=>{
        const original = dialog.showOpenDialog;
        dialog.showOpenDialog = async () => {dialog.showOpenDialog=original; return {canceled:false,filePaths:[fixtureDir]};};
      },dir);
    }
    await choose(output); await page.locator('#job').click();
    await page.waitForFunction(()=>document.querySelector('#notice').textContent.includes('已导出'));
    const job = path.join(output,(await fs.readdir(output)).find(n=>n.startsWith('配音任务')));
    const sheet = JSON.parse(await fs.readFile(path.join(job,'voice-job.json'),'utf8'));
    assert.equal(sheet.rows.length,3); assert.ok(sheet.rows.every(r=>r.stable));
    assert.ok((await fs.readFile(path.join(job,'script.csv'),'utf8')).includes('请开门'));
    const wav = Buffer.alloc(44+16000);
    wav.write('RIFF'); wav.writeUInt32LE(wav.length-8,4); wav.write('WAVEfmt ',8); wav.writeUInt32LE(16,16);
    wav.writeUInt16LE(1,20); wav.writeUInt16LE(1,22); wav.writeUInt32LE(8000,24); wav.writeUInt32LE(16000,28);
    wav.writeUInt16LE(2,32); wav.writeUInt16LE(16,34); wav.write('data',36); wav.writeUInt32LE(wav.length-44,40);
    for(const row of sheet.rows.slice(0,2)) await fs.writeFile(path.join(job,'recordings',row.id+'.wav'),wav);
    await fs.writeFile(path.join(job,'recordings','extra.wav'),wav);
    await fs.writeFile(scenePath,source.replace('我等你','我陪你'));
    await page.locator('#review-tab').click(); await choose(job); await page.locator('#review').click();
    await page.waitForFunction(()=>document.querySelector('#count').textContent.includes('可交付 1 条'));
    const rows = await page.locator('tbody').innerText();
    for (const needle of ['台词已修改','未识别录音','待录音','可交付','我等你','我陪你','当前配音：未指定配音',sheet.rows[2].id]) assert.ok(rows.includes(needle),needle);
    step('Matched returned recordings and distinguished revised, missing, and unknown lines');
    await page.getByRole('button',{name:'试听',exact:true}).click();
    await page.waitForFunction(()=>document.querySelector('#player').currentTime>0);
    await page.locator('#stop').click();
    await page.screenshot({path:path.join(runDir,'review.png')});
    wav.writeInt16LE(200, 44);
    await fs.writeFile(path.join(job, 'recordings', sheet.rows[0].id + '.wav'), wav);
    await choose(output); await page.locator('#deliver').click();
    await page.locator('#error').filter({hasText:'刷新预览'}).waitFor();
    assert.equal((await fs.readdir(output)).filter(name => name.startsWith('配音交付')).length, 0);
    await page.locator('#refresh-review').click();
    await page.waitForFunction(() => document.querySelector('#error').hidden && !document.querySelector('#deliver').disabled);
    step('Blocked a changed recording at export and refreshed the same job in place');
    await choose(output); await page.locator('#deliver').click();
    await page.waitForFunction(()=>document.querySelector('#notice').textContent.includes('已导出 1 条'));
    const dest = path.join(output,(await fs.readdir(output)).find(n=>n.startsWith('配音交付')));
    assert.deepEqual(await fs.readFile(path.join(dest,'game/vocal/harbor.wav')),wav);
    const receipt = JSON.parse(await fs.readFile(path.join(dest,'voice-delivery.json'),'utf8'));
    assert.equal(receipt.entries.length,1); assert.equal(receipt.entries[0].nodeId,'gate');
    assert.equal(await fs.readFile(scenePath,'utf8'),source.replace('我等你','我陪你'));
    step('Auditioned approved WAV and exported only the matching line with its original target');
    record.passed = true;
  } catch(error) {
    record.error = error.stack;
    if(page) record.visible = await page.locator('body').innerText({timeout:2500}).catch(()=>'');
    throw error;
  } finally {
    if(app) await app.close();
    await fs.writeFile(path.join(runDir,'result.json'), JSON.stringify(record,null,2));
  }
}
run().catch(error=>{console.error(error);process.exitCode=1;});

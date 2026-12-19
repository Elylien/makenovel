'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { fixture, sha, scene, cover } = require('./tests/release-fixture.cjs');
const { playDelivery, deliveryInstructions } = require('./release-window.cjs');

test('reader check page is opt-in, checks the published bytes and lists only public file names', async t => {
  const { writeReleaseCheck } = require('./release-check.cjs');
  const f = await fixture(t);
  const result = await f.submit(await f.check(), { includeCredits: true });
  const original = await fs.readFile(result.location), page = result.location + '-核对.html';
  const validate = async parent => { assert.equal(parent, f.target); return parent; };
  await assert.rejects(fs.stat(page), { code: 'ENOENT' });
  assert.equal(await writeReleaseCheck(result, validate), page);
  const html = await fs.readFile(page, 'utf8');
  assert(!html.includes(f.target) && !html.includes(JSON.stringify(f.target).slice(1, -1)));
  assert.doesNotMatch(html, /private record|internal agreement|fixture-key|public line/);
  const catalog = JSON.parse(html.match(/<script id="catalog" type="application\/json">(.+?)<\/script>/)[1]);
  assert.deepEqual(catalog.files.map(file => file.name), [path.basename(result.location), path.basename(result.creditsFile)]);
  for (const entry of catalog.files) {
    const data = await fs.readFile(path.join(f.target, entry.name));
    assert.equal(entry.sha256, sha(data));
    assert.equal(entry.size, data.length);
    assert.deepEqual(entry.blocks, [sha(data)]);
  }
  assert.equal(await writeReleaseCheck(result, validate), page);
  const instructions = deliveryInstructions({ ...result, checkFile: page });
  assert(instructions.includes(path.basename(page)) && !instructions.includes(f.target));
  await fs.writeFile(page, 'previous');
  await assert.rejects(writeReleaseCheck(result, validate), /未覆盖/);
  assert.equal(await fs.readFile(page, 'utf8'), 'previous');
  assert.deepEqual(await fs.readFile(result.location), original);
});

test('reader check page refuses replaced files, altered credits and stale destinations without partial output', async t => {
  const { writeReleaseCheck } = require('./release-check.cjs');
  const f = await fixture(t);
  const result = await f.submit(await f.check(), { includeCredits: true });
  const names = await fs.readdir(f.target);
  const original = await fs.readFile(result.location);
  const check = parent => parent;
  await assert.rejects(writeReleaseCheck(null, check), /作品包|ZIP/);
  await assert.rejects(writeReleaseCheck({ ...result, kind: 'directory' }, check), /作品包|ZIP/);
  await assert.rejects(writeReleaseCheck({ ...result, creditsFile: result.location }, check), /署名/);
  await assert.rejects(writeReleaseCheck(result, () => path.dirname(f.target)), /位置/);
  await fs.writeFile(result.location, Buffer.alloc(original.length));
  await assert.rejects(writeReleaseCheck(result, check), /更改/);
  await fs.writeFile(result.location, original);
  await fs.writeFile(result.creditsFile, 'changed');
  await assert.rejects(writeReleaseCheck(result, check), /更改/);
  assert.deepEqual(await fs.readdir(f.target), names);
});

test('reader check page never publishes or deletes a different file placed at its temporary path', async t => {
  const { writeReleaseCheck } = require('./release-check.cjs');
  const f = await fixture(t);
  const result = await f.submit(await f.check());
  let replacement;
  const replaceDuringReview = async parent => {
    const staged = (await fs.readdir(parent)).find(name => /^\.makenovel-check-.*\.tmp$/.test(name));
    if (staged && !replacement) {
      replacement = path.join(parent, staged);
      await fs.rename(replacement, replacement + '.old');
      await fs.writeFile(replacement, 'other writer', { flag: 'wx' });
    }
    return parent;
  };
  await assert.rejects(writeReleaseCheck(result, replaceDuringReview), /核对页.*改变/);
  assert.equal(await fs.readFile(replacement, 'utf8'), 'other writer');
  await assert.rejects(fs.stat(result.location + '-核对.html'), { code: 'ENOENT' });
});

test('reader check page rechecks a same-size edit of the temporary HTML before linking it', async t => {
  const { writeReleaseCheck } = require('./release-check.cjs');
  const f = await fixture(t);
  const result = await f.submit(await f.check());
  await assert.rejects(writeReleaseCheck(result, async parent => {
    const staged = (await fs.readdir(parent)).find(name => /^\.makenovel-check-.*\.tmp$/.test(name));
    if (staged) {
      const file = path.join(parent, staged);
      const bytes = await fs.readFile(file);
      bytes[0] ^= 1;
      await fs.writeFile(file, bytes);
    }
    return parent;
  }), /核对页.*改变/);
  await assert.rejects(fs.stat(result.location + '-核对.html'), { code: 'ENOENT' });
});

test('a failed hard-link probe prevents resealing and leaves no large partial or unrelated cleanup', async t => {
  const f = await fixture(t);
  await f.submit(await f.check());
  const before = await fs.readdir(f.target);
  const manifest = f.file('game/makenovel-manifest.json');
  const saved = await fs.readFile(manifest);
  await f.put(scene, 'say:有改动;\nend;\n');
  const report = await f.check();
  let code, size;
  t.mock.method(fs, 'link', async source => {
    size = (await fs.stat(source)).size;
    throw Object.assign(new Error('simulated filesystem failure'), { code });
  });
  for (code of ['EPERM', 'EACCES', 'ENOTSUP', 'EEXIST']) {
    await assert.rejects(f.submit(report), /硬链接|目标.*已存在/);
    assert.ok(size <= 32, 'probe before generating a package');
    assert.deepEqual(await fs.readdir(f.target), before);
    assert.deepEqual(await fs.readFile(manifest), saved);
  }
});

test('web handoff describes hosting and browser data, without a desktop launch step', () => {
  const text = deliveryInstructions({ kind: 'web', location: path.join(os.tmpdir(), '网站'), manifestHash: 'a'.repeat(64) });
  assert.match(text, /HTTPS.*index.html/);
  assert.match(text, /浏览器.*备份/);
  assert.doesNotMatch(text, /WebGAL\.exe|MakeNovel Player/);
});

test('handoff names only public files and explains how to play each format and retain old progress', () => {
  for (const kind of ['pack', 'zip', 'directory']) {
    const parent = path.join(os.tmpdir(), '私有目录');
    const location = path.join(parent, '短篇' + ({ pack: '.mnpkg', zip: '.zip', directory: '' })[kind]);
    const input = { kind, location, manifestHash: 'b'.repeat(64), ledger: '私有备注', creditsWarning: '不存在' };
    const text = deliveryInstructions(input);
    assert.match(text, /短篇.*版本 b{12}\n/);
    assert.match(text, /打开原版本/);
    assert.doesNotMatch(text, /私有|不存在|署名|b{13}/);
    if (kind === 'pack') {
      assert.match(text, /MakeNovel Player.*无需解压.*离线/);
      assert.doesNotMatch(text, /WebGAL|互动分支/);
      assert.match(deliveryInstructions(input, 1), /固定选项/);
    } else {
      assert.match(text, /WebGAL\.exe.*Windows x64/);
      assert.equal(text.includes('完整解压'), kind === 'zip');
      const bundled = deliveryInstructions({ ...input, bundledCredits: '素材署名.txt' });
      assert.match(bundled, /WebGAL\.exe 同目录下的 素材署名\.txt/);
      assert.doesNotMatch(bundled, /私有/);
    }
    const withCredits = deliveryInstructions({ ...input, creditsFile: location + '-署名.txt' });
    assert.match(withCredits, /素材署名见 短篇.*-署名\.txt。$/);
    assert.doesNotMatch(withCredits, /私有/);
  }
});

test('review is read-only and a checked delivery contains public credits only on explicit request', async t => {
  const f = await fixture(t);
  const first = await f.check();
  assert.deepEqual(first.counts, { error: 0, warning: 0, info: 0 });
  assert.equal(first.sealAction, 'init');
  assert.equal(first.files.length, 3);
  assert.doesNotMatch(JSON.stringify(first), /private record|internal agreement|fixture-key/);
  assert.match(first.creditText, /public line/);
  assert.equal((await f.check()).token, first.token);
  await assert.rejects(fs.stat(f.file(f.context.manifest.MANIFEST_PATH)), { code: 'ENOENT' });
  const prepared = await f.submit(first, { includeCredits: true });
  assert.equal((await f.context.reader.verifyPack(prepared.location)).manifestHash, prepared.manifestHash);
  assert.equal(await fs.readFile(prepared.creditsFile, 'utf8'), first.creditText);
  assert.equal((await fs.readFile(prepared.location)).includes('private record'), false);
  const latest = await f.check();
  assert.equal(latest.previousHash, prepared.manifestHash);
  assert.equal(latest.sealAction, null);
  assert(latest.files.every(file => file.change === 'same'));
  const second = await f.submit(latest);
  assert.equal(second.creditsFile, undefined);
  assert.notEqual(second.location, prepared.location);
  assert.equal(second.sha256, prepared.sha256);
  let open;
  await playDelivery(second, { openPath: async name => { open = name; } });
  assert.equal(open, second.location);
  let selected;
  await playDelivery(second, { openPath: assert.fail }, assert.fail, file => { selected = file; return true; });
  assert.equal(selected, second.location);
  await assert.rejects(playDelivery(second, { openPath: assert.fail }, assert.fail, () => { throw new Error('broken suite'); }), /broken suite/);
  await fs.writeFile(second.location, Buffer.alloc(second.bytes, 0));
  await assert.rejects(playDelivery(second, { openPath: assert.fail }, assert.fail, assert.fail), /已更改/);
});

test('credits group exact template bytes and new media without waiving a single registration', async t => {
  const f = await fixture(t);
  const ledger = f.file('makenovel-asset-credits.json');
  const before = await fs.readFile(ledger);
  f.context.backend = path.join(f.temp, 'engine');
  const folder = path.join(f.context.backend, 'assets/templates/WebGAL_Template/game/animation');
  await fs.mkdir(folder, { recursive: true });
  const animations = ['animationTable.json', 'enter.json', 'exit.json'];
  for (const name of animations) {
    await fs.writeFile(path.join(folder, name), '[1]');
    await f.put('game/animation/' + name, name === 'exit.json' ? '[2]' : '[1]');
  }
  const pictures = ['game/background/a.png', 'game/background/b.png'];
  for (const file of pictures) await f.put(file, 'image');
  const catalog = f.context.tools.listAssetCatalog;
  f.context.tools.listAssetCatalog = async () => {
    const result = await catalog();
    for (const file of [...animations.map(name => 'game/animation/' + name), ...pictures]) {
      result.assets.push({ path: file, category: file.split('/')[1], revision: sha(await fs.readFile(f.file(file))) });
    }
    return result;
  };
  const report = await f.check();
  const rows = report.issues.filter(item => item.tool === 'credits');
  const matches = rows.find(item => item.message.includes('与内置模板一致'));
  assert.equal(rows.length, 3);
  assert.deepEqual(matches.creditTarget.paths, ['game/animation/animationTable.json', 'game/animation/enter.json']);
  assert.deepEqual(rows.find(item => item.where.endsWith('exit.json')).creditTarget.paths, ['game/animation/exit.json']);
  assert.deepEqual(rows.find(item => item.message.startsWith('背景')).creditTarget.paths, pictures);
  assert.equal(report.credits.issues, 5);
  assert.equal(report.creditText, '');
  assert.doesNotMatch(JSON.stringify(rows), /private record|internal agreement/);
  await assert.rejects(f.submit(report, { includeCredits: true }), /先完成素材审核/);
  assert.deepEqual(await fs.readFile(ledger), before);

  await f.put('game/animation/enter.json', '[9]');
  await assert.rejects(f.submit(report), { code: 'REVIEW_CHANGED' });
  const updated = (await f.check()).issues.find(item => item.message.includes('与内置模板一致'));
  assert.deepEqual(updated.creditTarget.paths, ['game/animation/animationTable.json']);
  assert.notEqual(updated.creditTarget.revision, matches.creditTarget.revision);
  f.context.backend = path.join(f.temp, 'absent');
  assert(!(await f.check()).issues.some(item => item.message.includes('内置模板')));
  assert.deepEqual(await fs.readFile(ledger), before);
});

test('late edits to saved files and even private credit records cancel before first sealing', async t => {
  const f = await fixture(t);
  const initial = await f.check();
  await f.setCredits({ source: 'changed private record' });
  await assert.rejects(f.submit(initial), { code: 'REVIEW_CHANGED' });
  const next = await f.check();
  await f.put('game/more.txt', 'additional material');
  await assert.rejects(f.submit(next), { code: 'REVIEW_CHANGED' });
  await assert.rejects(fs.stat(f.file(f.context.manifest.MANIFEST_PATH)), { code: 'ENOENT' });
  assert.deepEqual(await fs.readdir(f.target), []);
});

test('changed inventory differentiates removed content and refuses internal records and recovery material', async t => {
  const f = await fixture(t);
  await f.put('game/outdated.txt', 'old');
  const previous = await f.submit(await f.check());
  await fs.unlink(f.file('game/outdated.txt'));
  await f.put('game/current.txt', 'new');
  await f.put(scene, 'say:改稿;\nend;\n');
  const current = await f.check();
  assert.equal(current.sealAction, 'update');
  assert.equal(current.previousHash, previous.manifestHash);
  assert.deepEqual(current.files.filter(item => item.change !== 'same').map(item => item.change).sort(), ['changed', 'new', 'removed']);
  await f.put('game/draft/makenovel-asset-credits.json', '{}');
  const blocked = await f.check();
  assert.equal(blocked.counts.error, 1);
  await assert.rejects(f.submit(blocked), /先处理/);
  assert.equal((await f.context.reader.verifyPack(previous.location)).manifestHash, previous.manifestHash);
  assert.equal(JSON.parse(await fs.readFile(f.file(f.context.manifest.MANIFEST_PATH))).manifestHash, previous.manifestHash);
});

test('script, title, asset and credit checks retain location and identify warnings independently from blockers', async t => {
  const f = await fixture(t);
  await f.put('game/config.txt', 'Game_name:名称;\nGame_key:key;\nTitle_img:missing.png;\n');
  f.references.push({ status: 'missing', expression: 'lost.mp3', scenePath: scene, sceneRevision: sha(await fs.readFile(f.file(scene))), line: 3 });
  f.diagnostics.push({ path: scene, line: 2, message: '跳转目标缺失', severity: 'error' });
  f.moves.push({ path: cover, state: 'pending' });
  await f.setCredits({ status: 'placeholder' });
  const result = await f.check();
  assert.deepEqual(result.counts, { error: 4, warning: 1, info: 1 });
  assert.equal(result.creditText, '');
  assert.equal(result.issues.find(row => row.line === 2).revision, sha(await fs.readFile(f.file(scene))));
  assert(result.issues.find(row => row.line === 3 && row.tool === 'workbench'));
  await assert.rejects(f.submit(result), /先处理/);
});

test('an unreachable offline opening, custom engine and non-content attachment cannot be shipped as a player pack', async t => {
  const f = await fixture(t);
  await f.put('index.html', 'custom');
  const blocked = await f.check();
  assert.match(blocked.issues[0].message, /自带引擎.*Windows 目录.*ZIP/);
  assert.equal(blocked.issues[0].tool, 'zip');
  assert.equal(blocked.customEngine, true);
  await fs.unlink(f.file('index.html'));
  await f.put('game/private.js', 'unshared extension');
  assert.match((await f.check()).issues[0].message, /不支持/);
  await fs.unlink(f.file('game/private.js'));
  const ai = JSON.stringify({ scope: '范围', context: '说明', clarify: '请重选', routes: [{ id: 'a', intent: '一', target: 'broken' }] });
  await f.put(scene, 'choose:甲:broken -aiBranch=' + ai + ';\nend;\n');
  const opening = (await f.check()).issues[0];
  assert.match(opening.message, /无法继续/);
  assert.equal(opening.where, scene);
  assert.equal(opening.line, 1);
  assert.equal(opening.revision, sha(await fs.readFile(f.file(scene))));
  await f.put(scene, 'say:台词;\r\nchoose:甲:broken -aiBranch=' + ai + ';\r\nlabel:broken;\r\nend;\r\n');
  const next = (await f.check()).issues.find(item => item.tool === 'workbench');
  assert.equal(next.level, 'warning');
  assert.match(next.message, /固定可选 1/);
  assert.doesNotMatch(next.message, /范围|请重选|台词/);
  assert.equal(next.where, scene);
  assert.equal(next.line, 2);
  assert.equal(next.revision, sha(await fs.readFile(f.file(scene))));
});

test('all release formats refuse program directories before a write probe or initial seal', async t => {
  const f = await fixture(t);
  const report = await f.check();
  await fs.writeFile(path.join(f.target, 'makenovel-player.json'), '{}');
  const destination = path.join(f.target, 'resources');
  await fs.mkdir(destination);
  for (const kind of ['zip', 'web', 'directory', 'pack']) {
    f.context.kind = kind;
    await assert.rejects(f.submit(report, { destination }), /程序目录外/);
    assert.deepEqual(await fs.readdir(destination), []);
    await assert.rejects(fs.stat(f.file('game/makenovel-manifest.json')), { code: 'ENOENT' });
  }
});

test('foreign destinations, stale replay requests and mismatched workspaces never publish', async t => {
  const f = await fixture(t);
  const review = await f.check();
  assert.equal(review.creditEntry, null);
  await assert.rejects(f.submit(review, { includeCredits: 'false' }), /交付选项无效/);
  await assert.rejects(f.submit(review, { destination: f.context.root }), /作品库外/);
  await f.submit(review);
  await assert.rejects(f.submit(review), { code: 'REVIEW_CHANGED' });
  const list = f.context.tools.listAssetCatalog;
  f.context.tools.listAssetCatalog = async () => ({ ...await list(), workspaceId: 'a'.repeat(64) });
  await assert.rejects(f.check(), /资料库不匹配/);
  assert.equal((await fs.readdir(f.target)).length, 1);
});

test('a ZIP without a playable copy cannot be started or extracted by the renderer', async t => {
  const f = await fixture(t);
  await assert.rejects(playDelivery({ kind: 'zip', directory: null }, { openPath: assert.fail }), /解压 ZIP/);
  const plan = await f.check();
  for (const keepDirectory of [true, 'false', 1]) {
    await assert.rejects(f.submit(plan, { keepDirectory }), /交付选项无效/);
  }
  assert.deepEqual(await fs.readdir(f.target), []);
});

test('trial run checks every file in the verified copy before opening the executable', async t => {
  const f = await fixture(t);
  const entry = path.join(f.target, 'WebGAL.exe');
  await fs.writeFile(entry, 'fixture-only');
  const result = { kind: 'directory', directory: f.target, location: f.target, fileHashes: { 'WebGAL.exe': sha('fixture-only') } };
  let selected;
  await playDelivery(result, { openPath: async name => { selected = name; } });
  assert.equal(selected, entry);
  await fs.writeFile(path.join(f.target, 'changed.txt'), 'unexpected');
  await assert.rejects(playDelivery(result, { openPath: assert.fail }), /交付目录/);
});

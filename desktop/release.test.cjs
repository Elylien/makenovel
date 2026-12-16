'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { createHash } = require('node:crypto');
const { playDelivery, deliveryInstructions } = require('./release-window.cjs');

const sha = value => createHash('sha256').update(value).digest('hex');
const scene = 'game/scene/start.txt', cover = 'game/background/drawing.png', ledger = 'makenovel-asset-credits.json';
const gameName = '示例工程';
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
    }
    const withCredits = deliveryInstructions({ ...input, creditsFile: location + '-署名.txt' });
    assert.match(withCredits, /素材署名见 短篇.*-署名\.txt。$/);
    assert.doesNotMatch(withCredits, /私有/);
  }
});

async function fixture(t) {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'publish-review-'));
  t.after(async () => {
    if (path.dirname(temp) !== path.resolve(os.tmpdir()) || !path.basename(temp).startsWith('publish-review-')) throw new Error('Wrong fixture');
    await fs.rm(temp, { recursive: true, force: true });
  });
  const gamesRoot = path.join(temp, 'games'), root = path.join(gamesRoot, gameName);
  const target = path.join(temp, 'delivery'), backupRoot = path.join(temp, 'backup');
  await fs.mkdir(target);
  const file = name => path.join(root, name);
  const put = async (name, text) => {
    await fs.mkdir(path.dirname(file(name)), { recursive: true });
    await fs.writeFile(file(name), text);
  };
  await put('game/config.txt', 'Game_name:示例工程;\nGame_key:fixture-key;\nTitle_img:drawing.png;\nTitle_bgm:none;\n');
  await put(scene, 'say:测试;\nend;\n');
  await put(cover, 'picture');
  const entry = { status: 'ready', revision: sha('picture'), author: 'author', credit: 'public line', license: 'internal agreement', source: 'private record' };
  const setCredits = values => put(ledger, JSON.stringify({ schemaVersion: 1, entries: { [cover]: { ...entry, ...values } } }));
  await setCredits({});
  const actual = await fs.realpath(gamesRoot);
  const workspaceId = sha(process.platform === 'win32' ? actual.toLowerCase() : actual);
  const revision = async name => sha(await fs.readFile(file(name)));
  const [manifest, offline, writer, reader, review, service] = await Promise.all([
    import('../integrations/game-manifest/manifest.mjs'), import('../integrations/game-manifest/offline-branches.mjs'),
    import('../integrations/game-manifest/pack-writer.mjs'), import('../integrations/game-manifest/pack-reader.mjs'),
    import('./release-review.mjs'), import('./release-service.mjs'),
  ]);
  const references = [], diagnostics = [], moves = [];
  const tools = {
    async listAssetCatalog() {
      return { gameName, workspaceId, revision: sha('catalog'), moves,
        assets: [{ category: 'background', path: cover, revision: await revision(cover) }] };
    },
    async inspectStory() {
      return { gameName, workspaceId, scenes: [{ path: scene, revision: await revision(scene) }], diagnostics,
        summary: { sceneCount: 1, routeCount: 0, dialogueCount: 1 } };
    },
    async listAssetReferences() { return { gameName, workspaceId, references }; },
  };
  const context = { kind: 'pack', manifest, offline, reader, writer, gameName, root, gamesRoot, backupRoot, tools };
  return { context, temp, target, put, file, setCredits, references, diagnostics, moves,
    check: async () => (await review.reviewRelease(context)).report,
    submit: (report, settings = {}) => service.publishRelease(context,
      { token: report.token, destination: target, includeCredits: false, ...settings }) };
}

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
  await fs.writeFile(second.location, Buffer.alloc(second.bytes, 0));
  await assert.rejects(playDelivery(second, { openPath: assert.fail }), /已更改/);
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
  assert.match((await f.check()).issues[0].message, /自带引擎/);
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

test('foreign destinations, stale replay requests and mismatched workspaces never publish', async t => {
  const f = await fixture(t);
  const review = await f.check();
  await assert.rejects(f.submit(review, { destination: f.context.root }), /作品库外/);
  await f.submit(review);
  await assert.rejects(f.submit(review), { code: 'REVIEW_CHANGED' });
  const list = f.context.tools.listAssetCatalog;
  f.context.tools.listAssetCatalog = async () => ({ ...await list(), workspaceId: 'a'.repeat(64) });
  await assert.rejects(f.check(), /资料库不匹配/);
  assert.equal((await fs.readdir(f.target)).length, 1);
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

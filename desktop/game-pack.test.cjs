'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { pathToFileURL } = require('node:url');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { prepareGamePack, confirmOfflineReview } = require('./game-pack.cjs');

test('the release window can ask for offline confirmation on an already sealed game', async () => {
  const review = { total: 1, uncertain: 0, locations: ['start.txt 第 6 行 · 固定可选 2'], omitted: 0, sealAction: null };
  for (const reply of [0, 1]) {
    const allowed = await confirmOfflineReview('分支', review, async prompt => {
      assert.equal(prompt.title, '核对作品包的离线选项');
      assert.equal(prompt.defaultId, 0);
      assert.equal(prompt.cancelId, 0);
      assert.deepEqual(prompt.buttons, ['取消', '制作离线包']);
      assert.match(prompt.detail, /start\.txt 第 6 行/);
      return reply;
    });
    assert.equal(allowed, reply === 1);
  }
});

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mn-studio-pack-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const gameName = '归途100%';
  const parent = path.join(root, '交付');
  const gamesRoot = path.join(root, 'games');
  const project = path.join(gamesRoot, gameName);
  const seal = path.join(project, 'game/makenovel-manifest.json');
  const scene = path.join(project, 'game/scene/start.txt');
  await fs.mkdir(parent);
  await fs.mkdir(path.dirname(scene), { recursive: true });
  await fs.writeFile(path.join(project, 'game/config.txt'), 'Game_key:test-studio;\nGame_name:归途;\n');
  await fs.writeFile(scene, '林:我回来了。;');
  const choose = (confirmSeal, destination = parent, confirmOffline, checkSaved) => prepareGamePack({ gamesRoot, gameName, parent: destination, node: process.execPath, confirmSeal, confirmOffline, checkSaved,
    progress() {}, manifestCli: path.resolve(__dirname, '../integrations/game-manifest/cli.mjs'), backupRoot: path.join(root, 'backup') });
  const offline = confirm => choose(() => assert.fail('a second seal confirmation is unnecessary'), parent, confirm);
  return { choose, offline, parent, project, seal, scene };
}

test('the quick action rejects private drafts before prompting or sealing', async t => {
  const f = await fixture(t);
  await fs.writeFile(path.join(f.project, 'game', '内部-素材审核.json'), '{}');
  await assert.rejects(f.choose(() => assert.fail('no confirmation for blocked material')), /私有材料/);
  await assert.rejects(fs.stat(f.seal), { code: 'ENOENT' });
  assert.deepEqual(await fs.readdir(f.parent), []);
});

test('the quick action rechecks editor drafts after the native confirmation', async t => {
  const f = await fixture(t);
  let dirty = false;
  await assert.rejects(f.choose(() => { dirty = true; return true; }, f.parent, null,
    async () => { if (dirty) throw new Error('unsaved draft'); }), /unsaved draft/);
  await assert.rejects(fs.stat(f.seal), { code: 'ENOENT' });
  assert.deepEqual(await fs.readdir(f.parent), []);
});

test('author explicitly seals once, can cancel a changed revision, and makes independent packages without any EXE', async t => {
  const f = await fixture(t);
  assert.equal(await f.choose(() => false), null);
  await assert.rejects(fs.stat(f.seal), { code: 'ENOENT' });
  assert.deepEqual(await fs.readdir(f.parent), []);
  const a = await f.choose(() => true);
  assert.equal(a.title, '归途');
  const b = await f.choose(() => assert.fail('existing seal unexpectedly prompted'));
  assert.equal(b.sha256, a.sha256);
  assert.notEqual(b.filename, a.filename);
  await fs.appendFile(f.scene, '\n林:下一句。;');
  assert.equal(await f.choose(() => false), null);
  assert.equal(JSON.parse(await fs.readFile(f.seal)).manifestHash, a.manifestHash);
  const c = await f.choose(() => true);
  assert.notEqual(a.manifestHash, c.manifestHash);
  assert.equal(c.projectId, a.projectId);
  assert.deepEqual((await fs.readdir(f.parent)).sort(), [a, b, c].map(item => path.basename(item.filename)).sort());
});

test('an unsupported engine does not prompt for a seal or write output', async t => {
  const f = await fixture(t);
  await fs.writeFile(path.join(f.project, 'index.html'), '<h1>custom engine</h1>');
  await assert.rejects(f.choose(() => assert.fail('should not seal')), /自带引擎/);
  await assert.rejects(fs.stat(f.seal), { code: 'ENOENT' });
  assert.deepEqual(await fs.readdir(f.parent), []);
});

test('another library is protected before the author is asked to seal', async t => {
  const f = await fixture(t);
  const other = path.join(f.parent, '其他资料库', '作品', 'game');
  const sceneFolder = path.join(other, 'scene');
  await fs.mkdir(sceneFolder, { recursive: true });
  await fs.writeFile(path.join(other, 'config.txt'), 'Game_key:other;\n');
  await assert.rejects(f.choose(() => assert.fail('should not seal'), sceneFolder), /作品库/);
  await assert.rejects(fs.stat(f.seal), { code: 'ENOENT' });
  assert.deepEqual(await fs.readdir(sceneFolder), []);
});

test('real free-expression scene is reviewed before a first seal and every rebuild without copying prompts to the dialog', async t => {
  const f = await fixture(t);
  const { runtimeAiDemoFiles } = await import('../integrations/runtime-ai-demo/generate.mjs');
  const source = runtimeAiDemoFiles('test-studio').get('game/scene/start.txt');
  await fs.writeFile(f.scene, source);
  await assert.rejects(f.offline(), /核对离线选项/);
  assert.equal(await f.offline(options => {
    assert.equal(options.cancelId, 0);
    assert.equal(options.defaultId, 0);
    assert.equal(options.buttons[1], '封存并制作离线包');
    assert.match(options.message, /1 处自由表达.*固定选项/);
    assert.match(options.detail, /不连接模型.*独立 EXE/);
    assert.match(options.detail, /start\.txt 第 7 行 · 固定可选 3，条件或路径待试玩 1/);
    assert.doesNotMatch(JSON.stringify(options), /阿棠|archiveKey|branch_accept|澄清|scope/);
    return 0;
  }), null);
  await assert.rejects(fs.stat(f.seal), { code: 'ENOENT' });
  assert.deepEqual(await fs.readdir(f.parent), []);
  const first = await f.offline(() => 1);
  const seal = await fs.readFile(f.seal);
  const next = await f.offline(options => {
    assert.equal(options.buttons[1], '制作离线包');
    assert.doesNotMatch(options.detail, /继续将封存/);
    return 1;
  });
  assert.equal(first.sha256, next.sha256);
  assert.deepEqual(await fs.readFile(f.seal), seal);
  assert.equal(await fs.readFile(f.scene, 'utf8'), source);
});

test('only native choose commands qualify, with exact argument names and actual multiline source positions', async t => {
  const f = await fixture(t);
  const script = [
    '; choose:注释:x -aiBranch=示例;',
    '张:有人说 -aiBranch=示例;',
    'choose:普通选项:next -aiBranchExtra=样例;',
    'label:next;',
    'choose:留下\\|喝茶:stay',
    '  |启程:章节/离开.txt',
    '  -aiBranch=bad;',
    'label:stay;',
  ].join('\r\n');
  await fs.mkdir(path.join(f.project, 'game/scene/章节'));
  await fs.writeFile(path.join(f.project, 'game/scene/章节/离开.txt'), 'end;');
  await fs.writeFile(f.scene, script);
  assert.equal(await f.offline(options => {
    assert.match(options.message, /1 处自由表达/);
    assert.match(options.detail, /start\.txt 第 5 行 · 固定可选 2/);
    return 0;
  }), null);
  await fs.writeFile(f.scene, script.split('\r\n').slice(0, 4).join('\n'));
  assert.equal(await f.choose(() => false, f.parent, () => assert.fail('ordinary scene prompted')), null);
});

test('mandatory offline branch with hidden, disabled, duplicate and missing destinations refuses publication before sealing', async t => {
  const f = await fixture(t);
  await fs.writeFile(f.scene, '序章:欢迎。;\nchangeScene:序幕.txt;');
  await fs.writeFile(path.join(f.project, 'game/scene/序幕.txt'), [
    'say:第一幕;',
    'choose:(false)->隐藏:a|[0]->禁用:a|重名:b|缺失:missing|无文件:missing.txt -aiBranch=bad;',
    'label:a;', 'label:b;', 'label:b;',
  ].join('\n'));
  await assert.rejects(f.offline(() => assert.fail('mandatory route cannot be overridden')), error => {
    assert.match(error.message, /必经的自由表达分支没有可用的固定选项/);
    assert.match(error.message, /序幕\.txt 第 2 行.*隐藏 1.*禁用 1.*目标缺失、无效或重名 3/);
    return true;
  });
  await assert.rejects(fs.stat(f.seal), { code: 'ENOENT' });
  assert.deepEqual(await fs.readdir(f.parent), []);
});

test('dynamic conditions, labels, guarded decisions and draft scenes require review without claiming reachability', async t => {
  const f = await fixture(t);
  await fs.writeFile(f.scene, 'choose:去甲地:missing -when=flag -aiBranch=bad;\n' +
    'choose:(x==1)->甲:a|[x==2]->乙:b -aiBranch=bad;\nlabel:a;\nlabel:b;\nend;');
  await fs.writeFile(path.join(f.project, 'game/scene/草稿.txt'), 'choose:岔路:{target} -aiBranch=bad;\nchoose:占位:c -aiBranch=bad;');
  const pack = await f.offline(options => {
    assert.equal(options.type, 'warning');
    assert.match(options.message, /4 处自由表达/);
    assert.match(options.detail, /4 处需要复核/);
    assert.match(options.detail, /start\.txt 第 1 行 .*需试玩分支出现条件/);
    assert.match(options.detail, /start\.txt 第 2 行 · 条件或路径待试玩 2/);
    assert.match(options.detail, /草稿\.txt 第 1 行 · 选项含动态内容/);
    assert.match(options.detail, /草稿\.txt 第 2 行 · 未找到可用出口/);
    return 1;
  });
  assert.equal(pack.title, '归途');
});

test('long review lists can cycle through all affected locations and cancel without writing', async t => {
  const f = await fixture(t);
  await fs.writeFile(f.scene, 'choose:下一站:a -aiBranch=bad;\n'.repeat(6) + 'label:a;');
  const pages = [];
  const result = await f.offline(options => {
    pages.push(options);
    return pages.length <= 2 ? 2 : 0;
  });
  assert.equal(result, null);
  assert.equal(pages.length, 3);
  assert.deepEqual(pages[0], pages[2]);
  assert.match(pages[0].detail, /第 1 \/ 2 页/);
  assert.match(pages[1].detail, /start\.txt 第 6 行/);
  assert.equal(pages[1].buttons[2], '回到第一页');
  await assert.rejects(fs.stat(f.seal), { code: 'ENOENT' });
});

test('an edit while confirming an ordinary first seal cannot silently add AI or change the reviewed revision', async t => {
  const f = await fixture(t);
  await assert.rejects(f.choose(async () => {
    await fs.writeFile(f.scene, 'choose:去甲地:a -aiBranch=bad;\nlabel:a;');
    return true;
  }), /作品已变化/);
  await assert.rejects(fs.stat(f.seal), { code: 'ENOENT' });
  assert.deepEqual(await fs.readdir(f.parent), []);
});

test('edits while reviewing sealed and changed works leave the previous manifest and package intact', async t => {
  const f = await fixture(t);
  await fs.writeFile(f.scene, 'choose:去甲地:a -aiBranch=bad;\nlabel:a;');
  const first = await f.offline(() => 1);
  const previous = await fs.readFile(f.seal);
  await assert.rejects(f.offline(async () => {
    await fs.appendFile(f.scene, '\nend;');
    return 1;
  }), /文件已变更/);
  await assert.rejects(f.offline(async options => {
    assert.equal(options.buttons[1], '封存并制作离线包');
    await fs.writeFile(path.join(f.project, 'game/scene/插入.txt'), 'say:修改;');
    return 1;
  }), /作品已变化/);
  assert.deepEqual(await fs.readFile(f.seal), previous);
  assert.deepEqual(await fs.readdir(f.parent), [path.basename(first.filename)]);
});

test('a different valid project identity cannot be adopted while approving an updated seal', async t => {
  const f = await fixture(t);
  const { computeManifestHash } = await import('../integrations/game-manifest/manifest.mjs');
  const first = await f.choose(() => true);
  const replacement = JSON.parse(await fs.readFile(f.seal));
  replacement.projectId = require('node:crypto').randomUUID();
  replacement.manifestHash = computeManifestHash(replacement);
  await fs.writeFile(f.scene, 'choose:回家:a -aiBranch=bad;\nlabel:a;');
  await assert.rejects(f.offline(async () => {
    await fs.writeFile(f.seal, JSON.stringify(replacement));
    return 1;
  }), /作品已变化/);
  assert.deepEqual(JSON.parse(await fs.readFile(f.seal)), replacement);
  assert.deepEqual(await fs.readdir(f.parent), [path.basename(first.filename)]);
});

test('literal jumps skip drafts and false guards, stop at cycles and flag only the first mandatory decision', async t => {
  const f = await fixture(t);
  const prefix = 'jumpLabel:开场;\nchoose:残稿:a -aiBranch=bad;\nlabel:开场;\nend: -when=false;\n';
  await fs.writeFile(f.scene, prefix + 'choose:不能走:b -aiBranch=bad;');
  await assert.rejects(f.offline(() => assert.fail('mandatory choice missed')), /start\.txt 第 5 行/);
  await fs.writeFile(f.scene, prefix + 'jumpLabel:开场;\nchoose:不能走:b -aiBranch=bad;');
  assert.equal(await f.offline(options => {
    assert.match(options.message, /2 处自由表达/);
    return 0;
  }), null);
  await fs.writeFile(f.scene, 'choose:不执行:a -when=false -aiBranch=bad;\nchoose:返回:b -aiBranch=bad;\nlabel:b;');
  assert.equal(await f.offline(options => {
    assert.match(options.detail, /第 1 行 .*执行条件为假/);
    assert.match(options.detail, /第 2 行 · 固定可选 1/);
    return 0;
  }), null);
});

test('scene jumps match the packaged scene URL and cannot target sibling text assets or encoded separators', async t => {
  const f = await fixture(t);
  await fs.writeFile(path.join(f.project, 'game/scene/归途.txt'), 'end;');
  await fs.writeFile(path.join(f.project, 'game/scene/{重逢}.txt'), 'end;');
  await fs.writeFile(f.scene, 'choose:走吧:%E5%BD%92%E9%80%94.txt|字面量:\\{重逢\\}.txt|配置:../config.txt|分隔符:..%2fconfig.txt -aiBranch=bad;');
  assert.equal(await f.offline(options => {
    assert.match(options.detail, /固定可选 2，目标缺失、无效或重名 2/);
    return 0;
  }), null);
  await fs.writeFile(f.scene, 'choose:配置:../config.txt -aiBranch=bad;');
  await assert.rejects(f.offline(() => assert.fail('non-scene asset counted as a route')), /没有可用的固定选项/);
});

test('large or unusually dense scene files ask for a manual review with a location rather than silently skipping', async t => {
  const f = await fixture(t);
  await fs.writeFile(f.scene, '\n'.repeat(100000) + 'choose:另一路:a -aiBranch=bad;');
  const large = path.join(f.project, 'game/scene/长篇.txt');
  await fs.writeFile(large, '');
  await fs.truncate(large, 16 * 1024 * 1024 + 1);
  assert.equal(await f.offline(options => {
    assert.equal(options.type, 'warning');
    assert.match(options.message, /手动检查离线选项/);
    assert.match(options.detail, /start\.txt .*需手动核对/);
    assert.match(options.detail, /长篇\.txt .*需手动核对/);
    return 0;
  }), null);
  await assert.rejects(fs.stat(f.seal), { code: 'ENOENT' });
});

test('the packaged Studio parser adapter can inspect saved scenes from an isolated resources folder', async t => {
  const f = await fixture(t);
  const { adaptGameManifest } = await import('../scripts/desktop/package-desktop.mjs');
  const source = path.resolve(__dirname, '../integrations/game-manifest');
  const resources = path.join(f.parent, '独立目录 100%', 'resources/game-manifest');
  await fs.mkdir(path.join(resources, 'native-parser'), { recursive: true });
  await fs.writeFile(path.join(resources, 'manifest.mjs'), adaptGameManifest(await fs.readFile(path.join(source, 'manifest.mjs'))));
  await fs.copyFile(path.join(source, 'offline-branches.mjs'), path.join(resources, 'offline-branches.mjs'));
  await fs.copyFile(path.resolve(__dirname, '../vendor/WebGAL/packages/parser/build/cjs/index.cjs'),
    path.join(resources, 'native-parser/index.cjs'));
  await fs.writeFile(f.scene, 'label:a;\nchoose:返回:a -aiBranch=bad;');
  const { reviewOfflineBranches } = await import(pathToFileURL(path.join(resources, 'offline-branches.mjs')));
  const review = await reviewOfflineBranches(f.project);
  assert.equal(review.sealAction, 'init');
  assert.deepEqual(review.locations, ['start.txt 第 2 行 · 固定可选 1']);
  await assert.rejects(fs.stat(f.seal), { code: 'ENOENT' });
});

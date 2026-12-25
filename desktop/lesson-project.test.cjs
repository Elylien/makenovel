'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { PNG } = require('../vendor/WebGAL_Terre/node_modules/pngjs');
const { lessonInfo, createLessonProject, inspectLessonProject } = require('./lesson-project.cjs');
const { createCreditsStore } = require('./asset-credits.cjs');
const { listRegularFiles } = require('./import-game.cjs');
const { prepareGamePack } = require('./game-pack.cjs');

const native = { skip: process.platform !== 'win32' && 'New project publication requires Windows directory rename semantics.' };
const manifestCli = path.resolve(__dirname, '../integrations/game-manifest/cli.mjs');
const sha = data => createHash('sha256').update(data).digest('hex');
const opening = '阿棠:汽笛响了。;\nsay:我们还有一分钟。 -speaker=林舟;\n';
const stage = 'changeBg:背景.png -next;\nchangeFigure:角色A.png -id=a -left -next;\nchangeFigure:角色B.png -id=b -right -next;\n';
const branch = [
  'choose:上船:ferry_1|留下:ferry_2;', 'label:ferry_1;', '阿棠:灯塔渐渐远去。;', 'jumpLabel:ferry_merge;',
  'label:ferry_2;', '林舟:我们沿着堤岸回家吧。;', 'jumpLabel:ferry_merge;', 'label:ferry_merge;', 'end;', '',
].join('\n');

async function library(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mn-lesson-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const gamesRoot = path.join(root, 'games');
  const gameName = '末班船 练习';
  return { root, gamesRoot, gameName };
}
async function practice(t) {
  const data = await library(t);
  const project = await createLessonProject(data);
  const start = path.join(project.destination, 'game/scene/start.txt');
  const inspect = () => inspectLessonProject({ ...data, ...project, manifestCli });
  const update = async text => { await fs.writeFile(start, text); return inspect(); };
  return { ...data, ...project, start, inspect, update };
}

test('the preview of space and contents does not create a missing library or project', async t => {
  const f = await library(t);
  const info = await lessonInfo(f);
  assert.equal(info.gameName, f.gameName);
  assert.equal(info.destination, path.join(f.gamesRoot, f.gameName));
  assert.equal(info.background, '背景.png');
  assert.deepEqual(info.figures, ['角色A.png', '角色B.png']);
  assert.equal(info.exists, false);
  assert.ok(info.bytes > 0);
  assert.deepEqual(await fs.readdir(f.root), []);
});

test('authoring and config syntax cannot be smuggled into a project name', async t => {
  const f = await library(t);
  for (const gameName of [null, '', '.', '..', '.hidden', '\\..\\old', 'a/b', 'a%2fb', '末班船;Game_key:old',
    'CON', 'nul.txt', '末班船.', ' x', '末班船 -x', 'x\nx', '\udfa0', '船'.repeat(129)]) {
    await assert.rejects(lessonInfo({ ...f, gameName }), /作品名/);
    await assert.rejects(createLessonProject({ ...f, gameName }), /作品名/);
  }
  assert.deepEqual(await fs.readdir(f.root), []);
});

test('only end is prefilled, the installed illustrations load and match the project credit records', native, async t => {
  const f = await practice(t);
  const info = await lessonInfo(f);
  assert.equal(info.exists, true);
  const files = await listRegularFiles(f.destination);
  const sizes = await Promise.all(files.map(async file => (await fs.stat(path.join(f.destination, file))).size));
  assert.equal(sizes.reduce((a, b) => a+b, 0), info.bytes);
  assert.deepEqual(await fs.readdir(path.dirname(f.start)), ['start.txt']);
  assert.equal(await fs.readFile(f.start, 'utf8'), 'end;\n');
  const { readGameInfo, nativeGameParser } = await import('../integrations/game-manifest/manifest.mjs');
  const config = readGameInfo(await fs.readFile(path.join(f.destination, 'game/config.txt')));
  assert.equal(config.gameKey, f.gameKey);
  assert.equal(config.title, f.gameName);
  assert.match(await fs.readFile(path.join(f.destination, 'game/config.txt'), 'utf8'), /^Default_Language:zh_CN;$/m);
  const { parser, commands } = nativeGameParser();
  assert.equal(parser.parse('end;', 'start.txt', 'game/scene/start.txt').sentenceList[0].command, commands.end);
  const textbox = 'game/template/Stage/TextBox/textbox.scss';
  const blank = path.join(__dirname, '../vendor/WebGAL_Terre/packages/terre2/assets/templates/MakeNovel_Blank');
  assert.equal((await fs.readFile(path.join(f.destination, textbox), 'utf8')).trim(),
    (await fs.readFile(path.join(blank, textbox), 'utf8')).trim());
  const assets = [];
  for (const file of ['game/background/背景.png', 'game/figure/角色A.png', 'game/figure/角色B.png']) {
    const data = await fs.readFile(path.join(f.destination, file));
    const image = PNG.sync.read(data);
    assert.equal(image.height, 1080);
    assert.equal(image.width, file.includes('figure') ? 720 : 1920);
    assert.equal(image.data[3], file.includes('figure') ? 0 : 255);
    assert.equal(image.data[(image.width*560 + image.width/2)*4 + 3], 255);
    assets.push({ category: file.split('/')[1], path: file, revision: sha(data) });
  }
  const store = createCreditsStore({ projectDir: f.destination, readCatalog: async () => ({
    gameName: f.gameName, workspaceId: sha((await fs.realpath(f.gamesRoot)).toLowerCase()), revision: sha('1'), assets,
  }) });
  const animation = 'game/animation/animationTable.json';
  assets.push({ category: 'animation', path: animation, revision: sha(await fs.readFile(path.join(f.destination, animation))) });
  const credits = await store.list();
  assert.equal(credits.summary.ready, 4);
  assert.equal(credits.summary.issues, 0);
  assert.ok(credits.items.every(item => item.entry.license.includes('发布')));
  assert.match(await fs.readFile(path.join(f.destination, 'game/练习插画说明.txt'), 'utf8'), /MakeNovel 练习素材/);
  assert.deepEqual(await f.inspect(), { dialogue: false, stage: false, choice: false, revision: sha('end;\n'), sealed: false });
});

test('independent copies share no identity and cannot replace an existing folder, an interrupted lock or the author’s script', native, async t => {
  const f = await practice(t);
  const original = await f.update(opening);
  await assert.rejects(createLessonProject(f), /同名/);
  const other = await createLessonProject({ ...f, gameName: '另一部' });
  assert.notEqual(other.gameKey, f.gameKey);
  await assert.rejects(inspectLessonProject({ ...f, gameKey: other.gameKey, manifestCli }), /重新定位/);
  const locked = '保留';
  const lock = path.join(f.gamesRoot, '.makenovel-create-' + sha(locked) + '.lock');
  await fs.writeFile(lock, 'prior owner');
  await assert.rejects(createLessonProject({ ...f, gameName: locked }), /正在创建/);
  assert.equal(await fs.readFile(lock, 'utf8'), 'prior owner');
  await fs.mkdir(path.join(f.gamesRoot, '空目录'));
  await assert.rejects(createLessonProject({ ...f, gameName: '空目录' }), /同名/);
  assert.deepEqual(await fs.readdir(path.join(f.gamesRoot, '空目录')), []);
  assert.deepEqual(await f.inspect(), original);
  assert.equal(await fs.readFile(f.start, 'utf8'), opening);
  assert.deepEqual(await fs.readdir(f.root), ['games']);
});

test('two simultaneous requests publish only one complete, readable project', native, async t => {
  const f = await library(t);
  const results = await Promise.allSettled([createLessonProject(f), createLessonProject(f)]);
  const winners = results.filter(item => item.status === 'fulfilled');
  assert.equal(winners.length, 1);
  assert.deepEqual(await fs.readdir(f.root), ['games']);
  assert.deepEqual(await fs.readdir(f.gamesRoot), [f.gameName]);
  const project = winners[0].value;
  assert.equal((await inspectLessonProject({ ...f, ...project, manifestCli })).revision, sha('end;\n'));
});

test('a substituted library, project or scene folder is never followed', native, async t => {
  const f = await practice(t);
  const elsewhere = path.join(f.root, 'other');
  await fs.mkdir(elsewhere);
  const link = path.join(f.root, 'alias');
  await fs.symlink(elsewhere, link, 'junction');
  await assert.rejects(createLessonProject({ ...f, gamesRoot: link }), /重新定位/);
  await assert.rejects(lessonInfo({ ...f, gamesRoot: link }), /重新定位/);
  await fs.symlink(f.destination, path.join(f.gamesRoot, '链接'), 'junction');
  await assert.rejects(inspectLessonProject({ ...f, gameName: '链接', manifestCli }), /重新定位/);
  await fs.rename(path.dirname(f.start), path.join(f.destination, 'game/original-scene'));
  await fs.symlink(elsewhere, path.dirname(f.start), 'junction');
  await fs.writeFile(path.join(elsewhere, 'start.txt'), opening);
  await assert.rejects(f.inspect(), /重新定位/);
  assert.deepEqual(await fs.readdir(elsewhere), ['start.txt']);
});

test('only saved native dialogues from different people count, and the result contains no lines or speaker names', native, async t => {
  const f = await practice(t);
  for (const text of [';林舟:注释;\n阿棠:一句;', '林舟:一句;\n林舟:两句;', '林舟:一句;\n旁白:海浪;',
    '林舟:一句;\n阿棠:;', '林舟:一句;\n阿棠:两句 -when=false;', 'end;\n' + opening]) {
    assert.equal((await f.update(text)).dialogue, false);
  }
  const text = '罗:私密台词;\r\nsay:不该出现在结果里。 -speaker=何;\r\nend;';
  const state = await f.update(text);
  assert.deepEqual(state, { dialogue: true, stage: false, choice: false, sealed: false, revision: sha(text) });
  assert.equal(await fs.readFile(f.start, 'utf8'), text);
});

test('stage detection needs existing assets and two distinct live positions, not replacement commands', native, async t => {
  const f = await practice(t);
  assert.equal((await f.update(stage + opening)).stage, true);
  for (const text of [stage.replace('背景.png', '不存在.png'), stage.replace('角色B.png', '角色A.png'),
    stage.replace('-right', '-left'), stage.replace('-id=b', '-id=a'), stage.replace('角色A.png', '../figure/角色A.png'),
    stage + 'changeFigure:none -id=b;\n', stage.replace('背景.png', '{image}')]) {
    assert.equal((await f.update(text + opening)).stage, false);
  }
});

test('the tutorial follows moved assets exactly once and treats aliases as one image', native, async t => {
  const f = await practice(t);
  const game = path.join(f.destination, 'game');
  for (const [kind, file] of [['figure', '角色A.png'], ['background', '背景.png']]) {
    const folder = path.join(game, kind, '目录 1#%20');
    await fs.mkdir(folder);
    await fs.rename(path.join(game, kind, file), path.join(folder, file));
  }
  const prefix = '目录%201%23%2520/';
  const moved = stage.replace('背景.png', prefix + '背景.png').replace('角色A.png', prefix + '角色A.png');
  assert.equal((await f.update(moved + opening)).stage, true);
  for (const invalid of ['目录%201%23%20/', '%2e%2e/', '%252e%252e/', '%2f/', '%5c/', 'bad%/', '%7Bname%7D/', 'https://a/']) {
    assert.equal((await f.update(moved.replace(prefix, invalid) + opening)).stage, false, invalid);
  }
  const same = moved.replace('角色B.png', prefix + '角色%41.png');
  assert.equal((await f.update(same + opening)).stage, false);
});

test('two distinct reachable targets are needed within one choice, including multiline branches and existing scene files', native, async t => {
  const f = await practice(t);
  for (const content of ['去:a|留:a', '去:a|留:missing', '去:a|留:missing.txt', '去:a|[false]->留:b', '去:a|(0)->留:b',
    '去:a|留:{b}', '去:a|:b', '去:a;\nchoose:留:b']) {
    assert.equal((await f.update('choose:' + content + ';\nlabel:a;\nlabel:b;\nend;')).choice, false);
  }
  assert.equal((await f.update('choose:去:a|留:b;\nlabel:a;\nlabel:a;\nlabel:b;')).choice, false);
  assert.equal((await f.update('choose:去:a\n  |留:b;\nlabel:a;\nlabel:b;')).choice, true);
  await fs.writeFile(path.join(path.dirname(f.start), '彼岸.txt'), 'end;');
  assert.equal((await f.update('choose:去:彼岸.txt|留:b;\nlabel:b;')).choice, true);
});

test('a completed practice packs through the Studio flow, retains public credits and loses sealed status on any content edit', native, async t => {
  const f = await practice(t);
  const text = stage + opening + branch;
  const status = await f.update(text);
  assert.deepEqual(status, { dialogue: true, stage: true, choice: true, sealed: false, revision: sha(text) });
  const parent = path.join(f.root, 'delivery');
  await fs.mkdir(parent);
  const packaged = await prepareGamePack({
    ...f, parent, node: process.execPath, manifestCli, backupRoot: path.join(f.root, 'backup'),
    progress() {}, confirmSeal: () => true, confirmOffline: () => assert.fail('unexpected AI prompt'),
  });
  assert.equal(packaged.title, f.gameName);
  const { openPack } = await import('../integrations/game-manifest/pack-reader.mjs');
  const pack = await openPack(packaged.filename);
  try {
    assert.ok(pack.size('game/练习插画说明.txt') > 0);
    assert.equal(pack.size('makenovel-asset-credits.json'), undefined);
    assert.equal(pack.size('game/scene/start.txt'), Buffer.byteLength(text));
  } finally { await pack.close(); }
  assert.deepEqual(await f.inspect(), { ...status, sealed: true, manifestHash: packaged.manifestHash });
  await fs.appendFile(path.join(f.destination, 'game/userStyleSheet.css'), '\n');
  assert.deepEqual(await f.inspect(), status);
  assert.equal((await f.update('end;')).sealed, false);
});

import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { MANIFEST_PATH } from '../game-manifest/manifest.mjs';
import { sameHashes, snapshot } from '../../desktop/deliver-export.cjs';

// Author a self-contained work from the two templates in this Studio build.
// A unique marker distinguishes its live entry point from the shared engine.
async function fixture(project, templates) {
  await fs.cp(path.join(templates, 'MakeNovel_Blank'), project, { recursive: true, force: false, errorOnExist: true });
  const engine = path.join(templates, 'WebGAL_Template');
  for (const name of await fs.readdir(engine)) {
    if (name !== 'game') await fs.cp(path.join(engine, name), path.join(project, name), { recursive: true, force: false, errorOnExist: true });
  }
  const marker = randomUUID();
  const entry = path.join(project, 'index.html');
  const source = (await fs.readFile(entry, 'utf8')).replace('<html ', '<html data-custom-engine="' + marker + '" ');
  assert(source.includes(marker));
  await fs.writeFile(entry, source);
  const config = path.join(project, 'game/config.txt');
  await fs.writeFile(config, (await fs.readFile(config, 'utf8')).replace('Game_key:;', 'Game_key:' + marker + ';'));
  await fs.writeFile(path.join(project, 'game/scene/start.txt'), [
    'say:第一句对白。;', 'say:第二句对白。;', 'choose:选项一:route_1|选项二:route_2;',
    'label:route_1;', 'say:第一个结局。;', 'end;',
    'label:route_2;', 'say:第二个结局。;', 'end;', '',
  ].join('\n'));
  await fs.mkdir(path.join(project, 'makenovel-figure-layouts'));
  await fs.writeFile(path.join(project, 'makenovel-figure-layouts/local.json'), '{"test":"private"}');
  return { marker, source };
}

// Directory export packs from a temporary tree. ZIP-only export streams an
// index in sorted path order, so ASAR offsets and container digests may differ.
// Compare each file's actual bytes and execution flags, including native modules.
function archiveContents(asar, file) {
  const entries = Object.create(null);
  for (const entry of asar.listPackage(file)) {
    const name = entry.replaceAll('\\', '/').replace(/^\//, '');
    const relative = path.normalize(name);
    const stat = asar.statFile(file, relative, false);
    if (stat.files) continue;
    assert(!stat.link && !Object.hasOwn(entries, name), name);
    const bytes = asar.extractFile(file, relative);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    assert.equal(sha256, stat.integrity.hash, name);
    assert.equal(bytes.length, stat.size, name);
    entries[name] = { sha256, unpacked: !!stat.unpacked, executable: !!stat.executable };
  }
  return entries;
}

async function compareDeliveries(asar, directory, extracted, zipOnly) {
  const archive = 'resources/app.asar';
  const direct = await snapshot(directory);
  const fromZip = await snapshot(extracted);
  const containers = [direct[archive], fromZip[archive]];
  assert(containers.every(hash => /^[a-f0-9]{64}$/.test(hash)));
  assert(fromZip['开始游戏.txt'] && direct['d3dcompiler_47.dll']);
  if (zipOnly) {
    sameHashes(direct, fromZip, '两次解压的自带引擎游戏');
    delete direct['开始游戏.txt'];
  }
  delete fromZip['开始游戏.txt'];
  delete direct[archive];
  delete fromZip[archive];
  sameHashes(direct, fromZip, '自带引擎的独立播放器文件');
  const contents = archiveContents(asar, path.join(directory, archive));
  assert.deepEqual(archiveContents(asar, path.join(extracted, archive)), contents);
  return { containers, outside: Object.keys(direct).length, inside: Object.keys(contents).length };
}

export async function checkProjectEngine({
  studio, project, folder, snap, step, button, opened, menu, accept, closeWindow, stop, result, start,
  extractDelivery, openGame, play, savedClose, resumeIn, zipOnly,
}) {
  const services = path.resolve(studio, 'resources/services/terre');
  const { marker, source } = await fixture(project, path.join(services, 'assets/templates'));
  const { app, editor } = await start();
  await app.evaluate(({ dialog }) => {
    const original = dialog.showOpenDialog;
    globalThis.deliveryChoosers = [];
    dialog.showOpenDialog = (...args) => {
      globalThis.deliveryChoosers.push(args.at(-1).buttonLabel);
      return original(...args);
    };
  });
  const page = await opened(() => menu(editor, '创作工具', '制作当前作品的轻量作品包…'));
  const idle = () => page.locator('main[aria-busy="false"]').waitFor({ timeout: 150000 });
  await page.locator('#review').waitFor({ timeout: 45000 });
  await idle();
  assert(await page.locator('#publish').isDisabled());
  assert.match(await page.locator('#findings').textContent(), /自带引擎.*Windows 目录.*Windows ZIP/);
  await snap(page, 'custom-pack-unavailable');
  await button(page, '检查 Windows ZIP').click();
  await idle();
  assert(await page.locator('input[name=format][value=zip]').isChecked());
  assert(!await page.locator('#keep-directory').isChecked());
  assert(await page.locator('#publish').isEnabled(), await page.locator('#findings').textContent());
  assert.deepEqual(await app.evaluate(() => globalThis.deliveryChoosers), []);
  assert.deepEqual(await fs.readdir(folder('delivery')), []);
  await assert.rejects(fs.stat(path.join(project, MANIFEST_PATH)), { code: 'ENOENT' });
  step('Redirected quick packaging to a custom engine review before choosing a folder. Switching to ZIP did not seal or publish.');

  async function publish(kind) {
    assert.match(await page.locator('#findings').textContent(), /使用作品自带引擎/);
    await page.locator('#publish').click();
    await idle();
    assert(await page.locator('#completed').isVisible(), await page.locator('#waiting').textContent());
    const output = await page.locator('#location').innerText();
    assert.equal(path.dirname(output), folder('delivery'));
    result[kind] = output;
    await snap(page, 'custom-' + kind);
  }
  await accept('确认发布');
  await publish('zip');
  assert.deepEqual(await fs.readdir(folder('delivery')), [path.basename(result.zip)]);
  const seal = await fs.readFile(path.join(project, MANIFEST_PATH), 'utf8');
  if (!zipOnly) {
    await page.locator('input[name=format][value=directory]').check();
    await idle();
    await publish('directory');
  }
  assert.equal(await fs.readFile(path.join(project, MANIFEST_PATH), 'utf8'), seal);
  assert.deepEqual(await app.evaluate(() => globalThis.deliveryChoosers),
    zipOnly ? ['选择此文件夹'] : ['选择此文件夹', '选择此文件夹']);
  await closeWindow(page);
  await stop();
  const extracted = await extractDelivery(result.zip, '自带引擎 #100% %20');
  const index = JSON.parse(seal);
  const asar = createRequire(path.join(services, 'package.json'))('@electron/asar');
  if (zipOnly) result.secondExtraction = await extractDelivery(result.zip, '自带引擎移交');
  const first = zipOnly ? result.secondExtraction : result.directory;
  const compared = await compareDeliveries(asar, first, extracted, zipOnly);
  for (const root of [first, extracted]) {
    const file = path.join(root, 'resources/app.asar');
    const read = name => asar.extractFile(file, path.join('public', name));
    const names = asar.listPackage(file).map(name => name.replaceAll('\\', '/'));
    assert(!names.some(name => /makenovel-figure-layouts|makenovel-asset-credits|webgal-serviceworker/.test(name)));
    assert.equal(read('index.html').toString(), source);
    assert.deepEqual(JSON.parse(read(MANIFEST_PATH)), index);
    for (const item of index.files) assert.equal(createHash('sha256').update(read(item.path)).digest('hex'), item.sha256);
  }
  result.extracted = extracted;
  result.delivery = { files: index.files.length, manifestHash: index.manifestHash, compared };
  step('Checked the custom entry point, complete sealed game and excluded author metadata in ' +
    (zipOnly ? 'two ZIP extractions.' : 'both independent Windows exports.'));
  const profile = 'custom-engine';
  const game = await openGame(first, profile);
  assert.equal(await game.locator('html').getAttribute('data-custom-engine'), marker);
  await play(game, true, 'custom-player');
  await savedClose(game);
  await resumeIn(extracted, profile, '第一个结局', 'custom-resume');
  step(zipOnly ? 'Played one extraction and continued the same ending from the other after closing the game.'
    : 'Played the directory build and continued the same ending from the ZIP extraction after closing the game.');
}

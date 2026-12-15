import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { verifyPlayer } from './package-player.mjs';
import { hash } from './package-desktop.mjs';
import { installerSource } from './player-installer.mjs';

const exe = 'MakeNovel Player.exe';
const version = '0.0.32';

async function fixture(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'player-package-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const data = {
    [exe]: 'fixture',
    'resources/app/main.mjs': 'export {}',
    'resources/app/shelf.html': '<h1>Shelf</h1>',
    'resources/app/package.json': JSON.stringify({ main: 'main.mjs', version }),
    'resources/game-manifest/pack-reader.mjs': 'export {}',
    'resources/engine/index.html': '<h1>Engine</h1>',
    'resources/engine-files.json': JSON.stringify({ engineFiles: { 'index.html': hash('<h1>Engine</h1>') } }),
  };
  const receipt = { schemaVersion: 1, kind: 'makenovel-player-directory', version, files: {} };
  for (const [name, value] of Object.entries(data)) {
    await fs.mkdir(path.dirname(path.join(dir, name)), { recursive: true });
    await fs.writeFile(path.join(dir, name), value);
    receipt.files[name] = hash(value);
  }
  const save = () => fs.writeFile(path.join(dir, 'makenovel-player.json'), JSON.stringify(receipt));
  await save();
  return { dir, receipt, save };
}

test('player verification checks receipts, unexpected files and the independent engine digest', async t => {
  const { dir, receipt, save } = await fixture(t);
  assert.deepEqual(await verifyPlayer(dir), { output: dir, version, verified: true, files: 7, engine: 1 });
  await fs.writeFile(path.join(dir, 'extra'), 'extra');
  await assert.rejects(verifyPlayer(dir), /file set differs/);
  await fs.unlink(path.join(dir, 'extra'));
  const entry = 'resources/engine/index.html';
  await fs.writeFile(path.join(dir, entry), 'changed');
  await assert.rejects(verifyPlayer(dir), /Player file changed/);
  receipt.files[entry] = hash('changed');
  await save();
  await assert.rejects(verifyPlayer(dir), /播放器文件损坏/);
});

test('player verification refuses a wrong application version or receipt without the reader', async t => {
  const { dir, receipt, save } = await fixture(t);
  receipt.version = '9.9.9';
  await save();
  await assert.rejects(verifyPlayer(dir), /metadata differs/);
  const reader = 'resources/game-manifest/pack-reader.mjs';
  delete receipt.files[reader];
  await fs.unlink(path.join(dir, reader));
  await save();
  await assert.rejects(verifyPlayer(dir), /Missing required player file/);
});

test('per-user installer carries the complete player and quotes the opening argument without changing UserChoice', () => {
  const files = [exe, 'resources/app/书架 & 灯.svg', 'resources/engine/assets/标题.png', '使用说明.txt'];
  const source = installerSource('C:/目录 & 资料', version, files);
  assert.equal((source.match(/<File /g) || []).length, files.length);
  assert.match(source, /Name="书架 &amp; 灯.svg"/);
  assert.match(source, /InstallScope="perUser"/);
  assert.match(source, /Name="MakeNovel Player" Target="\[#PlayerExe\]"/);
  assert.match(source, /Value="&quot;\[#PlayerExe\]&quot; &quot;%1&quot;"/);
  assert.match(source, /NOT EXISTINGPACKTYPE OR EXISTINGPACKTYPE = "MakeNovel.GamePackage"/);
  assert.doesNotMatch(source, /HKLM|UserChoice|<CustomAction|<RemoveFile /i);
  const ids = xml => Array.from(xml.matchAll(/<Component Id="[^"]+" Guid="[^"]+"/g), m => m[0]);
  assert.deepEqual(ids(source), ids(installerSource('C:/Other', '0.0.33', files)));
  assert.throws(() => installerSource('C:/Other', version, files.slice(1)), /Windows player/);
});

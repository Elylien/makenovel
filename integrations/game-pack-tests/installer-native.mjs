// Runs real installs of tiny players for the current user, then removes them.
// Uses the real registry keys and Start menu, so it refuses to start while a
// player is installed. Usage: node installer-native.mjs [test folder parent]
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyPlayer } from '../../scripts/desktop/package-player.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const base = path.resolve(process.argv[2] ?? path.join(root, '.scratch/installer-native'));
await fs.mkdir(base, { recursive: true });
const work = await fs.mkdtemp(path.join(base, '安装 [测试] $x '));
const exe = 'MakeNovel Player.exe';
const uninstaller = 'Uninstall MakeNovel Player.exe';
const link = path.join(process.env.APPDATA, 'Microsoft/Windows/Start Menu/Programs/MakeNovel Player.lnk');
const settings = 'HKCU\\Software\\MakeNovel\\Player';
const uninstall = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\MakeNovel Player';
const pack = 'HKCU\\Software\\Classes\\MakeNovel.GamePackage';
const extension = 'HKCU\\Software\\Classes\\.mnpkg';
const hash = data => createHash('sha256').update(data).digest('hex');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

const registered = key => spawnSync('reg.exe', ['query', key], { windowsHide: true }).status === 0;
// An export is UTF-16, unlike console output. Do not read through pwsh: the Store
// build of PowerShell has its own private view of HKCU.
function value(key, name) {
  const file = path.join(work, 'key.reg');
  if (spawnSync('reg.exe', ['export', key, file, '/y'], { windowsHide: true }).status !== 0) return undefined;
  const text = readFileSync(file, 'utf16le');
  rmSync(file);
  const body = text.split(/\r?\n\r?\n(?=\[)/)[1]; // the key itself, without its subkeys
  const prefix = (name ? `"${name}"` : '@') + '=';
  const line = body.split(/\r?\n/).find(item => item.startsWith(prefix));
  return line && JSON.parse(line.slice(prefix.length));
}

async function fixture(version, asset) {
  const dir = path.join(work, 'player ' + version);
  const engine = { 'index.html': '<h1>Engine</h1>', [`assets/index-${asset}.js`]: '//' + version };
  const files = {
    [exe]: 'fixture ' + version, 'resources/app/main.mjs': 'export {}', 'resources/app/shelf.html': '<h1>Shelf</h1>',
    'resources/app/package.json': JSON.stringify({ main: 'main.mjs', version }),
    'resources/app/书架 & $灯 [1].svg': version, 'resources/game-manifest/pack-reader.mjs': 'export {}',
    'resources/notices/LICENSE.MakeNovel.txt': 'MPL-2.0', '使用说明.txt': version,
    'resources/engine-files.json': JSON.stringify({ engineFiles: Object.fromEntries(Object.entries(engine).map(([k, v]) => [k, hash(v)])) }),
  };
  for (const [name, text] of Object.entries(engine)) files['resources/engine/' + name] = text;
  const receipt = { schemaVersion: 1, kind: 'makenovel-player-directory', version, files: {} };
  for (const name of Object.keys(files).sort()) {
    await fs.mkdir(path.dirname(path.join(dir, name)), { recursive: true });
    await fs.writeFile(path.join(dir, name), files[name]);
    receipt.files[name] = hash(files[name]);
  }
  await fs.writeFile(path.join(dir, 'makenovel-player.json'), JSON.stringify(receipt, null, 2) + '\n');
  return dir;
}

function start(file, args) {
  // NSIS takes /D= and _?= unquoted, up to the end of the command line.
  const child = spawn(file, args, { windowsVerbatimArguments: true, argv0: `"${file}"`, shell: false, windowsHide: true });
  child.done = new Promise((resolve, reject) => { child.once('error', reject); child.once('exit', resolve); });
  return child;
}
async function run(file, ...args) {
  const child = start(file, args);
  const timer = setTimeout(() => child.kill(), 30000);
  try { return await child.done; } finally { clearTimeout(timer); }
}
async function locked(file, action) {
  const script = `$f=[IO.File]::Open($env:LOCK_FILE,'Open','Read','Read'); [Console]::WriteLine('ready'); $null=[Console]::ReadLine(); $f.Dispose()`;
  const holder = spawn('pwsh', ['-NoProfile', '-Command', script], { env: { ...process.env, LOCK_FILE: file }, stdio: ['pipe', 'pipe', 'inherit'] });
  const ended = new Promise(resolve => holder.once('exit', resolve));
  await new Promise((resolve, reject) => { holder.stdout.once('data', resolve); holder.once('exit', () => reject(new Error('Lock failed'))); });
  try { return await action(); } finally { holder.stdin.end('\n'); await ended; }
}
// The installed folder is the original player plus the uninstaller.
async function check(dir, version, extra = []) {
  const copy = path.join(work, 'check');
  await fs.cp(dir, copy, { recursive: true });
  try {
    for (const name of [uninstaller, ...extra]) await fs.rm(path.join(copy, name));
    assert.equal((await verifyPlayer(copy)).version, version);
  } finally { await fs.rm(copy, { recursive: true }); }
  assert(!existsSync(path.join(dir, '.makenovel-update')));
}
async function gone(predicate) {
  for (let i = 0; i < 100; i++) { if (predicate()) return; await sleep(100); }
  assert.fail('Uninstaller did not finish.');
}
async function step(name, action) {
  const t = performance.now();
  await action();
  console.log(`ok  ${name}  ${Math.round(performance.now() - t)} ms`);
}

for (const key of [settings, uninstall, pack, extension]) {
  if (registered(key)) throw new Error(`Uninstall MakeNovel Player first: ${key} exists.`);
}
if (existsSync(link)) throw new Error('Uninstall MakeNovel Player first: its Start menu shortcut exists.');

const setups = {};
await Promise.all([['0.0.90', 'aaaaaaaa'], ['0.0.91', 'bbbbbbbb']].map(async ([version, asset]) => {
  const dir = await fixture(version, asset);
  const child = spawn('pwsh', ['-NoProfile', '-File', path.join(root, 'scripts/Build-PlayerInstaller.ps1'), '-PackagePath', dir]);
  let log = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', data => { log += data; });
  assert.equal(await new Promise(resolve => child.once('exit', resolve)), 0, log);
  setups[version] = dir + '-setup.exe';
}));

const home = path.join(work, '程序 [甲] $PLUGINSDIR 100%');
const second = path.join(work, '新位置');
const mine = '我的笔记.txt';
const old = 'resources/engine/assets/index-aaaaaaaa.js';
try {
  await step('install into a chosen folder', async () => {
    assert.equal(await run(setups['0.0.90'], '/S', '/D=' + home), 0);
    await check(home, '0.0.90');
    assert.equal(value(settings, 'InstallDir'), home);
    assert.equal(value(uninstall, 'DisplayVersion'), '0.0.90');
    assert.equal(value(pack + '\\shell\\open\\command', ''), `"${path.join(home, exe)}" "%1"`);
    assert.equal(value(extension, ''), 'MakeNovel.GamePackage');
    assert(existsSync(link));
  });
  await fs.writeFile(path.join(home, mine), 'mine');
  await fs.writeFile(path.join(home, 'resources', mine), 'mine too');
  const extra = [mine, 'resources/' + mine];

  await step('refuse while the player is open', () => locked(path.join(home, exe), async () => {
    assert.equal(await run(setups['0.0.91'], '/S'), 2);
    await check(home, '0.0.90', extra);
  }));
  await step('restore the old version when a file cannot be replaced', () =>
    locked(path.join(home, 'resources/game-manifest/pack-reader.mjs'), async () => {
      assert.equal(await run(setups['0.0.91'], '/S'), 2);
      await check(home, '0.0.90', extra);
      assert.equal(value(uninstall, 'DisplayVersion'), '0.0.90');
    }));
  await step('recover after being killed halfway', async () => {
    await locked(path.join(home, 'resources/game-manifest/pack-reader.mjs'), async () => {
      const child = start(setups['0.0.91'], ['/S']);
      const moved = path.join(home, '.makenovel-update/old', exe);
      for (let i = 0; i < 200 && !existsSync(moved); i++) await sleep(20);
      child.kill();
      await child.done;
    });
    assert(existsSync(path.join(home, '.makenovel-update/files.txt')) && !existsSync(path.join(home, exe)));
    assert.equal(await run(setups['0.0.91'], '/S'), 0);
    await check(home, '0.0.91', extra);
    assert(!existsSync(path.join(home, old)));
  });
  await step('refuse a downgrade', async () => {
    assert.equal(await run(setups['0.0.90'], '/S'), 3);
    await check(home, '0.0.91', extra);
  });
  await step('repair the same version', async () => {
    await fs.writeFile(path.join(home, 'resources/app/main.mjs'), 'broken');
    await fs.rm(path.join(home, '使用说明.txt'));
    assert.equal(await run(setups['0.0.91'], '/S'), 0);
    await check(home, '0.0.91', extra);
  });
  await step('refuse a folder with a portable player', async () => {
    assert.equal(await run(setups['0.0.91'], '/S', '/D=' + path.join(work, 'player 0.0.90')), 2);
    assert.equal((await verifyPlayer(path.join(work, 'player 0.0.90'))).verified, true);
    await check(home, '0.0.91', extra);
  });
  await step('move to another folder and keep own files', async () => {
    assert.equal(await run(setups['0.0.91'], '/S', '/D=' + second), 0);
    await check(second, '0.0.91');
    assert.equal(value(settings, 'InstallDir'), second);
    assert.deepEqual((await fs.readdir(home, { recursive: true })).sort(), ['resources', path.join('resources', mine), mine].sort());
  });
  await step('keep the entry when uninstalling is blocked, then finish', async () => {
    await fs.writeFile(path.join(second, mine), 'mine');
    // _?= runs in place, which returns the exit code.
    await locked(path.join(second, '使用说明.txt'), async () => {
      assert.equal(await run(path.join(second, uninstaller), '/S', '_?=' + second), 2);
    });
    assert(registered(uninstall) && existsSync(path.join(second, uninstaller)));
    spawnSync('reg.exe', ['add', extension, '/ve', '/d', 'Other.App', '/f'], { windowsHide: true });
    await run(path.join(second, uninstaller), '/S');
    await gone(() => !registered(pack) && !registered(uninstall));
    assert.deepEqual(await fs.readdir(second), [mine]);
    assert.equal(value(extension, ''), 'Other.App');
    assert(!registered(settings) && !existsSync(link));
  });
  await step('leave another default program alone', async () => {
    assert.equal(await run(setups['0.0.90'], '/S', '/D=' + home), 0);
    assert.equal(value(extension, ''), 'Other.App');
    spawnSync('reg.exe', ['delete', extension, '/ve', '/f'], { windowsHide: true });
    await run(path.join(home, uninstaller), '/S');
    await gone(() => !registered(pack) && !registered(extension));
  });
  for (const key of [settings, uninstall, pack, extension]) assert(!registered(key), key);
  await fs.rm(work, { recursive: true });
  console.log('All installer checks passed. No entries left behind.');
} catch (error) {
  console.error(`Test files kept in ${work}`);
  throw error;
}

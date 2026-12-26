import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { commands, inventory, manual, missing, readJson, root, select, selectStudioZips, sharedResources } from './suites.mjs';
import { analyze, redact, summarize } from './results.mjs';

const usage = `npm.cmd run test:quick   -- [--list | --check] [--only <id,id>] [--bail] [--reason <说明>]
npm.cmd run test:full    -- [同上]
npm.cmd run test:windows -- --studio <Studio目录> --player <Player目录> --pack <作品.mnpkg> --game <.local/exports 中的游戏目录>
--studio-zip-only 在 Studio 中只验证独立 ZIP，目录发布另验。此项仅用于 Windows。
--list 只列清单，--check 只核对前提。Windows 实跑会启动真实窗口，安装程序从 Player 目录旁的同名 -setup.exe 读取。
--only 按清单 ID 选测，重复选择只执行一次。--bail 遇到首个失败或阻塞即停。`;

export function parseOptions([group, ...args]) {
  const options = { group, inputs: {}, only: [] };
  while (args.length) {
    const flag = args.shift();
    if (flag === '--studio-zip-only') {
      if (group !== 'windows') throw new Error('--studio-zip-only 仅适用于 windows');
      options.studioZipOnly = true;
      continue;
    }
    if (['--list', '--check', '--bail', '--help'].includes(flag)) {
      options[flag.slice(2)] = true;
      continue;
    }
    const value = args.shift();
    if (!value?.trim() || value.startsWith('--')) throw new Error(`${flag} 需要参数`);
    if (flag === '--only') options.only.push(...value.split(',').map(x => x.trim()));
    else if (flag === '--reason') options.reason = value;
    else if (group === 'windows' && ['--player', '--studio', '--pack', '--game', '--installer'].includes(flag)) {
      options.inputs[flag.slice(2)] = path.resolve(value);
    } else throw new Error(`不支持的参数 ${flag}`);
  }
  if (options.list && options.check) throw new Error('请单独使用 --list 或 --check');
  if (options.inputs.player) options.inputs.installer ??= options.inputs.player + '-setup.exe';
  return options;
}

const commandOutput = (program, args, cwd = root) => {
  const r = spawnSync(program, args, { cwd, windowsHide: true, encoding: 'utf8', timeout: 15000 });
  return r.status === 0 ? r.stdout.trim() : null;
};
function environment() {
  return {
    platform: process.platform, arch: process.arch, os: os.release(), node: process.version,
    git: commandOutput('git', ['--version']),
    pwsh: commandOutput('pwsh', ['-NoLogo', '-NoProfile', '-Command', '$PSVersionTable.PSVersion.ToString()']),
    corepack: Boolean(commandOutput(process.platform === 'win32' ? 'where.exe' : 'which', ['corepack.cmd'])),
  };
}

// Hash without buffering whole games, archives or installers in the runner.
function sha256(filename) {
  const hash = createHash('sha256');
  const file = fs.openSync(filename, 'r');
  try {
    const buffer = Buffer.alloc(1024 * 1024);
    let size;
    while ((size = fs.readSync(file, buffer, 0, buffer.length, null)) > 0) hash.update(buffer.subarray(0, size));
    return hash.digest('hex');
  } finally { fs.closeSync(file); }
}

function provenance(suites, inputs) {
  const commits = {};
  for (const folder of ['.', 'vendor/WebGAL', 'vendor/WebGAL_Terre']) {
    const cwd = path.join(root, folder);
    const git = (...args) => commandOutput('git', ['--no-optional-locks', ...args], cwd);
    const dirty = git('status', '--porcelain', '--ignore-submodules=dirty');
    commits[folder] = { head: git('rev-parse', 'HEAD'), modified: dirty === null ? null : dirty.length > 0 };
  }
  const files = ['package.json', 'upstream.lock.json', 'patches/webgal/manifest.json', 'patches/terre/manifest.json'];
  const digests = {};
  for (const file of files) if (fs.existsSync(path.join(root, file))) digests[file] = sha256(path.join(root, file));
  const needs = new Set(suites.flatMap(s => s.needs));
  for (const [name, markers] of Object.entries({
    studio: ['makenovel-desktop.json', 'MakeNovel.exe'], player: ['makenovel-player.json', 'MakeNovel Player.exe'],
    game: ['makenovel-export.json', 'WebGAL.exe', 'resources/app.asar'], pack: [''], installer: [''],
  })) {
    if (!needs.has(name) || !inputs[name]) continue;
    for (const marker of markers) {
      const file = path.join(inputs[name], marker);
      if (fs.statSync(file, { throwIfNoEntry: false })?.isFile()) digests[[name, marker].filter(Boolean).join('/')] = sha256(file);
    }
  }
  return { commits, digests };
}

function invoke([program, ...args]) {
  const env = { ...process.env, NO_COLOR: '1' };
  delete env.FORCE_COLOR;
  delete env.NODE_TEST_CONTEXT;
  const child = spawnSync(program === 'node' ? process.execPath : program, args, {
    cwd: root, env, windowsHide: true, shell: false, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024,
  });
  return { exitCode: child.status, stdout: child.stdout,
    output: [child.stdout, child.stderr, child.error?.message].filter(Boolean).join('\n'),
    error: child.error?.message ?? child.signal };
}

export function runSuite(suite, steps, dir, execute = invoke) {
  const log = suite.id.replaceAll(':', '-') + '.log';
  const startedAt = new Date();
  let output = '';
  let stdout = '';
  const exits = [];
  let reason;
  let details = {};
  for (const step of steps) {
    const result = execute(step);
    output += result.output + '\n';
    stdout += (result.stdout ?? result.output) + '\n';
    exits.push(result.exitCode);
    if (result.error || result.exitCode !== 0) {
      reason = result.error || `退出码 ${result.exitCode}`;
      break;
    }
  }
  fs.writeFileSync(path.join(dir, log), redact(output), { flag: 'wx' });
  try {
    details = analyze(suite, suite.type === 'jest' ? output : stdout, dir);
    if (details.cases?.failed) reason ??= '报告含失败或取消用例';
  } catch (error) {
    if (error.evidenceFiles) {
      details.evidenceFiles = error.evidenceFiles;
      reason = [reason, redact(error.message)].filter(Boolean).join('，');
    } else reason ??= error.message;
  }
  const skipped = details.cases?.skipped > 0;
  return {
    status: reason ? 'failed' : skipped ? 'skipped' : 'passed', log, exits, startedAt: startedAt.toISOString(),
    elapsedMs: Date.now() - startedAt, ...details, reason: reason ?? (skipped ? '有用例跳过或待实现' : undefined),
  };
}

export function runRows(rows, { bail, run, update }) {
  for (const row of rows) {
    const blockedBy = row.after?.find(id => rows.find(entry => entry.id === id)?.status !== 'passed');
    if (blockedBy) {
      row.status = 'blocked';
      row.reason = `前置检查 ${blockedBy} 未通过`;
    }
    if (row.status === 'not-run') {
      try { Object.assign(row, run(row)); }
      catch (error) { row.status = 'failed'; row.reason = error.message; }
    }
    update(row);
    if (bail && row.status !== 'passed') break;
  }
}

export function main(argv) {
  const options = parseOptions(argv);
  if (options.help) { console.log(usage); return 0; }
  const scripts = readJson(path.join(root, 'package.json')).scripts;
  inventory(scripts);
  const suites = select(options.group, options.only);
  const selected = options.studioZipOnly ? selectStudioZips(suites) : suites;
  const manualItems = options.group === 'windows' ? manual : [];
  const scope = options.studioZipOnly ? 'windows-studio-zip-only' : options.group;
  const limitation = 'Studio 仅验证独立 ZIP。未验证 Windows 目录及随 ZIP 生成试玩目录。';
  if (options.studioZipOnly) console.log(limitation);
  const runId = `${scope}-${new Date().toISOString().replaceAll(/[-:.]/g, '')}-${randomUUID().slice(0, 8)}`;
  const dir = path.join(root, 'docs/evidence/local/regression', runId);
  const env = options.list ? {} : environment();
  const rows = selected.map(suite => {
    const steps = commands(suite, scripts, options.inputs, dir);
    const problems = options.list ? [] : missing(suite, steps, options.inputs, env);
    return { ...suite, steps, resources: sharedResources(suite),
      status: problems.length ? 'blocked' : 'not-run', reason: problems.join('，') || undefined };
  });
  const blocked = rows.filter(row => row.status === 'blocked');
  if (options.list || options.check) {
    for (const row of rows) {
      const included = row.includes ? '（包含 ' + row.includes.join(', ') + '）' : '';
      const shared = row.resources.length ? '  共享 ' + row.resources.join(', ') : '';
      console.log(`${row.id}${included}  ${row.type}  ${row.reason ? '阻塞 ' + row.reason : row.needs.join(', ')}${shared}`);
    }
    for (const item of manualItems) console.log(`[待人工] ${item}`);
    console.log(`${rows.length} 个入口，${manualItems.length} 项待人工。${options.list ? '仅列出清单' : '预检阻塞 ' + blocked.length}，未执行测试。`);
    return blocked.length ? 2 : 0;
  }
  const parent = path.dirname(dir);
  fs.mkdirSync(parent, { recursive: true });
  fs.mkdirSync(dir);
  const summary = path.join(dir, 'summary.json');
  console.log(`本次报告 ${path.relative(root, summary)}`);
  const report = {
    schemaVersion: 1, runId, group: options.group, selection: options.only.length || options.studioZipOnly ? 'partial' : 'all',
    ...(options.studioZipOnly ? { studioZipOnly: true, limitation } : {}),
    reason: options.reason, environment: env, source: provenance(selected, options.inputs),
    startedAt: new Date().toISOString(), rows, manual: manualItems,
  };
  const persist = () => {
    report.result = summarize(rows, manualItems.length);
    const tmp = summary + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(report, (_k, value) => typeof value === 'string' ? redact(value) : value, 2) + '\n');
    fs.renameSync(tmp, summary);
  };
  persist();
  if (options.group === 'windows' && blocked.length) {
    console.error('Windows 预检未通过，未启动窗口。补齐条件或使用 --only 选择独立项。');
    for (const row of blocked) console.error(`${row.id}  ${redact(row.reason)}`);
  } else {
    runRows(rows, {
      bail: options.bail,
      run: row => {
        console.log(`[${rows.indexOf(row) + 1}/${rows.length}] ${row.id}`);
        return runSuite(row, row.steps, dir);
      },
      update: row => {
        persist();
        console.log(redact(`  ${row.id}  ${row.status}  ${row.reason || (row.cases ? row.cases.passed + ' 项通过' : '')}`));
      },
    });
  }
  report.finishedAt = new Date().toISOString();
  persist();
  console.log(report.result);
  if (options.studioZipOnly) console.log(limitation);
  if (options.only.length) console.log('以上仅覆盖选中入口及其前置检查。');
  console.log(`报告 ${path.relative(root, summary)}`);
  return report.result.exitCode;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try { process.exitCode = main(process.argv.slice(2)); }
  catch (error) { console.error(redact(error.message)); process.exitCode = 2; }
}

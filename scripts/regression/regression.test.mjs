import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { commands, inventory, missing, readJson, root, select, sharedResources, suites } from './suites.mjs';
import { analyze, redact, summarize } from './results.mjs';
import { parseOptions, runRows, runSuite } from './run.mjs';
import { localBrowser } from '../../integrations/game-pack-tests/help-browser.cjs';

const scripts = readJson(path.join(root, 'package.json')).scripts;
const tap = (passed, failed = 0, skipped = 0) => [
  `# tests ${passed + failed + skipped}`, '# suites 0', `# pass ${passed}`, `# fail ${failed}`,
  '# cancelled 0', `# skipped ${skipped}`, '# todo 0', '# duration_ms 1234',
].join('\r\n');
const suite = { id: 'test:fixture', type: 'tap', group: 'quick', needs: [] };
const temp = (t, parent = os.tmpdir()) => {
  const dir = fs.mkdtempSync(path.join(parent, 'mn-regression-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};

test('every root test has one inventory entry and adding, losing or duplicating scripts is visible', () => {
  inventory(scripts);
  assert.equal(scripts.test, 'node --test experiments/source-roundtrip/*.test.mjs');
  assert.throws(() => inventory({ ...scripts, 'test:lost': 'node --test missed.test.mjs' }), /未登记/);
  assert.throws(() => inventory({ ...scripts, 'test:manifest': undefined }), /未找到/);
  assert.throws(() => inventory(scripts, [...suites, suites[0]]), /重复登记/);
  assert.throws(() => inventory({ ...scripts, 'test:manifest': scripts.test }), /重复执行/);
  assert.throws(() => inventory({ ...scripts, 'test:manifest': 'node --test desktop/game-pack.test.cjs' }), /重复覆盖/);
  assert.throws(() => inventory({ ...scripts, 'test:manifest': 'node --test; exit 0' }), /无法直接启动/);
});

test('full contains quick once, including both repair paths and the saved preview without an npm alias', () => {
  const quick = select('quick', []).map(x => x.id);
  const full = select('full', []).map(x => x.id);
  assert.ok(quick.every(id => full.filter(other => other === id).length === 1));
  for (const id of ['test:game-pack', 'test:desktop', 'test:runtime-ai', 'test:runtime-restore', 'test:player-shell']) {
    assert.ok(quick.includes(id));
  }
  assert.ok(full.includes('scene-preview'));
  assert.ok(full.includes('test:maintenance'));
  assert.ok(full.includes('test:asset-volume'));
  assert.ok(!quick.includes('test:asset-volume'));
  assert.ok(full.includes('test:release-formats'));
  assert.ok(!quick.includes('test:release-formats'));
  assert.ok(!full.some(id => id.includes('native')));
  const [verify, ai] = select('windows', ['runtime-ai-native']);
  assert.equal(verify.id, 'player:verify');
  assert.equal(ai.id, 'test:runtime-ai-native');
  assert.deepEqual(commands(ai, scripts, { player:'local player' }, 'test'),
    [['node', 'integrations/runtime-ai-tests/native.mjs', '--fixture', 'local player']]);
  assert.ok(sharedResources(ai).includes('Electron'));
  for (const prereq of ['webgal-source', 'terre-source', 'export-service', 'pwsh']) {
    assert.ok(ai.needs.includes(prereq), prereq);
  }
  assert.deepEqual(select('full', ['documents', 'test:documents']).map(x => x.id), ['test:documents']);
  assert.equal(commands(select('quick', ['documents'])[0], scripts, {}, 'test').length, 2);
  assert.throws(() => select('quick', ['does-not-exist']), /未包含/);
});

test('arguments keep Unicode, percent, spaces and a hash in one token and include native prerequisites', () => {
  const opts = parseOptions(['windows', '--only', 'game-pack-native', '--player', '试用 90% #', '--studio', '工具']);
  assert.equal(opts.inputs.msi, path.resolve('试用 90% #') + '.msi');
  const plan = select(opts.group, opts.only);
  assert.deepEqual(plan.map(x => x.id), ['desktop:verify', 'player:verify', 'test:game-pack-native']);
  assert.ok(sharedResources(plan.at(-1)).includes('Electron'));
  const argv = commands(plan.at(-1), scripts, opts.inputs, 'test')[0];
  assert.deepEqual(argv.slice(-2), [opts.inputs.player, opts.inputs.studio]);
  assert.throws(() => parseOptions(['quick', '--only']), /需要参数/);
  assert.throws(() => parseOptions(['full', '--check', '--list']), /单独/);
});

test('handbook preflight honors the local browser override and never falls back from a broken explicit path', t => {
  const root = temp(t);
  const browser = { executablePath: () => process.execPath };
  const [layout] = select('windows', ['help-layout']);
  assert.ok(sharedResources(layout).includes('Chromium'));
  assert.deepEqual(commands(layout, scripts, {}, root), [['node', '--test', 'integrations/game-pack-tests/help-layout.cjs']]);
  assert.equal(localBrowser(browser, {}), process.execPath);
  assert.throws(() => localBrowser(browser, { MAKENOVEL_CHROMIUM: root }), /MAKENOVEL_CHROMIUM/);
  const file = path.join(root, 'Microsoft', 'Edge', 'Application', 'msedge.exe');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, 'fixture');
  assert.equal(localBrowser({ executablePath: () => '' }, { ProgramFiles: root }), file);
  assert.equal(localBrowser(browser, { MAKENOVEL_CHROMIUM: file }), file);
});

test('installer verifies the player once and window automation follows the selected verifier', () => {
  const plan = select('windows', []);
  assert.ok(!plan.some(s => s.id === 'player:verify'));
  assert.ok(plan.find(s => s.id === 'test:game-pack-native').after.includes('installer'));
  assert.ok(plan.find(s => s.id === 'test:studio-experience-native').after.includes('installer'));
  const production = select('windows',['studio-production-native']);
  assert.deepEqual(production.map(item => item.id), ['desktop:verify','player:verify','test:studio-production-native']);
  assert.deepEqual(commands(production.at(-1), scripts, { studio:'编辑器', player:'播放器' }, root)[0].slice(-3),
    ['编辑器','--production','播放器']);
  assert.ok(plan.find(s => s.id === 'test:studio-production-native').after.includes('installer'));
  const blank = select('windows', ['studio-blank-native']);
  assert.deepEqual(blank.map(s => s.id), ['desktop:verify', 'player:verify', 'test:studio-blank-native']);
  assert.deepEqual(commands(blank.at(-1), scripts, { studio: 'S', player: 'P' }, root)[0].slice(-3), ['S', '--blank', 'P']);
  assert.deepEqual(blank.at(-1).scenarios, ['blank']);
  assert.ok(plan.find(s => s.id === 'test:studio-blank-native').after.includes('installer'));
  const custom = select('windows', ['studio-custom-native']);
  assert.deepEqual(custom.map(s => s.id), ['desktop:verify', 'test:studio-custom-native']);
  assert.deepEqual(commands(custom.at(-1), scripts, { studio: 'S' }, root)[0].slice(-2), ['S', '--custom-engine']);
  assert.deepEqual(custom.at(-1).scenarios, ['custom-engine']);
  assert.ok(sharedResources(production.at(-1)).includes('localhost:' + (process.env.MAKENOVEL_TEST_PORT || '4897')));
  assert.ok(plan.find(s => s.id === 'test:player-progress-native').after.includes('installer'));
  assert.deepEqual(select('windows', ['player-progress-native']).map(s => s.id), ['player:verify', 'test:player-progress-native']);
  const [verify, calls] = select('windows', ['player-calls-native']);
  assert.equal(verify.id, 'player:verify');
  assert.deepEqual(commands(calls, scripts, { player: 'P 版本' }, root),
    [['node', 'integrations/game-pack-tests/progress-native.mjs', 'player', 'P 版本', '--export', '--calls']]);
  assert.ok(plan.find(s => s.id === calls.id).after.includes('installer'));
  assert.ok(sharedResources(calls).includes('Electron'));
  assert.ok(calls.needs.includes('export-service'));
  const favorites = select('windows', ['player-favorites-native']).at(-1);
  assert.deepEqual(commands(favorites, scripts, { player: 'P' }, root)[0].slice(-3), ['P', '--export', '--favorites']);
  assert.deepEqual(favorites.scenarios, ['favorites']);
  assert.notDeepEqual(production.at(-1).scenarios, plan.find(s => s.id === 'test:studio-experience-native').scenarios);
  assert.deepEqual(select('windows', ['player:verify']).map(s => s.id), ['player:verify']);
});

test('Windows dialogue coverage requires four distinct passing reports, including offline playback', t => {
  const scratch = path.join(root, '.scratch');
  fs.mkdirSync(scratch, { recursive: true });
  const parent = temp(t, scratch);
  const suite = { ...select('windows', ['runtime-ai-native']).at(-1), evidenceDir: path.basename(parent) };
  const cases = ['standalone-branch', 'standalone-dialogue', 'player-dialogue', 'player-story'];
  const record = (run, scenario, passed = true) => fs.writeFileSync(path.join(run, 'result.json'),
    JSON.stringify({ passed, scenario, errors: [], steps: ['started', 'finished'] }));
  const runs = cases.map((scenario, i) => {
    const run = path.join(parent, 'run-' + i);
    fs.mkdirSync(run);
    record(run, scenario);
    return run;
  });
  const log = runs.join('\r\n');
  const result = analyze(suite, log);
  assert.equal(result.checks, 8);
  assert.deepEqual(result.evidenceFiles, runs.map(run => path.relative(root, path.join(run, 'result.json'))));
  assert.throws(() => analyze(suite, runs[0]), /4 份/);
  assert.throws(() => analyze(suite, Array(4).fill(runs[0]).join('\n')), /4 份/);
  record(runs[3], cases[0]);
  assert.throws(() => analyze(suite, log), /player-story/);
  record(runs[3], cases[3], false);
  assert.throws(() => analyze(suite, log), /run-3/);
  const partial = runs.slice(0, 3);
  record(runs[2], cases[2], false);
  const row = runSuite(suite, [['node']], parent, () => ({ exitCode: 1, output: partial.join('\n') }));
  assert.equal(row.status, 'failed');
  assert.match(row.reason, /run-2/);
  assert.deepEqual(row.evidenceFiles, result.evidenceFiles.slice(0, 3));
});

test('save regression needs offline results from both the Player and an isolated standalone export', t => {
  const scratch = path.join(root, '.scratch');
  fs.mkdirSync(scratch, { recursive: true });
  const parent = temp(t, scratch);
  const suite = { ...select('windows', ['player-calls-native']).at(-1), evidenceDir: path.basename(parent) };
  const run = path.join(parent, 'run-calls');
  fs.mkdirSync(run);
  const record = (hosts, requests, scenario = 'calls') => fs.writeFileSync(path.join(run, 'result.json'),
    JSON.stringify({ passed: true, errors: [], steps: ['saved'], hosts, requests, scenario }));
  record(['player'], []);
  assert.throws(() => analyze(suite, run), /双播放器/);
  record(['player', 'standalone'], ['https://example.invalid']);
  assert.throws(() => analyze(suite, run), /双播放器/);
  record(['player', 'standalone'], [], 'progress');
  assert.throws(() => analyze(suite, run), /calls/);
  record(['player', 'standalone'], []);
  assert.equal(analyze(suite, run).checks, 1);
});

test('missing prerequisites and unmatchable globs are blockers even with a zero process exit', () => {
  const entry = { ...suite, needs: ['pwsh', 'studio'] };
  const problems = missing(entry, [['node', '--test', 'scripts/regression/missing/*.test.mjs']], {}, {});
  assert.ok(problems.some(x => x.includes('pwsh')));
  assert.ok(problems.some(x => x.includes('--studio')));
  assert.ok(problems.some(x => x.includes('未找到测试文件')));
  assert.throws(() => analyze(suite, tap(0)), /未发现测试/);
  assert.throws(() => analyze(suite, 'all done'), /完整 TAP/);
  assert.throws(() => analyze({ ...suite, type: 'verified' }, '{}'), /成功证据/);
});

test('multi-stage TAP requires both results, handles skipped cases and disallows double counting', () => {
  const docs = { id: 'test:documents', type: 'tap' };
  const both = tap(5) + '\n' + tap(7, 1, 2);
  assert.deepEqual(analyze(docs, both).cases, { total: 15, passed: 12, failed: 1, skipped: 2 });
  assert.throws(() => analyze(docs, tap(1)), /需要 2 份/);
  assert.throws(() => analyze(suite, both), /需要 1 份/);
  assert.equal(analyze({ type: 'jest' }, 'Tests:     3 skipped, 7 passed, 10 total').cases.skipped, 3);
  assert.equal(analyze({ type: 'vitest' }, '  Tests  34 passed (34)').cases.passed, 34);
});

test('a real failing child command returns nonzero, preserves the first log and stops its next step', t => {
  const dir = temp(t);
  const file = path.join(dir, 'fixture.test.mjs');
  fs.writeFileSync(file, "import test from 'node:test'; test('broken', () => { throw Error('controlled failure') });");
  const row = runSuite(suite, [['node', '--test', file], ['node', '--version']], dir);
  assert.equal(row.status, 'failed');
  assert.equal(row.exits.length, 1);
  assert.notEqual(row.exits[0], 0);
  assert.equal(row.cases.failed, 1);
  assert.match(fs.readFileSync(path.join(dir, row.log), 'utf8'), /controlled failure/);
  assert.equal(summarize([row]).exitCode, 1);
});

test('no tests and skipped cases cannot turn green when a script exits successfully', t => {
  const run = output => runSuite(suite, [['node']], temp(t), () => ({ output, exitCode: 0 }));
  assert.equal(run('No tests found').status, 'failed');
  assert.equal(run(tap(0)).status, 'failed');
  const skip = run(tap(3, 0, 1));
  assert.equal(skip.status, 'skipped');
  assert.equal(summarize([skip]).exitCode, 2);
  assert.equal(run(tap(2, 1)).status, 'failed');
});

test('dependent suites are blocked after failure, independent work can proceed and bail leaves tasks unrun', () => {
  const build = () => [{ id: 'a', status: 'failed' }, { id: 'b', after: ['a'], status: 'not-run' }, { id: 'c', status: 'not-run' }];
  const plan = build();
  const run = row => {
    assert.equal(row.id, 'c');
    return { status: 'passed' };
  };
  runRows(plan, { run, update() {} });
  assert.deepEqual(plan.map(x => x.status), ['failed', 'blocked', 'passed']);
  const stop = build();
  runRows(stop, { bail: true, run, update() {} });
  assert.deepEqual(stop.map(x => x.status), ['failed', 'not-run', 'not-run']);
});

test('manual evidence is separate from automated checks and case counts', () => {
  const result = summarize([{ status: 'passed', checks: 100 }], 6);
  assert.equal(result.status, 'manual-pending');
  assert.equal(result.cases.total, 0);
  assert.equal(result.suites.passed, 1);
  assert.equal(result.manualPending, 6);
  assert.equal(summarize([{ status: 'blocked' }]).exitCode, 2);
  assert.equal(summarize([]).exitCode, 2);
});

test('standalone smoke requires a profile and two loaded renderers, and pack verification requires a digest', t => {
  const dir = temp(t);
  const smoke = { type: 'standalone', id: 'standalone' };
  const output = 'Process smoke report: ' + dir;
  const runs = [{ rendererLoadedGame: true }, { rendererLoadedGame: true }];
  const save = data => fs.writeFileSync(path.join(dir, 'process-smoke.json'), JSON.stringify(data));
  save({ profileCreated: true, runs });
  assert.equal(analyze(smoke, output).checks, 2);
  save({ profileCreated: false, runs });
  assert.throws(() => analyze(smoke, output), /成功证据/);
  save({ profileCreated: true, runs: runs.slice(1) });
  assert.throws(() => analyze(smoke, output), /成功证据/);
  const pack = { type: 'pack', id: 'game:verify-pack' };
  assert.throws(() => analyze(pack, '{"fileCount":5}'), /成功证据/);
  const sha256 = '9'.repeat(64);
  assert.equal(analyze(pack, JSON.stringify({ fileCount: 5, sha256 })).packSha256, sha256);
});

test('local logs remove workspace paths and common credential formats', () => {
  const example = `${root} / sk-examplevalue / "apiKey": "sample123"\nAuthorization: Bearer sample456`;
  const cleaned = redact(example);
  assert.match(cleaned, /<repo>/);
  assert.doesNotMatch(cleaned, /sample123|sample456|sk-examplevalue/);
});

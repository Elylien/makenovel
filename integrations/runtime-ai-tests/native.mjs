import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { startMockProvider, MOCK_CASES, MOCK_MODEL, MOCK_KEY } from '../runtime-ai-demo/mock-provider.mjs';
import { generateRuntimeAiDemo, generateDialogueDemo, generateOrbitStory } from '../runtime-ai-demo/generate.mjs';
import { writePack } from '../game-manifest/pack-writer.mjs';
import { exportTestGame } from '../game-pack-tests/export-fixture.mjs';

import { cases } from './ferry-cases.mjs';
import { score } from './evaluate.mjs';

const require = createRequire(import.meta.url);
const repo = fileURLToPath(new URL('../../', import.meta.url));
const root = path.join(repo, '.scratch/runtime-ai-native');

// Exercise the normal standalone export too. The fixed demo and a new player
// profile prevent either the project or an existing save from being modified.
async function exportFixture(dialogue = false) {
  await fs.mkdir(root, { recursive: true });
  const source = path.join(await fs.mkdtemp(path.join(root, 'fixture-')), 'demo');
  if (dialogue) await generateDialogueDemo(source);
  else await generateRuntimeAiDemo(source);
  const output = await exportTestGame(source, 'MakeNovel AI regression');
  return { source, output };
}

// With no injected local adapter, run the deterministic failure and timing
// suite. Real inference is opt-in and limited to the frozen synthetic cases.
export async function checkAiGame(game, adapter, { dialogue = false, packFile, story = false } = {}) {
  if (adapter && !/^http:\/\/127\.0\.0\.1:\d+\/v1\/chat\/completions$/.test(adapter.endpoint)) {
    throw new Error('The evaluation adapter must be local.');
  }
  const { _electron } = require(process.env.MAKENOVEL_PLAYWRIGHT_CORE || 'playwright-core');
  const pack = path.resolve(game);
  const executablePath = path.join(pack, packFile ? 'MakeNovel Player.exe' : 'WebGAL.exe');
  await fs.access(executablePath);
  await fs.mkdir(root, { recursive: true });
  const dir = await fs.mkdtemp(path.join(root, 'run-'));
  console.log(dir);
  const data = path.join(dir, 'profile');
  const scenario = (packFile ? 'player-' : 'standalone-') + (story ? 'story' : dialogue ? 'dialogue' : 'branch');
  const saveReport = report => fs.writeFile(path.join(dir, 'result.json'), JSON.stringify(report, null, 2) + '\n', 'utf8');
  const folders = { APPDATA: path.join(dir, 'roaming'), LOCALAPPDATA: path.join(dir, 'local') };
  const topicResponses = [];
  const mock = adapter ?? await startMockProvider({ delayMs: 7000, topicResponses });
  const key = adapter?.apiKey ?? MOCK_KEY;
  const model = adapter?.model ?? MOCK_MODEL;
  const errors = [], rows = [];
  const external = [];
  const steps = [];
  let app;
  let page;
  const events = async () => adapter ? adapter.counts() : (await fetch(mock.origin + '/events')).json();
  const mark = name => { steps.push(name); console.log(name); };
  const snapshot = async name => page.screenshot({ path: path.join(dir, name + '.png'), scale: 'css', timeout: 10000 });
  async function until(predicate, message) {
    for (let attempt = 0; attempt < 300; attempt++) {
      if (await predicate()) return;
      await delay(100);
    }
    throw new Error(message);
  }

  const titleStart = () => page.getByText(/^(开始游戏|Start(?: Game)?)$/i).first();
  const panel = () => page.getByRole('region', { name: packFile ? '离线选择' : '自由表达分支' });
  const input = () => panel().getByRole('textbox', { name: '自由表达' });
  const status = () => panel().getByRole('status');
  const submit = () => panel().getByRole('button', { name: '提交自由表达', exact: true });
  const playingText = () => page.locator('#textBoxMain > div:last-child span[class*="_zhanwei_"]').evaluateAll(spans =>
    spans.map(span => span.firstChild?.textContent ?? '').join(''));
  const sayVisible = async text => (await playingText()).includes(text);

  const slot = (mode, index) => page.locator('[id^="' + mode + '_content_page_"] > [class*="_Save_Load_content_element_"]').nth(index - 1);
  const checkMarker = async text => {
    await until(() => sayVisible(text), 'Dialogue marker missing: ' + text);
    assert.equal(await panel().count(), 0);
  };
  async function advanceUntil(isVisible) {
    for (let attempt = 0; attempt < 4 && !(await isVisible()); attempt++) {
      await page.keyboard.press('Space');
      await page.waitForTimeout(400);
    }
    assert.equal(await isVisible(), true, 'Could not reach target dialogue or panel.');
  }

  async function launch() {
    const env = { ...process.env, ...folders };
    for (const key of Object.keys(env)) if (/^(ELECTRON_RUN_AS_NODE|NODE_OPTIONS|NODE_PATH|MAKENOVEL_.+)$/i.test(key)) delete env[key];
    app = await _electron.launch({ executablePath, args: ['--user-data-dir=' + data, '--proxy-server=http://127.0.0.1:9', ...(packFile ? [path.resolve(packFile)] : [])],
      cwd: pack, env, timeout: 35000 });
    const main = await app.firstWindow();
    page = packFile ? app.windows().find(w => w !== main) || await app.waitForEvent('window', { timeout: 18000 }) : main;
    if (dialogue || story) await (await app.browserWindow(page)).evaluate(win => { win.unmaximize(); win.setContentSize(1280,720); });
    page.setDefaultTimeout(10000);
    page.on('pageerror', error => errors.push(error.name));
    page.on('request', request => {
      if (/^https?:/.test(request.url()) && request.url() !== mock.endpoint) external.push(new URL(request.url()).origin);
    });
    await page.waitForURL(url => url.protocol === (packFile ? 'mnplay:' : 'file:'));
    const gate = page.getByText(/PRESS THE SCREEN TO START|点击屏幕开始/i).first();
    const first = titleStart().or(gate);
    await first.first().waitFor({ state: 'visible' });
    if (await gate.isVisible()) await gate.click();
    const chinese = page.getByText('简体中文', {exact:true}).first();
    if (await chinese.isVisible()) await chinese.click();
    await titleStart().waitFor({ state: 'visible' });
    const actualProfile = await app.evaluate(({app}) => app.getPath('userData'));
    assert.equal(path.resolve(actualProfile).toLowerCase(), path.resolve(data).toLowerCase());
  }

  async function openMenu(mode) {
    const name = mode === 'Save' ? /^(存档|Save)$/i : /^(读档|Load)$/i;
    const trigger = page.getByText(name).filter({ visible:true }).last();
    await trigger.click();
    await page.locator('[id^="' + mode + '_content_page_"]').waitFor();
  }

  async function save(index, text, blocked = false) {
    await openMenu('Save');
    await slot('Save', index).click();
    if (blocked) {
      await page.getByText(/请先完成自由表达分支/).waitFor();
      assert.doesNotMatch(await slot('Save', index).innerText(), /【渡口】|【挂灯】|【归家】/);
    } else {
      await slot('Save', index).getByText(new RegExp(text)).first().waitFor({ state:'visible' });
    }
    await page.mouse.click(80, 80, { button:'right' });
    await page.locator('[id^="Save_content_page_"]').waitFor({ state:'hidden' });
  }

  async function load(index, text, fromTitle = false) {
    if (fromTitle) {
      await page.getByText(/^(读取存档|Load(?: Game)?)$/i).filter({visible:true}).first().click();
      await page.locator('[id^="Load_content_page_"]').waitFor();
    } else await openMenu('Load');
    const savedText = slot('Load', index).getByText(new RegExp(text)).first();
    await savedText.waitFor({ state: 'visible' });
    await slot('Load', index).click();
    await page.locator('[id^="Load_content_page_"]').waitFor({ state:'hidden' });
    await checkMarker(text);
  }

  async function reachBranch() {
    await advanceUntil(() => sayVisible('你愿意留下帮我挂灯吗'));
    await advanceUntil(() => panel().isVisible());
    assert.equal(await panel().getByRole('button', { name:'去档案室找旧图' }).isDisabled(), true);
  }

  async function enterSettings() {
    const before = (await events()).counts.connection;
    await panel().getByText('AI 连接设置', {exact:true}).click();
    await panel().getByLabel('服务地址').fill(mock.endpoint);
    await panel().getByLabel('模型', {exact:true}).fill(model);
    await panel().getByLabel('API 密钥').fill(key);
    await panel().getByRole('button', { name:'测试连接' }).click();
    await until(async () => /连接测试通过/.test(await status().innerText()), 'Connection test did not succeed.');
    await panel().getByRole('button', { name:'使用此连接' }).click();
    await panel().getByText('AI 连接设置', {exact:true}).click();
    assert.equal((await events()).counts.connection, before + 1);
  }

  async function caseStatus(scenario, message, counts = { review:1, route:1 }) {
    const before = (await events()).counts;
    await input().fill(MOCK_CASES[scenario]);
    await submit().click();
    await until(async () => message.test(await status().innerText()), 'Missing status: ' + scenario + ' ' + await status().innerText());
    assert.equal(await input().inputValue(), MOCK_CASES[scenario]);
    const after = (await events()).counts;
    assert.equal(after.review, before.review + counts.review);
    assert.equal(after.route, before.route + counts.route);
    mark(scenario);
  }

  async function delayedRequest() {
    const before = await events();
    await input().fill(MOCK_CASES.delayed);
    await submit().click();
    assert.equal(await submit().isDisabled(), true);
    await until(async () => (await events()).events.some(ev => ev.sequence > (before.events.at(-1)?.sequence ?? 0) &&
      ev.scenario === 'delayed' && ev.phase === 'route' && ev.status === 'pending'), 'Delayed route request was not held.');
    const current = await events();
    assert.equal(current.counts.review, before.counts.review + 1);
    assert.equal(current.counts.route, before.counts.route + 1);
    return current.events.at(-1).sequence;
  }

  async function ensureCanceled(sequence) {
    await until(async () => (await events()).events.some(ev => ev.sequence === sequence && ev.status === 'canceled'),
      'Fixture did not observe request cancellation.');
  }


  async function testLocalCases() {
    for (const { id, input: utterance, expected } of cases) {
      if (rows.length) {
        await load(1, '【渡口】');
        await reachBranch();
      }
      const before = (await events()).counts;
      await input().fill(utterance);
      const start = performance.now();
      await submit().click();
      const traceLink = panel().getByText('分支调试', { exact: true });
      await traceLink.waitFor({ timeout: 32000 });
      await panel().getByRole('button', { name: '取消请求' }).waitFor({ state: 'hidden', timeout: 32000 });
      const durationMs = Math.round(performance.now() - start);
      await traceLink.click();
      const text = await panel().getByLabel('分支请求记录').innerText();
      assert(!text.includes(key));
      const trace = JSON.parse(text);
      assert.equal(trace[0].step, 'review');
      assert.equal(trace.length, trace[0].outcome === 'allow' ? 2 : 1);
      if (trace[1]) {
        const data = JSON.parse(trace[1].messages[1].content);
        assert.deepEqual(data.candidates.map(c => c.id), ['accept', 'decline']);
      }
      const steps = trace.map(({ step, outcome, durationMs, usage }) => ({ step, outcome, durationMs, usage }));
      const actual = trace.at(-1).outcome.replace(/^matched:/, '');
      await traceLink.click();
      const choices = new Map([['accept', ['留下来挂灯', '【挂灯】']], ['decline', ['先回家', '【归家】']]]);
      const after = (await events()).counts;
      assert.equal(after.review, before.review + 1);
      assert.equal(after.route, before.route + steps.length - 1);
      let reached = 'exit';
      if (choices.has(actual)) {
        const [label, marker] = choices.get(actual);
        assert.equal(await submit().count(), 0);
        const confirm = panel().getByRole('button', { name: '进入「' + label + '」' });
        await confirm.waitFor();
        if (!rows.some(r => r.reached === actual)) await snapshot('confirm-' + actual);
        await confirm.click();
        await checkMarker(marker);
        reached = actual;
      } else {
        assert.equal(await panel().getByRole('button', { name: /^进入「/ }).count(), 0);
        assert.equal(await input().inputValue(), utterance);
        await panel().getByRole('button', { name: '先告辞', exact: true }).click();
        await checkMarker('【告辞】');
      }
      assert.deepEqual((await events()).counts, after);
      rows.push({ id, run: 1, actual, expected, reached, durationMs, steps });
      console.log(id, actual, reached, durationMs);
    }
    // Finish on a known stable line via a fixed choice regardless of model quality.
    await load(1, '【渡口】');
    await reachBranch();
    await panel().getByRole('button', { name: '留下来挂灯', exact: true }).click();
    await checkMarker('【挂灯】');
    mark('all-frozen-cases-checked-in-native-game');
  }

  async function testMockCases() {
    await caseStatus('ambiguous', /没有听清/);
    await snapshot('clarification');
    await caseStatus('unmatched', /没有与表达匹配/);
    await caseStatus('rejected', /未通过互动范围/, { review:1, route:0 });
    await snapshot('rejected');
    await caseStatus('locked', /不符合分支协议/);
    assert.deepEqual((await events()).events.at(-1).candidateIds, ['accept','decline']);
    await caseStatus('invalid', /不符合分支协议/);
    await caseStatus('malformed', /不符合分支协议/);
    await caseStatus('transport', /HTTP 503/);

    await input().fill(MOCK_CASES.timeout);
    await submit().click();
    await until(async () => (await events()).events.some(ev => ev.scenario === 'timeout' && ev.phase === 'route' && ev.status === 'pending'),
      'Timeout route request was not held.');
    await save(3, '', true);
    mark('unresolved-save-rejected');
    await panel().getByText(/AI 请求超时/).waitFor({timeout:30000});
    assert.equal(await input().inputValue(), MOCK_CASES.timeout);
    mark('shared-request-timeout');

    const canceled = await delayedRequest();
    await panel().getByRole('button', { name:'取消请求' }).click();
    assert.match(await status().innerText(), /已取消/);
    assert.equal(await input().inputValue(), MOCK_CASES.delayed);
    await ensureCanceled(canceled);
    await snapshot('cancelled');
    mark('duplicate-submit-guard-and-cancel');

    const superseded = await delayedRequest();
    await load(1, '【渡口】');
    await ensureCanceled(superseded);
    await page.waitForTimeout(350);
    await checkMarker('【渡口】');
    assert.equal(await sayVisible('【挂灯】'), false);
    mark('restore-canceled-older-reply');

    await reachBranch();
    await input().fill(MOCK_CASES.decline);
    await submit().click();
    const decline = panel().getByRole('button', { name:'进入「先回家」' });
    await decline.waitFor();
    const proposed = (await events()).counts;
    assert.equal(await submit().count(), 0);
    await snapshot('proposed');
    await panel().getByRole('button', { name:'修改表达', exact:true }).click();
    await decline.waitFor({ state:'hidden' });
    assert.equal(await input().inputValue(), MOCK_CASES.decline);
    assert.deepEqual((await events()).counts, proposed);
    await submit().click();
    await decline.waitFor();
    const resubmitted = (await events()).counts;
    await decline.click();
    await checkMarker('【归家】');
    assert.deepEqual((await events()).counts, resubmitted);
    mark('ordinary-ai-route-review-edit-and-confirm');

    await load(1, '【渡口】');
    await reachBranch();
    assert.equal(await panel().getByText('分支调试', {exact:true}).count(), 0);
    await input().fill(MOCK_CASES.accept);
    await submit().click();
    const confirm = panel().getByRole('button', { name:'进入「留下来挂灯」' });
    await confirm.waitFor();
    await panel().getByText('分支调试', {exact:true}).click();
    const debugText = await panel().getByLabel('分支请求记录').innerText();
    const trace = JSON.parse(debugText);
    assert.deepEqual(trace.map(({outcome})=>outcome), ['allow','matched:accept']);
    assert.ok(!debugText.includes(MOCK_KEY));
    await snapshot('debug-result');
    await confirm.click();
    await checkMarker('【挂灯】');
    mark('matched-route-with-debug-confirmation');

  }

  async function testBranch() {
    await titleStart().click();
    await checkMarker('【渡口】');
    await save(1, '【渡口】');
    mark('saved-before-branch');
    await reachBranch();
    await snapshot('fixed-options');
    assert.deepEqual((await events()).counts, { connection:0, review:0, route:0 });
    await panel().getByRole('button', { name:'先回家', exact:true }).click();
    await checkMarker('【归家】');
    assert.deepEqual((await events()).counts, { connection:0, review:0, route:0 });
    mark('offline-fixed-branch');

    await load(1, '【渡口】');
    await reachBranch();
    await enterSettings();
    mark('connection-test-and-opt-in');
    await input().fill('');
    await submit().click();
    assert.match(await status().innerText(), /请输入/);
    assert.equal((await events()).counts.review, 0);
    if (adapter) await testLocalCases();
    else await testMockCases();

    await save(2, '【挂灯】');
    const beforeRestart = await events();
    await app.close();
    app = undefined;
    await launch();
    await load(2, '【挂灯】', true);
    assert.deepEqual((await events()).counts, beforeRestart.counts);
    mark('accepted-branch-restored-without-network');
    await snapshot('restored-branch');
    await load(1, '【渡口】');
    await reachBranch();
    await panel().getByText('AI 连接设置', {exact:true}).click();
    assert.equal(await panel().getByLabel('API 密钥').inputValue(), '');
    mark('connection-secret-cleared-on-restart');
    await panel().getByRole('button', {name:'先告辞',exact:true}).click();
    await checkMarker('【告辞】');
    mark('fixed-only-exit');
  }

  try {
    console.log('Screenshots and isolated profile:', dir);
    await Promise.all(Object.values(folders).map(folder => fs.mkdir(folder)));
    await launch();
    if (dialogue || story) {
      const test = story ? (await import('./story-native.mjs')).testStory : (await import('./dialogue-native.mjs')).testDialogue;
      await test({
        offline: !!packFile, page: () => page, titleStart, panel, advanceUntil, sayVisible, checkMarker, snapshot,
        save, load, mark, events, input, status, submit, enterSettings, caseStatus, ensureCanceled, until, topicResponses,
        restart: async () => { await app.close(); app = undefined; await launch(); },
      });
    } else await testBranch();
    assert.deepEqual(errors, []);
    assert.deepEqual(external, []);
    const result = { passed: true, scenario, model, steps, errors, counts: (await events()).counts, rows, summary: rows.length ? score(rows) : undefined };
    await saveReport(result);
    console.log(JSON.stringify({ model, counts: result.counts, summary: result.summary }));
    return result;
  } catch (error) {
    // An exception message can include request data. Keep only the phase and error category here.
    await saveReport({ passed: false, scenario, steps, errors: [...errors, error.name || 'Error'] })
      .catch(() => console.error('Failed to write the window test report.'));
    if (page && !adapter) await snapshot('failure').catch(() => {});
    // A still-open choice deliberately prevents closing the game without consent.
    if (app) await app.evaluate(({ app: game }) => game.exit(1)).catch(() => {});
    throw error;
  } finally {
    try { if (app) await app.close(); }
    finally {
      if (!adapter) await new Promise((resolve, reject) => mock.server.close(error => error ? reject(error) : resolve()));
    }
  }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const [mode, target, file, ...extra] = process.argv.slice(2);
  if (extra.length) throw new Error('Unexpected arguments.');
  if (mode === '--fixture' && !file) {
    await checkAiGame((await exportFixture()).output);
    const { source, output } = await exportFixture(true);
    await checkAiGame(output, undefined, { dialogue: true });
    if (target) {
      const packFile = path.join(path.dirname(source), '环轨观测站.mnpkg');
      await writePack({ gameRoot: source, output: packFile });
      await checkAiGame(target, undefined, { dialogue: true, packFile });
      const original = path.join(path.dirname(source), 'author');
      const migrated = path.join(path.dirname(source), 'transfer', '改名后的作品');
      const movedPack = path.join(path.dirname(source), '第八次日出.mnpkg');
      const { manifestHash } = await generateOrbitStory(original);
      await fs.cp(original, migrated, { recursive: true, force: false, errorOnExist: true });
      await writePack({ gameRoot: migrated, output: movedPack, expectedHash: manifestHash });
      await checkAiGame(target, undefined, { story: true, packFile: movedPack });
    }
  } else if (mode === '--dialogue' && target) {
    await checkAiGame(target, undefined, { dialogue: true, packFile: file });
  } else if (mode === '--story' && target) {
    await checkAiGame(target, undefined, { story: true, packFile: file });
  } else if (mode && !target) await checkAiGame(mode);
  else throw new Error('Expected --fixture [Player], --dialogue or --story <game|Player> [book.mnpkg], or an exported branch demo.');
}

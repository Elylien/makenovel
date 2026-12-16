'use strict';
const test = require('node:test');
const { localBrowser } = require('./help-browser.cjs');
// Browser-only acceptance of the bundled handbook. No service or OS clipboard.
const { chromium } = require(process.env.MAKENOVEL_PLAYWRIGHT_CORE || 'playwright-core');
const { createHandbook } = require('../../desktop/help/content.js');
const { pathToFileURL } = require('node:url');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const source = pathToFileURL(path.resolve(__dirname, '../../desktop/help/index.html')).href;
const base = path.resolve(__dirname, '../../docs/evidence/local/help-at41');
fs.mkdirSync(base, { recursive: true });
const folder = fs.mkdtempSync(path.join(base, 'run-'));
const dimensions = [
  [320, 360],
  [480, 420],
  [640, 400],
  [1000, 680],
  [1070, 780],
  [1260, 760],
];
const rounds = [];
const captureSource = () =>
  Object.fromEntries(
    fs.readdirSync(path.resolve(__dirname, '../../desktop/help')).map((file) => [
      file,
      createHash('sha256')
        .update(fs.readFileSync(path.resolve(__dirname, '../../desktop/help', file)))
        .digest('hex'),
    ])
  );
const digests = captureSource();
const executablePath = localBrowser(chromium);

async function run() {
  console.log('screenshots', folder);
  const browser = await chromium.launch({ executablePath, headless: true });
  try {
    const context = await browser.newContext({
      offline: true,
      viewport: { width: 1280, height: 850 },
      colorScheme: 'light',
    });
    await context.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
      document.execCommand = (command) => {
        if (command === 'copy') window.__copy = document.querySelector('textarea.clipboard')?.value;
        return command === 'copy';
      };
    });
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    const network = [],
      errors = [],
      overflow = [];
    page.on('request', (req) => {
      if (!req.url().startsWith('file:')) network.push(req.url());
    });
    page.on('pageerror', (e) => {
      console.log('page error', e.message);
      errors.push(e.message);
    });
    page.on('console', (msg) => {
      if (msg.type() === 'error') console.log('console', msg.text());
    });
    const shot = async (name) => page.screenshot({ path: path.join(folder, name + '.png') });
    const resize = (width, height) => page.setViewportSize({ width, height });
    const open = async (host, id = 'home', theme = 'system') => {
      await page.goto(source + '?host=' + host + '&topic=' + encodeURIComponent(id) + '&theme=' + theme);
      await page.locator('#reading h1').waitFor();
    };
    const topic = async (id) =>
      page.evaluate((value) => dispatchEvent(new CustomEvent('makenovel:topic', { detail: value })), id);
    const heading = () => page.locator('#reading h1').innerText();
    const result = () => page.locator('.result').first().getAttribute('data-topic');
    await open('studio');
    await shot('studio-home');
    assert.equal(await page.locator('.task').count(), 5);
    await page.evaluate(() => {
      const input = document.getElementById('query');
      input.focus();
      input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
      input.value = '发给朋友';
      input.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true }));
      input.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Enter', isComposing: true }));
    });
    assert.equal(await page.locator('.results').count(), 0);
    await page.evaluate(() =>
      document
        .getElementById('query')
        .dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
    );
    assert.equal(await result(), 'delivery');
    await page.click('#clear');
    await page.locator('.home').waitFor();
    await page.keyboard.press('Control+k');
    await page.keyboard.type('EPERM');
    assert.equal(await result(), 'troubleshooting');
    await page.keyboard.press('Enter');
    await page.locator('.article').waitFor();
    await page.goBack();
    assert.equal(await result(), 'troubleshooting');
    await page.goForward();
    assert.match(await heading(), /排查/);
    await page.keyboard.press('Alt+ArrowLeft');
    await page.locator('.results').waitFor();
    await page.keyboard.press('Escape');
    await page.locator('.home').waitFor();
    for (const [value, match] of [
      ['路线测试', 'routes'],
      ['预览恢复', 'assets'],
      ['发布作品', 'delivery'],
      ['发给朋友', 'delivery'],
      ['存档没了', 'saves'],
      ['Ctrl + Shift + F', 'shortcuts'],
    ]) {
      await page.fill('#query', value);
      assert.equal(await result(), match);
      assert.ok(!page.url().includes(encodeURIComponent(value)));
    }
    await page.fill('#query', '存档没了');
    await shot('studio-search');
    await page.locator('.result').first().click();
    await page.locator('.outline [data-section="related"]').click();
    assert.match(page.url(), /saves\/related$/);
    await page.click('#back');
    await page.waitForFunction(() => location.hash === '#saves');
    await page.click('.copy');
    assert.match(await page.locator('#status').innerText(), /复制/);
    assert.match(await page.evaluate(() => window.__copy), /MakeNovel Studio.*[\s\S]+导出完整备份/);
    await page.evaluate(() => dispatchEvent(new CustomEvent('makenovel:theme', { detail: 'dark' })));
    assert.equal(await page.locator('#theme').inputValue(), 'dark');
    await topic('delivery');
    await shot('delivery-dark');
    await page.fill('#query', '<img src=x onerror="alert(1)">');
    assert.equal(await page.locator('.results img').count(), 0);
    assert.match(await page.locator('.results').innerText(), /没有找到/);
    await resize(900, 650);
    await open('studio');
    await shot('studio-mid');
    await resize(1070, 780);
    await open('studio');
    await shot('default-home');
    await open('studio', 'getting-started', 'dark');
    await shot('default-article');
    await page.evaluate(() => {
      document.getElementById('reading').scrollTop = 175;
    });
    await topic('getting-started');
    assert.equal(await page.evaluate(() => document.getElementById('reading').scrollTop), 175);
    await topic('delivery');
    await page.goBack();
    assert.equal(await page.evaluate(() => document.getElementById('reading').scrollTop), 175);
    await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
    await shot('high-contrast');
    await page.emulateMedia({ forcedColors: 'none', reducedMotion: 'no-preference' });
    await resize(640, 480);
    await open('player', 'home', 'dark');
    await shot('player-home');
    await page.click('#menu');
    await page.locator('#directory [data-topic="exit-save"]').click();
    await shot('player-save');
    assert.equal(await page.locator('#directory').isVisible(), false);
    await page.click('#menu');
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'menu');
    await page.selectOption('.jump', 'related');
    await page.waitForFunction(() => location.hash.includes('related'));
    await resize(360, 540);
    await open('standalone', 'home', 'light');
    await shot('small');
    await open('player', 'library', 'light');
    assert.match(await page.locator('.notice').innerText(), /没有/);
    for (const host of ['studio', 'player', 'standalone']) {
      const book = createHandbook(host);
      for (const [width, height] of dimensions) {
        await resize(width, height);
        await open(host);
        for (const item of [{ id: 'home' }, ...book.topics]) {
          await topic(item.id);
          const actual = await page.evaluate(() => ({
            title: document.querySelector('main h1').textContent,
            overflow: [
              document.documentElement,
              document.querySelector('.bar'),
              document.querySelector('main'),
              document.querySelector('#directory'),
            ]
              .map((el) => el.scrollWidth - el.clientWidth)
              .filter((delta) => delta > 1),
          }));
          if (item.title) assert.equal(actual.title, item.title);
          if (actual.overflow.length) overflow.push({ host, width, id: item.id, overflow: actual.overflow });
          rounds.push({ host, width, height, topic: item.id });
        }
      }
    }
    await resize(1150, 680);
    await page.route('**/search.js', (route) => route.abort());
    await open('studio', 'delivery');
    assert.equal(await heading(), '发布作品');
    assert.equal(await page.locator('#query').isDisabled(), true);
    await shot('search-disabled');
    await page.locator('#chapters [data-topic="recovery"]').click();
    assert.match(await heading(), /草稿/);
    console.log({ network, errors, overflow: overflow.slice(0, 5), totalOverflows: overflow.length });
    assert.equal(overflow.length, 0);
    assert.equal(errors.length, 0);
    assert.equal(network.length, 0);
    assert.deepEqual(captureSource(), digests);
    const summary = {
      status: 'passed',
      at: new Date().toISOString(),
      browser: 'Chromium ' + browser.version(),
      version: createHandbook('studio').version,
      mode: 'file: static local handbook, offline headless Playwright',
      digests,
      dimensions,
      coverage: [
        'Host-filtered directory and content',
        'History back, forward, scroll restoration',
        'Host topic and theme events',
        'Queries by Chinese aliases, keyboard shortcuts and error codes',
        'Composition event handling (synthetic)',
        'Search index intentionally blocked, directory still works',
        'Narrow drawer and Escape focus return',
        'Forced colors and reduced motion screenshot',
        'Clipboard fallback text (intercepted, no OS clipboard write)',
      ],
      exclusions: ['No Electron app, real IME, desktop packaging, OS clipboard, game or private data opened'],
      count: rounds.length,
      errors,
      network,
      overflow,
      rounds,
    };
    fs.writeFileSync(path.join(folder, 'summary.json'), JSON.stringify(summary, null, 2) + '\n', {
      flag: 'wx',
    });
    console.log('passed', summary.count, summary.browser);
  } finally {
    await browser.close();
  }
}
test('handbook remains usable offline in all three hosts and six viewport sizes', run);

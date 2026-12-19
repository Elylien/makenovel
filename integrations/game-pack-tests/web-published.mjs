// Run a real Studio web export under a subpath, outside the temporary preview.
// Serve only the captured fixture bytes, never the developer's project tree.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { stageText } from './stage-text.mjs';
import { savedLineDigest, waitForSavedLine } from './browser-state.mjs';
import { localBrowser } from './help-browser.cjs';
import { snapshot, sameHashes } from '../../desktop/deliver-export.cjs';

const types = { html: 'text/html', css: 'text/css', js: 'text/javascript', mp3: 'audio/mpeg', ico: 'image/x-icon',
  png: 'image/png', webp: 'image/webp', ttf: 'font/ttf', txt: 'text/plain', json: 'application/json' };
const prefix = '/template-preview/' + encodeURIComponent('练习 #100% %20') + '/';
const note = 'game/练习插画说明.txt';

async function serve(files, errors) {
  const requests = [];
  const options = { gzip: true, corrupt: false };
  let origin;
  const server = createServer((req, res) => {
    if ('http://' + req.headers.host !== origin || !['GET', 'HEAD'].includes(req.method) ||
        !['same-origin', 'none', undefined].includes(req.headers['sec-fetch-site'])) {
      res.writeHead(403).end();
      return;
    }
    try {
      const url = new URL(req.url, origin);
      if (url.origin !== origin || !url.pathname.startsWith(prefix)) throw new Error('Outside web export: ' + url.pathname);
      const key = decodeURIComponent(url.pathname.slice(prefix.length)) || 'index.html';
      const gzip = options.gzip && files.has(key + '.gz') && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
      let data = files.get(gzip ? key + '.gz' : key);
      if (!data) throw new Error('Missing web asset: ' + key);
      const corrupt = options.corrupt && key === note;
      if (corrupt) {
        data = Buffer.from(data);
        data[data.length - 1] ^= 1;
      }
      requests.push({ key, gzip, corrupt });
      const type = types[path.extname(key).slice(1)] || 'application/octet-stream';
      res.writeHead(200, { 'Content-Type': type, 'Content-Length': data.length, 'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff', ...(gzip ? { 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' } : {}) });
      res.end(req.method === 'HEAD' ? undefined : data);
    } catch (error) {
      errors.push(error.message);
      res.writeHead(404).end();
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  origin = 'http://127.0.0.1:' + server.address().port;
  return { requests, origin, options, close() { server.close(); server.closeAllConnections(); } };
}

export async function checkPublishedWeb({ directory, folder }) {
  const { chromium } = createRequire(import.meta.url)(process.env.MAKENOVEL_PLAYWRIGHT_CORE || 'playwright-core');
  const executablePath = localBrowser(chromium);
  const inventory = await snapshot(directory);
  const files = new Map();
  for (const key of Object.keys(inventory)) files.set(key, await readFile(path.join(directory, key)));
  const errors = [];
  const { requests, origin, options, close } = await serve(files, errors);
  const first = '第一句对白', second = '第二句对白';
  let context, page, launches = 0;
  const saved = () => Promise.all(['-saves-fast', '-saves0'].map(suffix => savedLineDigest(page, suffix)));
  async function open(entry = 'index.html') {
    context = await chromium.launchPersistentContext(folder('web-player'), { executablePath, headless: true,
      locale: 'zh-CN', viewport: { width: 1280, height: 720 }, args: ['--mute-audio', '--proxy-server=http://127.0.0.1:9'] });
    launches++;
    page = context.pages()[0] ?? await context.newPage();
    page.setDefaultTimeout(20000);
    page.on('pageerror', e => errors.push(e.message));
    page.on('websocket', socket => errors.push(socket.url()));
    page.on('request', request => {
      if (/^https?:/.test(request.url()) && new URL(request.url()).origin !== origin) errors.push(request.url());
    });
    await page.goto(origin + prefix + entry);
    assert.deepEqual(await page.evaluate(() => [isSecureContext, typeof window.require, typeof window.makenovelDesktop,
      !!window.__makenovelCapabilities?.temporaryPreview]), [true, 'undefined', 'undefined', false]);
    await page.locator('.html-body__title-enter').click();
  }
  const button = name => page.getByRole('button', { name, exact: true });
  const resume = () => button(/^(继续游戏|Continue)$/i);
  const next = async target => {
    for (let i = 0; i < 4; i++) {
      await page.locator('#FullScreenClick').click({ position: { x: 210, y: 190 } });
      if (await target.waitFor({ timeout: 750 }).then(() => true, () => false)) return;
    }
    await target.waitFor();
  };
  async function end(option, ending) {
    const choice = page.locator('#chooseContainer').getByText(option, { exact: true }).first();
    await next(choice);
    await choice.click();
    await stageText(page, ending).waitFor();
    await waitForSavedLine(page, '-saves-fast', ending);
    await page.screenshot({ path: folder('web-' + ending + '.png') });
    await context.close();
  }
  try {
    // Even an address that looks exactly like a preview session is a static site.
    await open('?makenovelTemplatePreview=1&makenovelPreviewSession=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
    await button(/^(开始游戏|Start Game)$/i).click();
    await stageText(page, first).waitFor();
    await delay(1750);
    await page.getByText(/^(快速保存|快速存档|Quick Save)$/i).first().click();
    await waitForSavedLine(page, '-saves0', first);
    await next(stageText(page, second));
    await waitForSavedLine(page, '-saves-fast', second);
    const original = await saved();
    await context.close();
    assert(requests.some(row => row.gzip && row.key.endsWith('.js')));

    // Serve plain assets and an altered non-executable entry at the same origin.
    // Saving must be unavailable until the correct file returns.
    options.gzip = false;
    options.corrupt = true;
    await open();
    await page.getByText(/本次无法保存或续玩/).waitFor();
    assert.equal(await resume().getAttribute('aria-disabled'), 'true');
    assert(requests.some(row => row.corrupt));
    assert.deepEqual(await saved(), original);
    await context.close();

    options.corrupt = false;
    await open('');
    await resume().waitFor();
    assert.deepEqual(await saved(), original);
    await resume().click();
    await stageText(page, second).waitFor();
    await end('选项一', '第一个结局');

    await open();
    await resume().click();
    await stageText(page, '第一个结局').waitFor();
    await page.getByText(/^(快速读档|Quick Load)$/i).first().click();
    await stageText(page, first).waitFor();
    await next(stageText(page, second));
    await end('选项二', '第二个结局');

    sameHashes(await snapshot(directory), inventory, 'Static site after playback');
    assert.deepEqual(errors, []);
    const reads = new Set(requests.map(row => row.key));
    for (const key of ['index.html', 'game/makenovel-manifest.json', 'game/config.txt', 'game/background/背景.png',
      'game/scene/start.txt', 'game/figure/角色A.png', 'game/figure/角色B.png']) assert(reads.has(key), key);
    return { files: files.size, requests: requests.length, gzip: requests.filter(row => row.gzip).length,
      corruptedResponses: requests.filter(row => row.corrupt).length, distinct: reads.size, launches };
  } catch (error) {
    if (page && !page.isClosed()) await page.screenshot({ path: folder('web-failure.png') }).catch(() => {});
    if (errors.length) console.error(errors.slice(0, 10));
    throw error;
  } finally {
    try { await context?.close(); } finally { close(); }
  }
}

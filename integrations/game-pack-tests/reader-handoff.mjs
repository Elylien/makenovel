// Read the actual Studio outputs after the authoring process has exited.
// The file picker receives only the paths created by this test, never a path
// obtained from the HTML being checked.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { localBrowser } from './help-browser.cjs';

export async function checkReaderDelivery(deliveries, snap) {
  const { chromium } = createRequire(import.meta.url)(process.env.MAKENOVEL_PLAYWRIGHT_CORE || 'playwright-core');
  const browser = await chromium.launch({ executablePath: localBrowser(chromium), headless: true });
  const errors = [], verified = [];
  try {
    const page = await browser.newPage({ offline: true });
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => { if (!request.url().startsWith('file:')) errors.push(request.url()); });
    for (const { html, files, directory } of deliveries) {
      await page.goto(pathToFileURL(html).href);
      const { files: catalog, folder } = JSON.parse(await page.locator('#catalog').textContent());
      assert.deepEqual(catalog.map(item => item.name), files.map(file => path.basename(file)));
      for (const [i, file] of files.entries()) {
        const { name, sha256, size } = catalog[i];
        const hash = createHash('sha256');
        for await (const chunk of createReadStream(file)) hash.update(chunk);
        assert.equal(hash.digest('hex'), sha256, name);
        // Use the visible action on each file. The second selection must not
        // inherit the success status from the first.
        const picker = page.waitForEvent('filechooser');
        await page.getByRole('button', { name: '选择文件' }).click();
        await (await picker).setFiles(file);
        await page.waitForFunction(name => document.getElementById('file').textContent === name &&
          ['success', 'error'].includes(document.getElementById('state').dataset.state), name, { timeout: 60000 });
        assert.equal(await page.getByRole('status').textContent(), '文件一致', name);
        assert.equal(await page.locator('progress').evaluate(element => element.value), size);
        verified.push({ name, size, sha256 });
      }
      assert.equal(!!folder, !!directory);
      if (directory) {
        const picker = page.waitForEvent('filechooser');
        await page.locator('#choose-folder').click();
        await (await picker).setFiles(directory);
        await page.waitForFunction(name => document.getElementById('file').textContent === name &&
          ['success', 'error'].includes(document.getElementById('state').dataset.state), path.basename(directory), { timeout: 90000 });
        const count = folder.entries.length;
        assert.equal(await page.getByRole('status').textContent(), count + ' 个文件一致', await page.locator('#issues').innerText());
        verified.push({ kind: folder.kind, count });
        await snap?.(page, 'reader-' + folder.kind);
      }
    }
    assert.deepEqual(errors, []);
    return verified;
  } finally {
    await browser.close();
  }
}

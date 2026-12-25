import { setTimeout as delay } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import { basename } from 'node:path';

// Windows reports a minimized Electron window as a zero-sized content area.
// A CDP screenshot of that window can have the old dimensions but show only
// a corner of the stage. Restore only the specific window owned by this run.
export async function restoreTestWindow(page, win, result, name) {
  const before = await win.evaluate(w => ({ minimized: w.isMinimized(), bounds: w.getContentBounds() }));
  if (!before.minimized && before.bounds.width > 0 && before.bounds.height > 0) return;
  if (before.minimized) await win.evaluate(w => w.restore());
  const deadline = performance.now() + 5000;
  do {
    const bounds = await win.evaluate(w => !w.isMinimized() && w.getContentBounds());
    if (bounds && bounds.width > 0 && bounds.height > 0) {
      await page.waitForFunction(({ width, height }) => document.visibilityState === 'visible' &&
        Math.abs(innerWidth - width) <= 2 && Math.abs(innerHeight - height) <= 2,
        bounds, { timeout: 5000 });
      (result.restoredWindows ??= []).push({ name, before, after: bounds });
      return;
    }
    await delay(100);
  } while (performance.now() < deadline);
  throw new Error('Window did not restore: ' + name);
}

// On Windows a covered Electron window can miss a compositor frame. Only
// retry the screenshot itself. Never replay clicks, assertions or writes.
export async function captureEvidence(page, options, result, win) {
  const url = page.url();
  const name = basename(options.path);
  if (win) await restoreTestWindow(page, win, result, name);
  try {
    return await page.screenshot(options);
  } catch (error) {
    if (error.name !== 'TimeoutError' || page.isClosed() || page.url() !== url) throw error;
    (result.screenshotRetries ??= []).push(name);
    console.warn('Screenshot timed out. Retrying once:', name);
    if (win) await restoreTestWindow(page, win, result, name);
    await page.bringToFront();
    await page.waitForFunction(() => document.visibilityState === 'visible' && document.fonts.status === 'loaded',
      undefined, { timeout: 3000 });
    if (page.url() !== url) throw error;
    const image = await page.screenshot(options);
    if (page.url() !== url) throw error;
    return image;
  }
}

export async function enterTitleMenu(page) {
  const cover = page.locator('.html-body__title-enter');
  // WebGAL marks the cover inert as soon as entry begins, before it fades
  // out. A click during boot can already have entered the title menu.
  if (!await cover.evaluate(node => node.inert)) await cover.click();
  await cover.waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: /^(开始游戏|Start Game)$/i }).click({ trial: true });
}

// Some Playwright builds accept a Promise as a truthy predicate before it
// resolves. Poll the resolved result in the test runner for async browser APIs.
export async function waitForPageState(page, check, input, label, timeout = 12000) {
  const deadline = Date.now() + timeout;
  do {
    if (await page.evaluate(check, input)) return;
    await delay(100);
  } while (Date.now() < deadline);
  throw new Error('Timed out waiting for ' + label);
}

async function readSavedLine({ suffix, content, digest }) {
  const read = request => new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const db = await read(indexedDB.open('localforage'));
  try {
    if (!db.objectStoreNames.contains('keyvaluepairs')) return false;
    const store = () => db.transaction('keyvaluepairs').objectStore('keyvaluepairs');
    const keys = (await read(store().getAllKeys())).filter(value => String(value).endsWith(suffix));
    if (keys.length !== 1) return false;
    const record = await read(store().get(keys[0]));
    if (!record) return false;
    if (!digest) return record.nowStageState?.showText?.includes(content);
    const bytes = new TextEncoder().encode(JSON.stringify([keys[0], record]));
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
  } finally { db.close(); }
}

export async function waitForSavedLine(page, suffix, content) {
  await waitForPageState(page, readSavedLine, { suffix, content }, suffix + ' to contain ' + content);
}

export async function savedLineDigest(page, suffix) {
  const digest = await page.evaluate(readSavedLine, { suffix, digest: true });
  if (digest.length !== 32) throw new Error('Missing or ambiguous record ' + suffix);
  return digest;
}

// One stage change can trigger both a leading and a trailing automatic save.
// Observe the whole stored record across the one-second throttle interval.
export async function settledAutomaticSave(page, text) {
  await waitForSavedLine(page, '-saves-fast', text);
  let latest = await savedLineDigest(page, '-saves-fast');
  const start = performance.now();
  let since = start;
  while (performance.now() - since < 1500) {
    await delay(150);
    const current = await savedLineDigest(page, '-saves-fast');
    if (!isDeepStrictEqual(current, latest)) {
      latest = current;
      since = performance.now();
      console.log('Automatic record changed while the same line was displayed. Waiting for the last checkpoint.');
    }
    if (performance.now() - start >= 12000) throw new Error('Automatic checkpoint did not settle');
  }
  await waitForSavedLine(page, '-saves-fast', text);
  return latest;
}

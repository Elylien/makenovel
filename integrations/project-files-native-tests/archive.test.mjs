import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

test('Studio Electron preserves a third-party ASAR attachment across import, checkpoint, restore and voiced edition', async t => {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const { electron } = JSON.parse(await fs.readFile(path.join(root, 'scripts/desktop/runtime.lock.json'), 'utf8'));
  const executable = path.join(root, '.local/desktop-runtime', electron.archive.replace(/\.zip$/, ''), 'electron.exe');
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'makenovel-native-archive-'));
  t.after(() => fs.rm(temp, { recursive: true, force: true, maxRetries: 5 }));
  await fs.mkdir(path.join(temp, 'profile'));
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.NODE_OPTIONS;
  const main = fileURLToPath(new URL('./electron-main.cjs', import.meta.url));
  await promisify(execFile)(executable, [main, temp], { env, windowsHide: true, timeout: 90000 });
  const report = JSON.parse(await fs.readFile(path.join(temp, 'result.json'), 'utf8'));
  assert.equal(report.runtime, electron.version);
  assert.deepEqual(report.hashes, Array(4).fill(report.originalHash));
});

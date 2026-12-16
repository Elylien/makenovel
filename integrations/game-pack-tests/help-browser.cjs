'use strict';
const fs = require('node:fs');
const path = require('node:path');

// Prefer the requested browser, then the Playwright installation and the
// system copy of Edge. The handbook suite must never download a browser.
function localBrowser(chromium, env = process.env) {
  const candidates = env.MAKENOVEL_CHROMIUM
    ? [env.MAKENOVEL_CHROMIUM]
    : [chromium.executablePath(), ...[env['ProgramFiles(x86)'], env.ProgramFiles]
      .filter(Boolean).map(root => path.join(root, 'Microsoft', 'Edge', 'Application', 'msedge.exe'))];
  for (const file of candidates) {
    if (file && path.isAbsolute(file) && fs.statSync(file, { throwIfNoEntry: false })?.isFile()) return file;
  }
  throw new Error('请将 MAKENOVEL_CHROMIUM 设为本机 Chromium 可执行文件的完整路径。');
}
module.exports = { localBrowser };

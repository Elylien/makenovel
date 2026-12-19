'use strict';
const path = require('node:path');
const { randomUUID, createHash } = require('node:crypto');
const { promises: fs } = require('./physical-fs.cjs');
const { plainDirectory } = require('./deliver-export.cjs');
const origin = 'https://web-preview.invalid';
const types = new Map(Object.entries({
  html: 'text/html; charset=utf-8', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css',
  wasm: 'application/wasm', json: 'application/json', txt: 'text/plain; charset=utf-8', scss: 'text/plain',
  jpeg: 'image/jpeg', jpg: 'image/jpeg', png: 'image/png', svg: 'image/svg+xml', gif: 'image/gif', bmp: 'image/bmp',
  ico: 'image/x-icon', avif: 'image/avif', webp: 'image/webp', vtt: 'text/vtt', mp3: 'audio/mpeg', ogg: 'audio/ogg',
  opus: 'audio/ogg', wav: 'audio/wav', flac: 'audio/flac', aac: 'audio/aac', m4a: 'audio/mp4',
  mp4: 'video/mp4', webm: 'video/webm', woff: 'font/woff', woff2: 'font/woff2', otf: 'font/otf', ttf: 'font/ttf',
}));

function previewPolicy(name, bytes) {
  if (name !== 'index.html') return "default-src 'none'; sandbox";
  // Only the verified runtime entry may bootstrap scripts. A game file,
  // including a standalone SVG or HTML document, is never an entry point.
  const blocks = Array.from(bytes.toString('utf8').matchAll(/<script>([\s\S]*?)<\/script>/gi), ([, source]) =>
    "'sha256-" + createHash('sha256').update(source.replace(/\r\n?/g, '\n')).digest('base64') + "'");
  return [
    "default-src 'none'", "base-uri 'none'", "object-src 'none'", "frame-ancestors 'none'", "form-action 'none'",
    `script-src ${origin}/assets/ ${blocks.join(' ')}`, "style-src 'self' 'unsafe-inline'", "font-src 'self' data:",
    "img-src 'self' data: blob:", "media-src 'self' blob: data:", "connect-src 'self' blob: data:",
    "worker-src 'self' blob:", "manifest-src 'self'",
  ].join('; ');
}

function mediaRange(header, length) {
  if (!header) return [0, length - 1];
  const parts = /^bytes=(\d*)-(\d*)$/.exec(header);
  if (!parts || (!parts[1] && !parts[2])) return;
  const start = parts[1] ? Number(parts[1]) : Math.max(0, length - Number(parts[2]));
  const end = parts[1] && parts[2] ? Math.min(length - 1, Number(parts[2])) : length - 1;
  if (start <= end) return [start, end];
}

// Serve the trusted output inventory only. The renderer cannot pass a local
// base path, extend the inventory, or navigate this session to a remote site.
async function readWebFile(result, request) {
  if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405 });
  try {
    const url = new URL(request.url);
    if (url.origin !== origin || url.username || url.password) throw new Error();
    const parts = (url.pathname === '/' ? 'index.html' : url.pathname.slice(1)).split('/').map(decodeURIComponent);
    if (parts.some(part => !part || part === '.' || part === '..' || /[\\/:\x00]/u.test(part))) throw new Error();
    const name = parts.join('/');
    if (!Object.hasOwn(result.fileHashes, name)) throw new Error();
    const target = path.join(result.directory, ...parts);
    await plainDirectory(path.dirname(target));
    const info = await fs.lstat(target);
    if (!info.isFile() || info.isSymbolicLink()) throw new Error();
    const bytes = await fs.readFile(target);
    if (createHash('sha256').update(bytes).digest('hex') !== result.fileHashes[name]) throw new Error();
    const length = bytes.length;
    const range = request.headers.get('range');
    const bounds = mediaRange(range, length);
    if (!bounds) return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + length } });
    const [start, end] = bounds;
    const headers = {
      'Accept-Ranges': 'bytes', 'Content-Type': types.get(path.extname(name).slice(1).toLowerCase()) || 'application/octet-stream',
      'Content-Length': String(end - start + 1), 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': previewPolicy(name, bytes),
    };
    if (range) headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + length;
    return new Response(request.method === 'HEAD' ? null : bytes.subarray(start, end + 1), { headers, status: range ? 206 : 200 });
  } catch { return new Response(null, { status: 404 }); }
}

async function openWebPreview(parent, result) {
  const { BrowserWindow, session } = require('electron');
  const target = session.fromPartition('web-preview-' + randomUUID(), { cache: false });
  const entry = origin + '/index.html';
  target.protocol.handle('https', request => readWebFile(result, request));
  target.setPermissionCheckHandler(() => false);
  target.setPermissionRequestHandler((_contents, _permission, done) => done(false));
  target.on('will-download', event => event.preventDefault());
  target.webRequest.onBeforeRequest((details, done) => {
    const allowed = details.url.startsWith(origin + '/') || details.url.startsWith('blob:' + origin + '/') || details.url.startsWith('data:');
    done({ cancel: !allowed || (details.resourceType === 'mainFrame' && details.url !== entry) });
  });
  const win = new BrowserWindow({ parent, width: 1200, height: 740, show: false, title: '网页试玩 · 离线 · 关闭后清除进度',
    backgroundColor: '#171a21', webPreferences: { session: target, sandbox: true, nodeIntegration: false,
      contextIsolation: true, webSecurity: true, preload: path.join(__dirname, 'web-preview-preload.cjs') } });
  win.setMenu(null);
  const contents = win.webContents;
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  // A temporary game cannot trap the user with a page-owned unload prompt.
  contents.on('will-prevent-unload', event => event.preventDefault());
  for (const eventName of ['will-navigate', 'will-redirect', 'will-attach-webview', 'page-title-updated']) {
    contents.on(eventName, event => event.preventDefault());
  }
  contents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && !input.isComposing && !input.isAutoRepeat &&
        (input.key === 'F7' || ((input.control || input.meta) && input.code === 'KeyW'))) {
      event.preventDefault();
      win.close();
    }
  });
  const dispose = () => { if (!win.isDestroyed()) win.destroy(); };
  parent.once('closed', dispose);
  win.once('closed', () => {
    parent.removeListener('closed', dispose);
    target.protocol.unhandle('https');
    void target.clearStorageData().catch(() => {});
    if (!parent.isDestroyed()) parent.focus();
  });
  try {
    await win.loadURL(entry);
    if (!win.isDestroyed()) { win.show(); win.focus(); }
  } catch {
    dispose();
    throw new Error('无法打开网页试玩，请核对网页目录。');
  }
}

module.exports = { openWebPreview, readWebFile, origin };

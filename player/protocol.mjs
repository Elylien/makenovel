import path from 'node:path';
import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';

const TYPES = new Map(Object.entries({
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8',
  json: 'application/json; charset=utf-8', txt: 'text/plain; charset=utf-8', scss: 'text/plain; charset=utf-8',
  vtt: 'text/vtt', webp: 'image/webp', gif: 'image/gif', jpeg: 'image/jpeg', jpg: 'image/jpeg', png: 'image/png',
  svg: 'image/svg+xml', ico: 'image/x-icon', avif: 'image/avif', bmp: 'image/bmp', apng: 'image/apng',
  mp3: 'audio/mpeg', ogg: 'audio/ogg', oga: 'audio/ogg', wav: 'audio/wav', opus: 'audio/ogg', flac: 'audio/flac',
  aac: 'audio/aac', m4a: 'audio/mp4', mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm',
  ogv: 'video/ogg', mov: 'video/quicktime', woff: 'font/woff', woff2: 'font/woff2', otf: 'font/otf', ttf: 'font/ttf',
}));

function contentPolicy(html) {
  // Permit only the reviewed bootstrap blocks in the bundled WebGAL page.
  const hashes = Array.from(html.matchAll(/<script>([\s\S]*?)<\/script>/gi), ([, body]) => {
    const digest = createHash('sha256').update(body.replace(/\r\n?/g, '\n')).digest('base64');
    return `'sha256-${digest}'`;
  });
  return [
    "default-src 'none'", "base-uri 'none'", "object-src 'none'", "frame-ancestors 'none'", "form-action 'none'",
    `script-src 'self' ${hashes.join(' ')}`, "style-src 'self' 'unsafe-inline'", "font-src 'self' data:",
    "img-src 'self' data: blob:", "media-src 'self' blob: data:", "connect-src 'self' blob: data:",
    "worker-src 'self' blob:", "manifest-src 'self'",
  ].join('; ');
}

// Only assets listed by the controlled runtime build are visible to the game.
// Package filenames are never interpreted as paths in the installed player.
export async function loadEngine(root, files) {
  const engine = new Map();
  for (const [name, expected] of Object.entries(files)) {
    if (!/^(?:index\.html|manifest\.json|webgal-engine\.json|(?:icons|assets)\/[^/\\:]+)$/.test(name)) {
      throw new Error(`播放器引擎索引无效：${name}`);
    }
    const bytes = await fs.readFile(path.join(root, name));
    if (createHash('sha256').update(bytes).digest('hex') !== expected) throw new Error(`播放器文件损坏，请重新安装：${name}`);
    engine.set(name, bytes);
  }
  if (!engine.has('index.html')) throw new Error('播放器缺少引擎主页。');
  return { engine, policy: contentPolicy(engine.get('index.html').toString('utf8')) };
}

function requestPath(raw, host) {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'mnplay:' || url.host !== host || url.username || url.password || !url.pathname.startsWith('/')) return null;
    const parts = url.pathname.slice(1).split('/').map(part => decodeURIComponent(part.replace(/%(?![\da-f]{2})/ig, '%25')));
    if (parts.some(part => !part || part === '.' || part === '..' || /[\\/\0]/.test(part))) return null;
    return parts.join('/');
  } catch { return null; }
}

// Single range, exclusive end. Chromium uses these reads while seeking audio
// and video. Never allow an invalid range to run into the next game asset.
export function rangeOf(value, size) {
  if (value === null) return [0, size];
  const match = /^bytes=(\d*)-(\d*)$/i.exec(value.trim());
  if (!match || !size || !(match[1] || match[2])) return null;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(size, Number(match[2]) + 1) : size;
  return start < end ? [start, end] : null;
}

// Keep automatic fullscreen and permission checks denied. Electron sends a
// separate 'fullscreen' request for a user gesture in the current game.
export function protectSession(target, currentGame = () => null) {
  target.setPermissionCheckHandler(() => false);
  target.setPermissionRequestHandler((contents, permission, callback, details) => {
    const game = currentGame();
    const allowed = permission === 'fullscreen' && details?.isMainFrame === true &&
      game && !game.saving && !game.win.isDestroyed() && contents === game.win.webContents &&
      !contents.isDestroyed() && details.requestingUrl === game.protocol.url && contents.getURL() === game.protocol.url;
    callback(Boolean(allowed));
  });
}

export function createGameProtocol(pack, { engine, policy }) {
  // Same project/version keeps its origin even if the file is renamed, moved
  // or rebuilt. A new version has a different origin and separate player data.
  const id = pack.summary.manifestHash;
  const host = `v${id.slice(0, 32)}.v${id.slice(32)}`;
  const url = `mnplay://${host}/index.html`;
  function handle(request) {
    if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405 });
    const name = requestPath(request.url, host);
    if (!name) return new Response(null, { status: 404 });
    const content = name.startsWith('game/');
    const bytes = content ? null : engine.get(name);
    const size = content ? pack.size(name) : bytes?.length;
    if (size === undefined) return new Response(null, { status: 404 });
    const raw = request.headers.get('range');
    const range = rangeOf(raw, size);
    if (!range) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
    const [start, end] = range;
    const type = TYPES.get(path.posix.extname(name).slice(1).toLowerCase()) || 'application/octet-stream';
    const headers = {
      'Content-Type': type, 'Content-Length': String(end - start), 'Cache-Control': 'no-store',
      'Accept-Ranges': 'bytes', 'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': content ? "default-src 'none'; sandbox" : policy,
    };
    if (raw !== null) headers['Content-Range'] = `bytes ${start}-${end - 1}/${size}`;
    let body = null;
    if (request.method === 'GET' && size) {
      body = content ? Readable.toWeb(Readable.from(pack.read(name, start, end), { objectMode: false }), {
        strategy: { highWaterMark: 512 * 1024, size: chunk => chunk.byteLength },
      })
        : bytes.subarray(start, end);
    }
    return new Response(body, { headers, status: raw === null ? 200 : 206 });
  }
  return { url, handle };
}

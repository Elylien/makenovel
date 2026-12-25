'use strict';
const path = require('node:path');

function absoluteSetting(value, fallback, name) {
  if (value && !path.isAbsolute(value)) throw new Error(`${name} 必须是绝对路径。`);
  return path.resolve(value || fallback);
}

function resolveConfig({ env = process.env, resourcesPath, appData, appPath }) {
  const repoRoot = env.MAKENOVEL_REPO_ROOT
    ? absoluteSetting(env.MAKENOVEL_REPO_ROOT, '', 'MAKENOVEL_REPO_ROOT') : null;
  const dataRoot = absoluteSetting(env.MAKENOVEL_DESKTOP_DATA,
    repoRoot ? path.join(repoRoot, '.local', 'desktop-profile') : path.join(appData, 'MakeNovel Studio'),
    'MAKENOVEL_DESKTOP_DATA');
  const authorData = absoluteSetting(env.MAKENOVEL_AUTHOR_DATA,
    repoRoot ? path.join(repoRoot, '.local', 'editor-profile') : path.join(dataRoot, 'author'),
    'MAKENOVEL_AUTHOR_DATA');
  const backendRoot = repoRoot
    ? path.join(repoRoot, 'vendor', 'WebGAL_Terre', 'packages', 'terre2')
    : path.join(resourcesPath, 'services', 'terre');
  const editorDist = repoRoot
    ? path.join(repoRoot, 'vendor', 'WebGAL_Terre', 'packages', 'origine2', 'dist')
    : path.join(resourcesPath, 'services', 'editor');
  const portText = env.MAKENOVEL_DESKTOP_PORT || '3011';
  const port = Number(portText);
  if (!/^\d+$/.test(portText) || !Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new Error('MAKENOVEL_DESKTOP_PORT 必须是 1024—65535 的整数。');
  }
  return {
    repoRoot, dataRoot, authorData, backendRoot, editorDist, port,
    origin: `http://127.0.0.1:${port}`,
    browserData: path.join(dataRoot, 'browser'),
    logRoot: path.join(dataRoot, 'logs'),
    nodePath: absoluteSetting(env.MAKENOVEL_NODE_PATH,
      path.join(resourcesPath, 'node', process.platform === 'win32' ? 'node.exe' : 'node'),
      'MAKENOVEL_NODE_PATH'),
    backendEntry: path.join(backendRoot, 'dist', 'src', 'main.js'),
    bootstrap: path.join(appPath, 'backend-bootstrap.cjs'),
    icon: path.join(appPath, 'icon.ico'),
  };
}

function classifyNavigation(rawUrl, origin) {
  try {
    const url = new URL(rawUrl);
    if (url.origin !== origin || url.username || url.password) return 'blocked';
    if (/^\/games\/[^/]+(?:\/|$)/.test(url.pathname)) return 'game';
    if (/^\/template-preview(?:\/|$)/.test(url.pathname)) return 'preview';
    if (url.pathname === '/' || url.pathname === '/index.html') return 'editor';
    return 'blocked';
  } catch { return 'blocked'; }
}

// The hash changes before the dashboard renders its new tab. Use the route
// for both the dashboard toolbar and F1, including while the view is loading.
function libraryHelpTopic(rawUrl, origin) {
  if (classifyNavigation(rawUrl, origin) !== 'editor') return 'library';
  const hash = new URL(rawUrl).hash;
  return hash === '#/dashboard/template' || /^#\/template\/[^/]+$/.test(hash) ? 'templates' : 'library';
}

function currentGameUrl(editorUrl, origin) {
  if (classifyNavigation(editorUrl, origin) !== 'editor') return null;
  const match = new URL(editorUrl).hash.match(/^#\/game\/([^/?#]+)/);
  if (!match) return null;
  try {
    const name = decodeURIComponent(match[1]);
    if (!name || name === '.' || name === '..' || /[\\/\0]/.test(name)) return null;
    return `${origin}/games/${encodeURIComponent(name)}/`;
  } catch { return null; }
}

function validProjectName(name) {
  return typeof name === 'string' && name.length > 0 && name.length <= 255
    && name !== '.' && name !== '..' && !/[<>:"/\\|?*\u0000-\u001f\u007f]/u.test(name)
    && !/[. ]$/u.test(name) && !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(name);
}

// Match Terre's catalog rules. The original spelling is always used on disk.
function validAssetSegment(name) {
  if (!validProjectName(name) || name.startsWith('.') || !name.isWellFormed()) return false;
  let checked = name;
  while (checked.includes('%')) {
    const decoded = checked.replace(/%([0-9a-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
    if (decoded === checked) break;
    if (decoded === '.' || decoded === '..' || /[/\\]/.test(decoded)) return false;
    checked = decoded;
  }
  return true;
}

function projectNamePrefix(name, limit) {
  return name.slice(0, limit).replace(/[\uD800-\uDBFF]$/, '');
}

function projectEditorUrl(origin, gameName, previewSessionId) {
  if (!validProjectName(gameName)) throw new Error('作品名称无效。');
  const url = new URL(origin);
  if (previewSessionId) url.searchParams.set('makenovelPreviewSession', previewSessionId);
  url.hash = `/game/${encodeURIComponent(gameName)}`;
  return url.href;
}

function withPreviewSession(rawUrl, sessionId) {
  const url = new URL(rawUrl);
  if (sessionId) url.searchParams.set('makenovelPreviewSession', sessionId);
  else url.searchParams.delete('makenovelPreviewSession');
  return url.href;
}

module.exports = { resolveConfig, classifyNavigation, libraryHelpTopic, currentGameUrl, validProjectName, validAssetSegment, projectNamePrefix, projectEditorUrl, withPreviewSession };

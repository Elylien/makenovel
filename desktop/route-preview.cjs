'use strict';
const { createHash, randomUUID } = require('node:crypto');
const path = require('node:path');
const { validProjectName } = require('./config.cjs');

const windows = new WeakSet();
const isRoutePreview = win => windows.has(win);
const fail = (message, code = 'ROUTE_UNAVAILABLE') => { throw Object.assign(new Error(message), { code }); };

// A workbench can hold several old results. Bind a button to the exact run, including
// command order between dialogues and the checked revisions of unvisited scenes.
function previewKey(report) {
  const { workspaceId, gameName, sources, input, trace, choices, dialogues, checkpointTrace } = report;
  return createHash('sha256').update(JSON.stringify([workspaceId, gameName, sources, input, trace, choices, dialogues, checkpointTrace])).digest('hex');
}
function createRoutePlan(report, request) {
  if (request.gameName !== report.gameName || report.input.gameName !== report.gameName ||
      !report.workspaceId || previewKey(report) !== request.previewKey) {
    fail('作品、剧本或试走结果已变更，请重新试走。', 'ROUTE_STALE');
  }
  const { step } = request;
  const { input, checkpointTrace, trace } = report;
  const point = checkpointTrace?.events.find(e => e.kind === 'dialogue' && e.step === step);
  const line = report.dialogues.find(d => d.step === step);
  if (!Number.isSafeInteger(step) || step < 1 || step > trace.length || step > 1000 || !point ||
      !line || line.path !== point.path || line.line !== point.line || !trace[step - 1].ran) {
    fail('没有找到这一次经过的对白，请重新试走。');
  }
  const values = checkpointTrace.states[point.state];
  if (!values) fail('这句的状态数据过大，请缩短路线后重试。');
  const picks = new Map((checkpointTrace.picks || []).map(pick => [pick.step, pick]));
  const chosen = new Map(report.choices.map(item => [item.step, item]));
  const steps = trace.slice(0, step).map((row, i) => {
    if (row.step !== i + 1 || !Number.isSafeInteger(row.line) || row.line < 1) fail('路线记录不完整，请重新试走。');
    const entry = { path: row.path, line: row.line, command: row.command, content: row.content, ran: !!row.ran };
    const choice = chosen.get(row.step);
    if (choice) {
      const pick = picks.get(row.step);
      if (!pick || pick.rawIndex < 1 || !pick.target || !choice.options[choice.selectedIndex - 1]?.enabled ||
          choice.path !== row.path || choice.line !== row.line) {
        fail(row.path.slice('game/scene/'.length) + ' 第 ' + row.line + ' 行的选项目标不唯一或不可用，请检查后重新试走。');
      }
      entry.choice = { rawIndex: pick.rawIndex, target: pick.target, selectedIndex: choice.selectedIndex, options: choice.options };
    }
    return entry;
  });
  return {
    version: 1, sources: report.sources, entryPath: input.entryPath,
    initialVariables: input.initialVariables, initialGlobals: input.initialGlobals,
    steps, draws: (checkpointTrace.draws || []).filter(draw => draw.step <= step),
    target: { path: line.path, line: line.line, text: line.text, speaker: line.speaker, visit: point.visit, depth: point.depth, ...values },
  };
}

// Only local game resources are needed. No authoring API, outgoing AI requests,
// writes, other projects or persisted browser profile are part of this session.
function allowedRequest({ url, method }, base) {
  if (method !== 'GET' && method !== 'HEAD') return false;
  try {
    const to = new URL(url);
    if (to.protocol === 'blob:') return to.origin === base.origin;
    if (to.protocol === 'data:') return true;
    return to.origin === base.origin && to.pathname.startsWith(base.pathname) && !to.username && !to.password;
  } catch { return false; }
}
async function openRouteWindow({ BrowserWindow, parent, origin, gameName, plan }) {
  if (parent.isDestroyed() || !validProjectName(gameName) || !/^http:\/\/127\.0\.0\.1:\d+$/.test(origin)) fail('请重新打开作品工作台。');
  const url = new URL('/games/' + encodeURIComponent(gameName) + '/', origin);
  const header = gameName + ' · 路线预览';
  const win = new BrowserWindow({ parent, title: header, width: 1280, height: 800, minWidth: 720, minHeight: 440,
    show: false, backgroundColor: '#111318', autoHideMenuBar: true,
    webPreferences: { partition: 'route-' + randomUUID(), sandbox: true, webSecurity: true, nodeIntegration: false,
      contextIsolation: true, backgroundThrottling: false, preload: path.join(__dirname, 'route-preview-preload.cjs') } });
  windows.add(win);
  win.setMenu(null);
  const contents = win.webContents;
  const session = contents.session;
  session.setPermissionCheckHandler(() => false);
  session.setPermissionRequestHandler((_contents, _permission, respond) => respond(false));
  session.on('will-download', event => event.preventDefault());
  session.webRequest.onBeforeRequest((details, callback) => callback({ cancel: !allowedRequest(details, url) }));
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('page-title-updated', event => event.preventDefault());
  contents.on('will-navigate', (event, next) => { if (next !== url.href) event.preventDefault(); });
  contents.on('will-redirect', event => event.preventDefault());
  contents.on('will-attach-webview', event => event.preventDefault());
  contents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && !input.isComposing && !input.isAutoRepeat &&
        (input.key === 'F7' || ((input.control || input.meta) && input.code === 'KeyW'))) {
      event.preventDefault(); win.close();
    }
  });
  contents.on('dom-ready', () => {
    if (!win.isDestroyed() && contents.getURL() === url.href) contents.send('makenovel-route-plan', plan);
  });
  const dispose = () => { if (!win.isDestroyed()) win.destroy(); };
  parent.once('closed', dispose);
  win.once('closed', () => {
    parent.removeListener('closed', dispose);
    session.webRequest.onBeforeRequest(null);
    if (!parent.isDestroyed()) parent.focus();
  });
  try {
    await win.loadURL(url.href);
    if (!win.isDestroyed()) { win.show(); win.focus(); }
  } catch {
    dispose();
    fail('无法打开路线预览，请检查本机引擎与作品文件。');
  }
}

module.exports = { previewKey, createRoutePlan, allowedRequest, openRouteWindow, isRoutePreview };

'use strict';
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { createHash } = require('node:crypto');
const { execFile } = require('node:child_process');
const { createReadStream, promises: fs } = require('./physical-fs.cjs');
const { snapshot, sameHashes } = require('./deliver-export.cjs');
const { confirmOfflineReview } = require('./game-pack.cjs');
const { checkEditorSaved } = require('./editor-state.cjs');

const windows = new WeakMap(), writers = new Set();
const formats = new Map([['pack', '轻量作品包'], ['directory', 'Windows 游戏目录'], ['zip', 'Windows ZIP']]);
const hasReleaseWrite = () => writers.size > 0;
const versionMessage = action => action === 'init' ? '将首次封存作品。'
  : action === 'update' ? '将重新封存，旧版存档保留，新版使用独立进度。' : '使用已封存版本。';

// Generate reader-facing instructions only from public artifact names and
// the sealed version. Paths, report diagnostics and the internal ledger stay local.
function deliveryInstructions({ kind, location, manifestHash, creditsFile }, offlineChoices = 0) {
  if (!formats.has(kind) || !/^[a-f0-9]{64}$/.test(manifestHash)) throw new Error('无法确认交付版本。');
  const lines = [path.basename(location) + ' · 版本 ' + manifestHash.slice(0, 12)];
  if (kind === 'pack') {
    lines.push('在 Windows 上用 MakeNovel Player 打开此作品包。无需解压，可离线游玩。');
    if (offlineChoices) lines.push('互动分支使用固定选项。');
  } else {
    lines.push((kind === 'zip' ? '请先完整解压 ZIP，再' : '请保留整个文件夹，')
      + '双击 WebGAL.exe。适用于 Windows x64，无需另装播放器。');
    lines.push('如需使用在线功能，请连接网络。');
  }
  lines.push('不同封存版本的进度分开保存。继续旧进度时，请打开原版本。');
  if (creditsFile) lines.push('素材署名见 ' + path.basename(creditsFile) + '。');
  return lines.join('\n');
}

function runRelease(node, request) {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.NODE_OPTIONS;
  return new Promise((resolve, reject) => {
    execFile(node, [path.join(__dirname, 'release-runner.mjs'), JSON.stringify(request)],
      { windowsHide: true, env, maxBuffer: 32 * 1024 * 1024 }, (error, stdout, stderr) => {
        let response;
        try { response = JSON.parse(stdout); }
        catch { return reject(new Error('未能核对发布结果，请检查目标目录。' + String(stderr || '').slice(-450))); }
        if (error || response.error || !response.result) return reject(new Error(response.error || '发布操作未完成。'));
        resolve(response.result);
      });
  });
}

async function verifyDeliveryFile(result) {
  const current = await fs.lstat(result.location);
  const parent = path.dirname(result.location);
  if (!current.isFile() || current.isSymbolicLink() || current.size !== result.bytes ||
      path.relative(parent, await fs.realpath(parent))) throw new Error('交付文件位置或大小已改变。');
  const digest = createHash('sha256');
  for await (const chunk of createReadStream(result.location)) digest.update(chunk);
  if (digest.digest('hex') !== result.sha256) throw new Error('交付文件已更改，请重新生成。');
}

async function verifyExtraction(result, directory) {
  const required = ['WebGAL.exe', 'resources/app.asar', '开始游戏.txt'];
  if (result?.kind !== 'zip' || !required.every(name => /^[a-f0-9]{64}$/.test(result.fileHashes?.[name]))) {
    throw new Error('请先单独生成 Windows ZIP。');
  }
  // Reject a parent or an unrelated folder before walking its contents.
  if (!path.isAbsolute(directory)) throw new Error('解压目录无效。');
  for (const name of required) {
    const file = await fs.lstat(path.join(directory, name)).catch(error => {
      if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error;
    });
    if (!file?.isFile() || file.isSymbolicLink()) throw new Error('请选择解压后包含 WebGAL.exe 的完整游戏目录。');
  }
  await verifyDeliveryFile(result);
  sameHashes(await snapshot(directory), result.fileHashes, '解压目录');
  return { ...result, directory };
}

async function playDelivery(result, shell) {
  if (!result) throw new Error('请先生成成品。');
  if (result.kind === 'zip' && !result.directory) throw new Error('请完整解压 ZIP，核对目录后再试玩。');
  let entry = result.location;
  if (result.kind !== 'directory') await verifyDeliveryFile(result);
  if (result.kind !== 'pack') {
    // For ZIP use only the matching verified directory. Never run a selected
    // archive member, system extraction helper or renderer-supplied path.
    sameHashes(await snapshot(result.directory), result.fileHashes, '交付目录');
    entry = path.join(result.directory, 'WebGAL.exe');
  }
  const reason = await shell.openPath(entry);
  if (reason) throw new Error(result.kind === 'pack' ? '未能打开作品包。请在 MakeNovel Player 中选择此文件。' : '无法打开游戏。' + reason);
}

function openReleaseWindow({ parent, gameName, origin, nodePath, manifestCli, toolsRoot, backend, logRoot, backupRoot,
  verifiedAuthorDataRoot, hasPendingWrite, navigate, observePack }) {
  const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
  const existing = windows.get(parent);
  if (existing && !existing.isDestroyed()) {
    if (existing.isMinimized()) existing.restore();
    existing.show(); existing.focus(); return existing;
  }
  const win = new BrowserWindow({ parent, show: false, width: 1080, height: 768, minWidth: 740, minHeight: 540,
    title: gameName + ' · 发布作品', backgroundColor: '#f5f6f8',
    webPreferences: { preload: path.join(__dirname, 'release-preload.cjs'), sandbox: true, nodeIntegration: false, contextIsolation: true } });
  const file = path.join(__dirname, 'release.html'), url = pathToFileURL(file).href;
  const channel = 'makenovel-release-' + win.webContents.id;
  const live = () => {
    if (parent.isDestroyed() || win.isDestroyed() || windows.get(parent) !== win) throw new Error('请重新打开作品的发布页。');
  };
  let busy = false, plan = null, last = null;
  windows.set(parent, win);
  win.setMenu(null);
  win.once('ready-to-show', () => win.show());
  win.on('close', event => { if (writers.has(win)) event.preventDefault(); });
  win.once('closed', () => {
    if (windows.get(parent) === win) windows.delete(parent);
    ipcMain.removeHandler(channel);
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', event => event.preventDefault());
  win.webContents.on('page-title-updated', event => event.preventDefault());
  win.webContents.on('did-finish-load', () => win.webContents.send('makenovel-release-ready', channel));
  const request = async (action, kind, input = {}) => {
    const authorRoot = await verifiedAuthorDataRoot();
    live();
    return runRelease(nodePath, { action, kind, gameName, origin, authorRoot, toolsRoot, backend, backupRoot, manifestCli, logRoot, ...input });
  };
  async function publish({ token, includeCredits, keepDirectory = false } = {}) {
    const { report, offline } = plan || {};
    if (!report || token !== report.token || report.counts.error || typeof includeCredits !== 'boolean'
        || (includeCredits && !report.creditText) || typeof keepDirectory !== 'boolean'
        || (keepDirectory && report.kind !== 'zip')) throw new Error('请核对最新检查结果。');
    if (hasPendingWrite()) throw new Error('其他窗口正在写入，请稍后重试。');
    const { kind } = report;
    writers.add(win);
    try {
      await checkEditorSaved(ipcMain, parent);
      const choice = await dialog.showOpenDialog(win, {
        title: '保存' + formats.get(kind), defaultPath: app.getPath('documents'),
        properties: ['openDirectory', 'createDirectory'], buttonLabel: '选择此文件夹',
      });
      if (choice.canceled) return { canceled: true };
      live();
      const destination = choice.filePaths[0];
      const detail = [destination, versionMessage(report.sealAction),
        report.counts.warning && '有 ' + report.counts.warning + ' 项需要确认。',
        includeCredits ? '另附已预览的公开署名文本。' : '',
        kind === 'zip' ? (keepDirectory ? '同时生成试玩目录。' : '仅生成 ZIP，解压后运行。')
          : kind === 'pack' ? '需使用 MakeNovel Player 打开。' : '',
      ].filter(Boolean).join('\n');
      const prompt = { type: 'question', title: '确认发布', message: '生成《' + gameName + '》的' + formats.get(kind) + '？',
        detail, buttons: ['取消', report.sealAction ? '封存并生成' : '生成'], defaultId: 0, cancelId: 0 };
      if (offline && (offline.locations.length || offline.omitted)) {
        const ok = await confirmOfflineReview(gameName, offline, async options => {
          live();
          return (await dialog.showMessageBox(win, { ...options, detail: options.detail + '\n\n' + detail })).response;
        });
        if (!ok) return { canceled: true };
      } else if ((await dialog.showMessageBox(win, prompt)).response !== 1) return { canceled: true };
      live();
      await checkEditorSaved(ipcMain, parent);
      plan = null;
      win.setProgressBar(2);
      const result = await request('publish', kind, { token, destination, includeCredits, keepDirectory });
      last = result;
      if (kind === 'pack') observePack(gameName, result.manifestHash);
      const { fileHashes, ...details } = result;
      return { ...details, instructions: deliveryInstructions(result, report.offlineChoices) };
    } finally {
      writers.delete(win);
      if (!win.isDestroyed()) win.setProgressBar(-1);
    }
  }
  ipcMain.handle(channel, async (event, action, value) => {
    if (win.isDestroyed() || event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame
      || event.senderFrame.url !== url || event.sender.getURL() !== url) return { error: '发布窗口已失效。' };
    if (busy) return { error: '请等待当前操作完成。' };
    busy = true;
    try {
      live();
      switch (action) {
        case 'check': {
          plan = null;
          if (!formats.has(value)) throw new Error('未知交付方式。');
          await checkEditorSaved(ipcMain, parent);
          const checked = await request('check', value);
          live();
          await checkEditorSaved(ipcMain, parent);
          plan = checked;
          return { data: plan.report };
        }
        case 'publish': return { data: await publish(value) };
        case 'locate':
          if (!last) throw new Error('请先生成成品。');
          shell.showItemInFolder(last.location);
          return {};
        case 'verify-extraction': {
          if (last?.kind !== 'zip' || !last.fileHashes?.['开始游戏.txt']) throw new Error('请先单独生成 Windows ZIP。');
          const choice = await dialog.showOpenDialog(win, { title: '选择解压后的游戏目录',
            defaultPath: path.dirname(last.location), properties: ['openDirectory'], buttonLabel: '核对目录' });
          if (choice.canceled) return { data: { canceled: true } };
          live();
          last = { ...last, directory: null };
          const verified = await verifyExtraction(last, choice.filePaths[0]);
          live();
          last = verified;
          return { data: { directory: last.directory } };
        }
        case 'play':
          await playDelivery(last, shell);
          return {};
        case 'open': {
          const row = Number.isSafeInteger(value) && plan?.report.issues[value];
          if (value === 'editor' || value === 'workbench' || value === 'credits') await navigate(value);
          else if (row && ['workbench', 'credits', 'assets'].includes(row.tool)) await navigate(row.tool, row, plan.report.workspaceId);
          else throw new Error('该项目没有定位操作。');
          return {};
        }
        default: throw new Error('未知发布操作。');
      }
    } catch (error) {
      return { error: error.message, stale: !plan && (action === 'check' || action === 'publish') };
    } finally { busy = false; }
  });
  void win.loadURL(url).catch(error => {
    if (!win.isDestroyed()) { dialog.showErrorBox('打开发布窗口失败', error.message); win.close(); }
  });
  return win;
}
module.exports = { openReleaseWindow, hasReleaseWrite, playDelivery, verifyExtraction, runRelease, deliveryInstructions };

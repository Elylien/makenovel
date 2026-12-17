'use strict';
const { app, BrowserWindow, Menu, ipcMain, dialog, shell, session, nativeTheme } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { runTool, sealSavedGame, prepareGamePack, checkDeliveryDirectory } = require('./game-pack.cjs');
const { resolveConfig, classifyNavigation, currentGameUrl, validProjectName, projectEditorUrl, withPreviewSession } = require('./config.cjs');
const { randomUUID } = require('node:crypto');
const { pathToFileURL } = require('node:url');
const { isRoutePreview } = require('./route-preview.cjs');
const { createHandbook } = require('./help-window.cjs');
const { createStudioExperience } = require('./studio-experience.cjs');
const { lessonInfo, createLessonProject } = require('./lesson-project.cjs');
const { createWindowRegistry } = require('./window-registry.cjs');
const { startBackend, readProfileStatus } = require('./backend-service.cjs');
const { createQuitLifecycle } = require('./quit-lifecycle.cjs');
const { acquireProfileLock } = require('./profile-lock.cjs');
const { importGame } = require('./import-game.cjs');
const { openRecoveryWindow, hasRecoveryWrite } = require('./recovery-window.cjs');
const { openCreditsWindow, hasCreditsWrite } = require('./asset-credits-window.cjs');
const { openAlignmentWindow, hasAlignmentWrite, readStageAlignment } = require('./figure-alignment-window.cjs');
const { openReleaseWindow, hasReleaseWrite } = require('./release-window.cjs');
const { createNavigationGuard } = require('./navigation.cjs');
const { findLatestExport, deliverExport } = require('./deliver-export.cjs');

app.setName('MakeNovel Studio');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
let config;
try {
  config = resolveConfig({ resourcesPath: process.resourcesPath, appData: app.getPath('appData'), appPath: __dirname });
  fs.mkdirSync(config.browserData, { recursive: true });
  app.setPath('userData', config.browserData);
} catch (error) {
  app.whenReady().then(() => { dialog.showErrorBox('MakeNovel 配置错误', error.message); app.exit(1); });
}

const windows = createWindowRegistry();
const openingProjects = new Map();
let backend = null;
let releaseProfileLock = null;
const quitLifecycle = createQuitLifecycle({
  stopBackend: () => backend?.stop(),
  releaseProfileLock: () => releaseProfileLock?.(),
  quit: () => app.quit(),
  onError: error => console.error('MakeNovel shutdown error:', error),
});
let importing = false;
let sealing = false;
let delivering = false;
let creatingLesson = false;
const gameWindows = new Map();
const playerGames = new Map();
const manifestCli = config && (config.repoRoot
  ? path.join(config.repoRoot, 'integrations', 'game-manifest', 'cli.mjs')
  : path.join(process.resourcesPath, 'game-manifest', 'cli.mjs'));
const authorToolsRoot = config && (config.repoRoot
  ? path.join(config.repoRoot, 'integrations', 'author-tools')
  : path.join(process.resourcesPath, 'author-tools'));
const tools = new Map(Object.entries({
  'asset-credits': 'credits', 'figure-alignment': 'alignment', recovery: 'recovery',
  workbench: 'workbench', voice: 'voice', release: 'delivery',
}).map(([name, topic]) => [pathToFileURL(path.join(__dirname, name + '.html')).href, topic]));
const toolWindows = new Set();
const experience = config && createStudioExperience({ dataRoot: config.dataRoot, manifestCli, notify(event) {
  for (const win of [windows.library, ...windows.all().map(record => record.window)]) {
    if (win && !win.isDestroyed()) win.webContents.send('makenovel-experience', event);
  }
  if (event === 'theme') {
    nativeTheme.themeSource = experience.theme();
    for (const win of toolWindows) if (!win.isDestroyed()) win.webContents.send('makenovel-theme', experience.theme());
    handbook.syncTheme();
    createMenus();
  }
} });
const handbook = createHandbook({ BrowserWindow, host: 'studio', theme: () => experience.theme() });
const gamesRoot = () => path.join(authorDataRoot(), 'games');
function helpTopic(win) {
  if (isRoutePreview(win)) return 'routes';
  if (win === windows.library) return 'library';
  if ([...gameWindows.values()].includes(win)) return 'preview';
  return tools.get(win?.webContents.getURL()) || 'writing';
}
async function openHandbook(win = activeWindow(), topic) {
  if (!win || win.isDestroyed() || handbook.owns(win)) return;
  if (!topic) {
    topic = helpTopic(win);
    const url = win.webContents.getURL();
    // Only the trusted preloads know which dialog or tab is currently active.
    // Game windows never take part in this exchange.
    if (!win.webContents.isLoadingMainFrame() && (tools.get(url) === 'workbench' ||
      (windows.ownerOf(win)?.window === win && classifyNavigation(url, config.origin) === 'editor'))) {
      win.webContents.send('makenovel-context-help');
      return;
    }
  }
  if (isRoutePreview(win) || [...gameWindows.values()].includes(win)) return handbook.openGame(win, topic);
  return handbook.open(win, topic);
}
function observeLessonPack(gameName, hash) {
  if (!gameName || !experience.match(gamesRoot(), gameName)) return;
  // Reading tutorial progress must never turn a successful preview or export into a failure.
  void experience.observedPack(gamesRoot(), gameName, hash).catch(error => console.warn('练习进度暂未更新', error.message));
}

function focusWindow(win) {
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
}
function activeWindow() { return BrowserWindow.getFocusedWindow() || windows.library || windows.all()[0]?.window; }
function activeEditor(win = activeWindow()) {
  const owner = windows.ownerOf(win);
  if (owner) return owner;
  if (playerGames.has(win)) return windows.get(playerGames.get(win));
  if ([...gameWindows.values()].includes(win)) return null;
  return win === windows.library ? null : windows.active(win);
}
function dialogParent() { return activeWindow(); }
function reportError(title, error, parent = dialogParent()) {
  console.error(title, error);
  if (parent && !parent.isDestroyed()) void dialog.showMessageBox(parent, { type: 'error', title, message: error.message || String(error), buttons: ['知道了'] });
  else dialog.showErrorBox(title, error.message || String(error));
}
function menuAction(action) { return () => Promise.resolve().then(action).catch(error => {
  if (error.code !== 'ERR_ABORTED' && error.errno !== -3) reportError('MakeNovel', error);
}); }
function returnToEditor() {
  const selected = activeWindow();
  if (playerGames.has(selected) && !windows.ownerOf(selected)) {
    void openProject(playerGames.get(selected)).catch(error => reportError('打开作品失败', error, selected));
    return;
  }
  const current = activeEditor();
  if (current) focusWindow(current.window);
  else void openLibrary();
}
async function reloadActiveGame() {
  const win = activeWindow();
  if (!win || win.isDestroyed() || ![...gameWindows.values()].includes(win)) {
    throw new Error('请先切换到需要重新载入的独立游玩窗口。');
  }
  const choice = await dialog.showMessageBox(win, {
    type: 'question', title: '重新载入游玩窗口',
    message: '重新读取已保存的作品？',
    detail: '当前尚未存档的游玩位置会离开；已有存档保留。编辑器里未保存的修改不会进入游戏。',
    buttons: ['取消', '重新载入'], defaultId: 0, cancelId: 0,
  });
  if (choice.response === 1 && !win.isDestroyed()) win.webContents.reload();
}
function hasPendingWrite() {
  const workbench = require.cache[require.resolve('./workbench.cjs')]?.exports;
  const voice = require.cache[require.resolve('./voice-window.cjs')]?.exports;
  return importing || sealing || delivering || creatingLesson || hasReleaseWrite() || hasRecoveryWrite() || hasCreditsWrite() || hasAlignmentWrite()
    || Boolean(workbench?.hasWorkbenchWrite?.() || voice?.hasEditionWrite());
}
function authorDataRoot() { return backend?.status.activeUserDataRoot || config.authorData; }
async function verifiedAuthorDataRoot() {
  const status = await readProfileStatus(config.origin);
  if (path.resolve(status.configRoot).toLowerCase() !== config.authorData.toLowerCase() ||
    path.resolve(status.activeUserDataRoot).toLowerCase() !== authorDataRoot().toLowerCase()) {
    throw new Error('作品目录已发生变化，请重启程序后再操作。');
  }
  return status.activeUserDataRoot;
}
function getCurrentGame(win = activeWindow()) {
  const record = activeEditor(win);
  return record ? { name: record.gameName, url: withPreviewSession(`${config.origin}/games/${encodeURIComponent(record.gameName)}/`, record.previewSessionId), record } : null;
}
function showBlockedLink(parent = dialogParent()) {
  if (parent && !parent.isDestroyed()) void dialog.showMessageBox(parent, {
    type: 'info', title: '外部链接', message: '此链接不是本地作品页面，未在程序中打开。',
    detail: '编辑、预览和游玩均在 MakeNovel 程序窗口中进行。', buttons: ['知道了'],
  });
}

function secureSession(targetSession) {
  const allowedFullscreen = (permission, origin) => permission === 'fullscreen' && origin === config.origin;
  targetSession.setPermissionCheckHandler((_contents, permission, requestingOrigin) => allowedFullscreen(permission, requestingOrigin));
  targetSession.setPermissionRequestHandler((_contents, permission, callback, details) => {
    let origin = '';
    try { origin = new URL(details.requestingUrl).origin; } catch {}
    callback(allowedFullscreen(permission, origin));
  });
  targetSession.on('will-download', (_event, item) => {
    item.setSaveDialogOptions({
      title: '保存文件', defaultPath: path.join(app.getPath('downloads'), path.basename(item.getFilename())),
      properties: ['showOverwriteConfirmation', 'createDirectory'],
    });
  });
}

function attachWindowPolicy(win, kind) {
  const contents = win.webContents;
  const openPlayer = url => openGameWindow(url, windows.ownerOf(win));
  contents.setWindowOpenHandler(({ url }) => {
    const target = classifyNavigation(url, config.origin);
    if (target === 'game' || target === 'preview') openPlayer(url);
    else if (target === 'editor') {
      const gameUrl = currentGameUrl(url, config.origin);
      if (gameUrl) void openProject(decodeURIComponent(new URL(gameUrl).pathname.split('/')[2])).catch(error => reportError('打开作品失败', error, win));
      else void openLibrary();
    } else showBlockedLink(win);
    return { action: 'deny' };
  });
  const guard = createNavigationGuard({ origin: config.origin, kind, openGameWindow: openPlayer, showBlockedLink: () => showBlockedLink(win) });
  contents.on('will-navigate', guard);
  contents.on('will-redirect', guard);
  contents.on('will-attach-webview', event => event.preventDefault());
  contents.on('will-prevent-unload', event => {
    const choice = dialog.showMessageBoxSync(win, {
      type: 'warning', title: '仍有未保存的修改', message: '页面中有未保存的修改。是否离开？',
      detail: '选择“继续编辑”后，请先保存需要保留的内容。',
      buttons: ['继续编辑', '离开'], defaultId: 0, cancelId: 0,
    });
    if (choice === 1) event.preventDefault();
  });
  contents.on('render-process-gone', (_event, details) => {
    reportError('页面进程停止', new Error(`页面已停止（${details.reason}）。作品文件保留，可重新打开窗口或重启程序。`), win);
  });
}

function openGameWindow(rawUrl, record = activeEditor()) {
  if (!['game', 'preview'].includes(classifyNavigation(rawUrl, config.origin))) return;
  // A foreign project's link never inherits this editor's preview stream.
  const parsed = new URL(rawUrl);
  let linkedName;
  try { linkedName = decodeURIComponent(parsed.pathname.split('/')[2]); } catch { return; }
  if (classifyNavigation(rawUrl, config.origin) === 'game') {
    if (!record || linkedName.toLowerCase() !== record.gameName.toLowerCase()) record = windows.get(linkedName);
  }
  if (/^\/games\/[^/]+\/?$/.test(parsed.pathname)) parsed.pathname = parsed.pathname.replace(/\/?$/, '/');
  const url = withPreviewSession(parsed.href, record?.previewSessionId);
  const existing = gameWindows.get(url);
  if (existing && !existing.isDestroyed()) { focusWindow(existing); return existing; }
  const win = new BrowserWindow({
    title: 'MakeNovel · 游戏', width: 1280, height: 800, minWidth: 640, minHeight: 400,
    backgroundColor: '#111318', autoHideMenuBar: true, show: false,
    ...(fs.existsSync(config.icon) ? { icon: config.icon } : {}),
    webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true,
      webSecurity: true, partition: 'persist:makenovel-player' },
  });
  gameWindows.set(url, win);
  if (classifyNavigation(rawUrl, config.origin) === 'game') playerGames.set(win, linkedName);
  if (playerGames.has(win)) experience.watchPreview(win.webContents, gamesRoot(), linkedName, url);
  if (record) windows.attach(record, win);
  attachWindowPolicy(win, 'game');
  win.once('ready-to-show', () => win.show());
  win.on('closed', () => { gameWindows.delete(url); playerGames.delete(win); windows.detach(win); });
  void win.loadURL(url).catch(error => reportError('游戏窗口加载失败', error, win));
  return win;
}

function createEditorWindow(gameName = null) {
  const previewSessionId = gameName ? randomUUID() : '';
  const title = gameName ? `${gameName} · MakeNovel Studio` : '作品库 · MakeNovel Studio';
  const win = new BrowserWindow({
    title, width: 1500, height: 940, minWidth: 1000, minHeight: 680,
    backgroundColor: '#f5f6f8', show: false,
    ...(fs.existsSync(config.icon) ? { icon: config.icon } : {}),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true,
      additionalArguments: gameName ? [`--makenovel-project=${encodeURIComponent(gameName)}`, `--makenovel-preview-session=${previewSessionId}`] : [] },
  });
  if (gameName) windows.register(gameName, win, previewSessionId); else windows.setLibrary(win);
  win.once('ready-to-show', () => win.show());
  win.on('focus', () => { windows.noteFocus(win); createMenus(); });
  win.on('close', event => {
    if (hasPendingWrite()) {
      event.preventDefault();
      void dialog.showMessageBox(win, { type: 'info', message: '作品正在写入，请等待当前操作完成后关闭。', buttons: ['知道了'] });
    }
  });
  win.webContents.on('page-title-updated', event => { event.preventDefault(); win.setTitle(title); });
  // Compatibility for ordinary SPA links. Desktop-aware links invoke the bridge
  // before navigation; this fallback keeps older home pages from owning editors.
  let restoringRoute = false;
  win.webContents.on('did-navigate-in-page', (_event, url, isMainFrame) => {
    if (isMainFrame === false || restoringRoute) return;
    const destination = currentGameUrl(url, config.origin);
    const requested = destination ? decodeURIComponent(new URL(destination).pathname.split('/')[2]) : null;
    if ((requested || '').toLowerCase() === (gameName || '').toLowerCase()) return;
    restoringRoute = true;
    const previous = gameName ? projectEditorUrl(config.origin, gameName, previewSessionId) : config.origin;
    void win.loadURL(previous).then(() => requested ? openProject(requested) : openLibrary())
      .catch(error => reportError('打开作品失败', error, win)).finally(() => { restoringRoute = false; });
  });
  win.on('closed', () => {
    for (const child of windows.remove(win)) if (!child.isDestroyed()) child.close();
    if (windows.library === win) windows.setLibrary(null);
    createMenus();
  });
  attachWindowPolicy(win, 'editor'); createMenus();
  return win;
}

async function openLibrary() {
  if (windows.library) { focusWindow(windows.library); return windows.library; }
  const win = createEditorWindow();
  await win.loadURL(config.origin);
  return win;
}
async function openProject(gameName) {
  if (!validProjectName(gameName)) throw new Error('请选择一个有效的作品名称。');
  const existing = windows.get(gameName);
  if (existing) { experience.visit(gamesRoot(), gameName); focusWindow(existing.window); return existing.window; }
  const key = gameName.toLowerCase();
  if (openingProjects.has(key)) return openingProjects.get(key);
  const opening = (async () => {
    const root = await verifiedAuthorDataRoot();
    const gamePath = path.join(root, 'games', gameName);
    const info = await fs.promises.lstat(gamePath);
    if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('作品目录不可用。');
    const win = createEditorWindow(gameName);
    await win.loadURL(projectEditorUrl(config.origin, gameName, windows.get(gameName).previewSessionId));
    experience.visit(gamesRoot(), gameName);
    focusWindow(win); return win;
  })();
  openingProjects.set(key, opening);
  try { return await opening; } finally { openingProjects.delete(key); }
}

async function importWork() {
  const editorWindow = dialogParent();
  if (hasPendingWrite()) throw new Error('请先完成当前作品操作。');
  importing = true;
  try {
    const result = await dialog.showOpenDialog(editorWindow, {
      title: '导入作品文件夹（包含 game/config.txt）', properties: ['openDirectory'],
    });
    if (result.canceled) return;
    const imported = await importGame(result.filePaths[0], path.join(await verifiedAuthorDataRoot(), 'games'));
    experience.seen();
    windows.library?.webContents.send('makenovel-experience', 'catalog');
    const choice = await dialog.showMessageBox(editorWindow, {
      type: 'info', title: '作品已导入', message: `已复制“${imported.name}”，共 ${imported.fileCount} 个文件。`,
      detail: '原作品和现有作品未覆盖。打开作品前，请保存当前场景的修改。',
      buttons: ['留在当前页面', '打开导入的作品'], defaultId: 0, cancelId: 0,
    });
    if (choice.response === 1) await openProject(imported.name);
  } finally { importing = false; }
}

async function sealCurrentWork() {
  const editorWindow = dialogParent();
  if (hasPendingWrite()) throw new Error('请先完成当前作品操作。');
  const game = getCurrentGame();
  if (!game) throw new Error('请先在编辑器中打开要封存的作品。');
  sealing = true;
  try {
    const answer = await dialog.showMessageBox(editorWindow, {
      type: 'question', title: '封存作品版本',
      message: `为“${game.name}”生成当前文件的版本清单？`,
      detail: '请先保存场景。清单只记录已保存文件，后续导出将核对这些文件。修改后的版本与旧玩家进度分开保存，旧存档不会被删除。',
      buttons: ['取消', '生成版本清单'], defaultId: 0, cancelId: 0,
    });
    if (answer.response !== 1) return;
    const gameRoot = path.join(await verifiedAuthorDataRoot(), 'games', game.name);
    const result = await sealSavedGame({ node: config.nodePath, manifestCli, gameRoot, backupRoot: path.join(config.dataRoot, 'manifest-backups') });
    await dialog.showMessageBox(editorWindow, {
      type: 'info', title: '版本清单已生成', message: '封存完成。可以在“创作工具”中制作轻量作品包，或在编辑器中导出独立 EXE。',
      detail: `已记录 ${result.files} 个作品文件。${result.backupPath ? '\n更新前的版本清单已保存备份。' : ''}`, buttons: ['完成'],
    });
  } finally { sealing = false; }
}

async function packCurrentWork() {
  if (hasPendingWrite()) throw new Error('请先完成当前作品操作。');
  const game = getCurrentGame();
  if (!game) throw new Error('请先打开要打包的作品。');
  const win = game.record.window;
  const title = win.getTitle();
  delivering = true;
  try {
    const chosen = await dialog.showOpenDialog(win, {
      title: `选择《${game.name}》的作品包保存位置（使用已保存文件，需 MakeNovel Player 游玩）`,
      properties: ['openDirectory', 'createDirectory'], defaultPath: app.getPath('documents'),
      buttonLabel: '在这里制作作品包',
    });
    if (chosen.canceled) return;
    const result = await prepareGamePack({
      gamesRoot: path.join(await verifiedAuthorDataRoot(), 'games'), gameName: game.name, parent: chosen.filePaths[0],
      node: config.nodePath, manifestCli, backupRoot: path.join(config.dataRoot, 'manifest-backups'),
      progress: text => { win.setTitle(`MakeNovel Studio · ${text}`); win.setProgressBar(2); },
      confirmOffline: async options => {
        if (win.isDestroyed()) return 0;
        win.setProgressBar(-1);
        return (await dialog.showMessageBox(win, options)).response;
      },
      confirmSeal: async () => {
        const answer = await dialog.showMessageBox(win, {
          type: 'question', title: '封存并制作作品包', message: `《${game.name}》当前内容尚未封存。`,
          detail: '仅封存已保存的文件。改稿后的版本使用独立进度，旧版存档会保留。作品包需要 MakeNovel Player，不含播放器。',
          buttons: ['取消', '封存并制作'], defaultId: 1, cancelId: 0,
        });
        return answer.response === 1;
      },
    });
    if (!result) return;
    observeLessonPack(game.name, result.manifestHash);
    win.setProgressBar(-1);
    const size = result.bytes < 1048576 ? `${Math.ceil(result.bytes / 1024)} KiB` : `${(result.bytes / 1048576).toFixed(2)} MiB`;
    const answer = await dialog.showMessageBox(win, {
      type: 'info', title: '作品包已就绪', message: `《${result.title}》 · ${size} · 已核验 ${result.fileCount} 个文件`,
      detail: `${result.filename}\n\n把这一个文件发给玩家。使用 MakeNovel Player 打开，无需解压。需要定制引擎或独立运行时，请继续使用导出 EXE。\n\nSHA-256  ${result.sha256}`,
      buttons: ['完成', '定位作品包'], defaultId: 1, cancelId: 0,
    });
    if (answer.response === 1) shell.showItemInFolder(result.filename);
  } finally {
    delivering = false;
    if (!win.isDestroyed()) { win.setTitle(title); win.setProgressBar(-1); }
  }
}

async function deliverCurrentWork(format = 'directory') {
  const editorWindow = dialogParent();
  const originalTitle = editorWindow?.getTitle();
  if (hasPendingWrite()) throw new Error('作品正在写入，请等待当前操作完成。');
  const game = getCurrentGame();
  if (!game) throw new Error('请先打开要交付的作品。');
  delivering = true;
  try {
    const authorRoot = await verifiedAuthorDataRoot();
    const seal = await runTool(config.nodePath, manifestCli, ['verify', '--game', path.join(authorRoot, 'games', game.name)]);
    if (seal.verified !== true) throw new Error('请先保存并封存当前作品，再导出 EXE。');
    const verified = await findLatestExport({ exportRoot: path.join(authorRoot, 'Exported_Games'),
      gameName: game.name, seal, shellRoot: path.join(config.backendRoot, 'assets/templates/WebGAL_Electron_Template'),
      asar: require(require.resolve('@electron/asar', { paths: [config.backendRoot] })) });
    const chosen = await dialog.showOpenDialog(editorWindow, {
      title: format === 'zip' ? '选择游戏 ZIP 的保存位置（同时保留完整目录副本）' : '选择 Windows 游戏的交付位置（将在其中新建完整目录）',
      properties: ['openDirectory', 'createDirectory'], defaultPath: app.getPath('documents'),
    });
    if (chosen.canceled) return;
    const gamesRoot = path.join(authorRoot, 'games');
    await checkDeliveryDirectory(manifestCli, chosen.filePaths[0], gamesRoot);
    editorWindow.setTitle(format === 'zip' ? 'MakeNovel Studio · 正在生成与核验游戏 ZIP' : 'MakeNovel Studio · 正在复制与核验游戏');
    if (format === 'zip') {
      const { deliverZip } = require('./deliver-zip.cjs');
      const result = await deliverZip({ verified, parent: chosen.filePaths[0], logRoot: config.logRoot, gamesRoot,
        archiver: require(require.resolve('archiver', { paths: [config.backendRoot] })),
        yauzl: require(require.resolve('yauzl', { paths: [config.backendRoot] })) });
      const answer = await dialog.showMessageBox(editorWindow, {
        type: 'info', title: '游戏 ZIP 已就绪', message: `已逐文件核验 ${result.fileCount} 个游戏文件。`,
        detail: `ZIP：${result.zip}\n\n可分发这个 ZIP。玩家解压整个文件夹后双击 WebGAL.exe，无需 Studio、Node 或浏览器。\n保留了完整目录副本及使用说明。\n校验 SHA256：${result.zipSha256}`,
        buttons: ['完成', '定位 ZIP 文件'], defaultId: 0, cancelId: 0,
      });
      if (answer.response === 1) shell.showItemInFolder(result.zip);
      return;
    }
    const result = await deliverExport({ verified, parent: chosen.filePaths[0], logRoot: config.logRoot, gamesRoot });
    const answer = await dialog.showMessageBox(editorWindow, {
      type: 'info', title: 'Windows 游戏已交付', message: `已复制并核对 ${result.fileCount} 个文件。`,
      detail: `交付目录：${result.destination}\n\n运行其中的 WebGAL.exe。分发时请保留完整文件夹。\n原导出和原收据保持不变。\n核验记录：${result.reportPath}`,
      buttons: ['完成', '打开交付目录'], defaultId: 0, cancelId: 0,
    });
    if (answer.response === 1) {
      const error = await shell.openPath(result.destination);
      if (error) await dialog.showMessageBox(editorWindow, { type: 'warning', title: '游戏已交付，目录未打开',
        message: '文件复制与核验已成功，但文件资源管理器未能打开目标。',
        detail: `交付目录：${result.destination}\n${error}`, buttons: ['知道了'] });
    }
  } catch (error) {
    const reason = error.stderr ? String(error.stderr).trim() : error.message;
    throw new Error(`无法交付当前作品。请先保存、封存并成功导出 Windows EXE。\n${reason}`);
  } finally {
    delivering = false;
    if (editorWindow && !editorWindow.isDestroyed()) editorWindow.setTitle(originalTitle);
  }
}

function openProjectWorkbench(record, destination = {}) {
  if (!record) throw new Error('请先打开所属作品的编辑窗口。');
  const win = require('./workbench.cjs').openWorkbench({ parent: record.window, origin: config.origin,
    authorToolsRoot, nodeExecutable: config.nodePath, currentGame: record.gameName, ...destination });
  if (!record.children.has(win)) {
    windows.attach(record, win);
    win.once('closed', () => windows.detach(win));
  }
  return win;
}
function openRelease(record) {
  if (!record) throw new Error('请先在编辑器中打开要发布的作品。');
  const parent = record.window, gameName = record.gameName;
  const win = openReleaseWindow({
    parent, gameName, manifestCli, origin: config.origin, nodePath: config.nodePath, toolsRoot: authorToolsRoot,
    backend: config.backendRoot, logRoot: config.logRoot, backupRoot: path.join(config.dataRoot, 'manifest-backups'),
    verifiedAuthorDataRoot, hasPendingWrite, observePack: observeLessonPack,
    navigate(tool, row, workspaceId) {
      if (tool === 'editor') return focusWindow(parent);
      if (tool === 'credits') return openCreditsWindow({ parent, gameName, origin: config.origin,
        authorToolsRoot, verifiedAuthorDataRoot, hasPendingWrite });
      if (tool === 'assets') return openProjectWorkbench(record, { assetTarget: row.where });
      const sourceTarget = row?.revision && row.where.startsWith('game/scene/')
        ? { path: row.where, line: row.line, revision: row.revision, workspaceId, gameName } : undefined;
      return openProjectWorkbench(record, { sourceTarget });
    },
  });
  if (!record.children.has(win)) {
    windows.attach(record, win);
    win.once('closed', () => windows.detach(win));
  }
  return win;
}
function createMenus() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: '作品', submenu: [
      { label: '作品库 · 打开其他作品', accelerator: 'CmdOrCtrl+Shift+H', click: menuAction(openLibrary) },
      { label: '导入作品文件夹…', click: menuAction(importWork) },
      { label: '作品恢复仓…', click: menuAction(() => {
        const record = getCurrentGame()?.record;
        const parent = record?.window || windows.library;
        if (!parent) throw new Error('请先打开作品库或编辑窗口。');
        openRecoveryWindow({ parent, gameName: record?.gameName || null, verifiedAuthorDataRoot,
          profileRoot: config.dataRoot, openProject, hasPendingWrite });
      }) },
      { label: '打开作品库', click: menuAction(async () => {
        const error = await shell.openPath(path.join(await verifiedAuthorDataRoot(), 'games'));
        if (error) throw new Error(error);
      }) },
      { type: 'separator' }, { role: 'close', label: '关闭当前窗口' },
      { label: '退出 MakeNovel', accelerator: 'CmdOrCtrl+Q', click: () => app.quit() },
    ] },
    { label: '编辑', submenu: [
      { role: 'undo', label: '撤销' }, { role: 'redo', label: '重做' }, { type: 'separator' },
      { role: 'cut', label: '剪切' }, { role: 'copy', label: '复制' }, { role: 'paste', label: '粘贴' }, { role: 'selectAll', label: '全选' },
    ] },
    { label: '创作工具', submenu: [
      { label: '配音交接…', click: menuAction(() => {
        const record = getCurrentGame()?.record;
        if (!record) throw new Error('请先打开需要配音的作品。');
        const win = require('./voice-window.cjs').openVoiceWindow({
          parent: record.window, gameName: record.gameName, origin: config.origin, authorToolsRoot, verifiedAuthorDataRoot,
          hasPendingWrite, openProject,
        });
        if (!record.children.has(win)) {
          windows.attach(record, win);
          win.once('closed', () => windows.detach(win));
        }
      }) },
      { label: '作品检查与创作提案…', accelerator: 'CmdOrCtrl+Shift+K', click: menuAction(() => openProjectWorkbench(getCurrentGame()?.record)) },
      { label: '素材管理…', click: menuAction(() => openProjectWorkbench(getCurrentGame()?.record, { assetTarget: { mode: 'manage' } })) },
      { label: '立绘差分对齐…', click: menuAction(() => {
        const record = getCurrentGame()?.record;
        if (!record) throw new Error('请先打开要校准立绘的作品。');
        openAlignmentWindow({parent:record.window, gameName:record.gameName, origin:config.origin, backendRoot:config.backendRoot,
          authorToolsRoot, verifiedAuthorDataRoot, hasPendingWrite});
      }) },
      { label: '素材署名与发行清单…', click: menuAction(() => {
        const record = getCurrentGame()?.record;
        if (!record) throw new Error('请先打开要登记素材的作品。');
        openCreditsWindow({ parent: record.window, gameName: record.gameName, origin: config.origin,
          authorToolsRoot, verifiedAuthorDataRoot, hasPendingWrite });
      }) },
      { label: '在作品中查找剧本…', accelerator: 'CmdOrCtrl+Shift+F', click: menuAction(() => openProjectWorkbench(getCurrentGame()?.record, { openSearch: true })) },
      { type: 'separator' },
      { label: '发布作品…', click: menuAction(() => openRelease(getCurrentGame()?.record)) },
      { label: '封存当前作品版本…', click: menuAction(sealCurrentWork) },
      { label: '制作当前作品的轻量作品包…', click: menuAction(packCurrentWork) },
      { label: '交付当前作品的 Windows 游戏…', click: menuAction(() => deliverCurrentWork()) },
      { label: '制作当前作品的游戏 ZIP…', click: menuAction(() => deliverCurrentWork('zip')) },
    ] },
    { label: '游玩', submenu: [
      { label: '在独立窗口游玩当前作品', accelerator: 'F6', click: menuAction(() => {
        const game = getCurrentGame();
        if (!game) throw new Error('请先打开一个作品，或在作品首页点击游玩。');
        openGameWindow(game.url);
      }) },
      { label: '返回编辑器', accelerator: 'F7', click: returnToEditor },
      { label: '重新载入当前游玩窗口…', accelerator: 'F8', click: menuAction(reloadActiveGame) },
      { label: '全屏 / 窗口', accelerator: 'F11', click: () => { const win = activeWindow(); if (win) win.setFullScreen(!win.isFullScreen()); } },
    ] },
    { label: '窗口', submenu: [
      { label: '作品库', click: menuAction(openLibrary) },
      { label: '外观', submenu: [['system', '跟随系统'], ['light', '浅色'], ['dark', '深色']].map(([value, label]) => ({
        label, type: 'radio', checked: experience.theme() === value, click: () => experience.theme(value),
      })) },
      ...windows.all().map(record => ({ label: record.gameName, click: () => focusWindow(record.window) })),
    ] },
    { label: '帮助', submenu: [
      { label: '当前页面帮助', accelerator: 'F1', click: menuAction(() => openHandbook()) },
      { label: '帮助中心', click: menuAction(() => openHandbook(activeWindow(), 'home')) },
      { label: '新手教程', click: menuAction(async () => {
        const win = activeWindow();
        const record = windows.ownerOf(win);
        if (record?.window === win) {
          if (experience.match(gamesRoot(), record.gameName)) win.webContents.send('makenovel-experience', 'reopen');
          else await openHandbook(win, 'getting-started');
        } else {
          const library = await openLibrary();
          library.webContents.send('makenovel-experience', 'reopen');
        }
      }) },
      { label: '快捷键', click: menuAction(() => openHandbook(activeWindow(), 'shortcuts')) },
      { label: '常见问题与恢复', click: menuAction(() => openHandbook(activeWindow(), 'troubleshooting')) },
      { type: 'separator' },
      { label: '打开日志目录', click: menuAction(() => shell.openPath(config.logRoot)) },
      { label: '页面开发工具', accelerator: 'CmdOrCtrl+F12', click: () => activeWindow()?.webContents.toggleDevTools() },
      { label: '关于 MakeNovel', click: menuAction(() => dialog.showMessageBox(dialogParent(), {
        type: 'info', title: 'MakeNovel Studio', message: `MakeNovel Studio ${app.getVersion()}`,
        detail: `基于 WebGAL 与 Terre 的桌面创作工具。\n作品目录：${config.authorData}\n\n保存后可在创作工具中制作轻量作品包，供 MakeNovel Player 打开。也可以封存版本后在编辑器中导出独立 EXE。\n本地服务仅监听 127.0.0.1:${config.port}。`, buttons: ['知道了'],
      })) },
    ] },
  ]));
}

function trustedEditor(event) {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win || (win !== windows.library && windows.ownerOf(win)?.window !== win)
    || event.senderFrame !== event.sender.mainFrame || classifyNavigation(event.senderFrame.url, config.origin) !== 'editor') {
    throw new Error('Untrusted desktop caller');
  }
  return win;
}
if (config && app.requestSingleInstanceLock()) {
  app.on('browser-window-created', (_event, win) => {
    if (handbook.owns(win)) return;
    // Monaco handles F1 before the application menu can see its accelerator.
    // Bind at the window boundary, including previews and menu-less tools.
    handbook.bind(win, () => { void openHandbook(win).catch(error => reportError('帮助中心', error, win)); });
    win.webContents.once('did-finish-load', () => {
      if (!tools.has(win.webContents.getURL())) return;
      toolWindows.add(win);
      win.once('closed', () => toolWindows.delete(win));
      win.webContents.send('makenovel-theme', experience.theme());
    });
  });
  function trustedTool(event) {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win || event.senderFrame !== event.sender.mainFrame || !tools.has(event.senderFrame.url) ||
        win.webContents.getURL() !== event.senderFrame.url) throw new Error('未知的工具窗口。');
    return win;
  }
  ipcMain.handle('makenovel-workbench-help', (event, topic) => {
    const win = trustedTool(event);
    if (tools.get(event.senderFrame.url) !== 'workbench') throw new Error('请在作品工作台打开帮助。');
    return openHandbook(win, topic || 'workbench');
  });
  ipcMain.handle('makenovel-tool-theme', (event, value, initial) => {
    trustedTool(event);
    return experience.theme(value, initial === true);
  });
  ipcMain.handle('makenovel-studio', async (event, action, value) => {
    const win = trustedEditor(event), game = windows.ownerOf(win)?.gameName;
    const root = gamesRoot();
    if (action === 'state') return experience.describe(root, game);
    if (action === 'theme') return experience.theme(value);
    if (action === 'initialTheme') return experience.theme(value, true);
    if (action === 'help') return openHandbook(win, value);
    if (game) {
      if (action === 'stagePlans' || action === 'stageMarks' || action === 'alignment') {
        const current = getCurrentGame(win);
        if (!current || current.name !== game) throw new Error('请重新打开当前作品。');
        const settings = { gameName: game, origin: config.origin, authorToolsRoot, backendRoot: config.backendRoot };
        if (action === 'alignment') {
          openAlignmentWindow({ ...settings, parent: win, verifiedAuthorDataRoot, hasPendingWrite });
          return;
        }
        const projectDir = path.join(await verifiedAuthorDataRoot(), 'games', game);
        return readStageAlignment(win, { ...settings, projectDir, action, value });
      }
      if (action === 'publish') { openRelease(windows.ownerOf(win)); return; }
      if (action === 'workbench') { await openProjectWorkbench(windows.ownerOf(win)); return; }
      if (action === 'play') {
        const current = getCurrentGame(win);
        if (!current || current.name !== game) throw new Error('请重新打开当前作品。');
        openGameWindow(current.url, current.record);
        return;
      }
      if (action === 'check') return experience.progress(root, game);
      if (action === 'step') {
        await experience.change(root, game, value?.action, value?.step);
        return experience.describe(root, game);
      }
      throw new Error('请在作品库管理练习。');
    }
    if (action === 'seen') { experience.seen(); return; }
    if (action === 'list') { experience.list(value); return; }
    if (action === 'import') return importWork();
    if (action !== 'resume' && action !== 'create') throw new Error('未知的作品库操作。');
    if (hasPendingWrite()) throw new Error('另一个操作尚未完成，请稍后再试。');
    creatingLesson = true;
    try {
      const games = path.join(await verifiedAuthorDataRoot(), 'games');
      if (action === 'resume') {
        const name = await experience.resume(games, value);
        await openProject(name);
        return true;
      }
      const info = await lessonInfo({ gamesRoot: games, gameName: value });
      if (info.exists) throw new Error('已有同名作品，请换个名字。原工程已保留。');
      const answer = await dialog.showMessageBox(win, {
        type: 'question', title: '新建练习项目', message: `创建练习项目“${info.gameName}”？`,
        detail: [info.destination, '', `含 1 张背景、2 张立绘和署名说明，约 ${(info.bytes / 1048576).toFixed(1)} MiB。`,
          '新项目将接替当前练习进度。已有项目会保留。'].join('\n'),
        buttons: ['取消', '创建并打开'], defaultId: 1, cancelId: 0,
      });
      if (answer.response !== 1) return false;
      if (win.isDestroyed() || games !== path.join(await verifiedAuthorDataRoot(), 'games')) throw new Error('请重新核对作品库。');
      const created = await createLessonProject({ gamesRoot: games, gameName: value });
      experience.start(games, created);
      win.webContents.send('makenovel-experience', 'catalog');
      await openProject(created.gameName);
      return true;
    } finally { creatingLesson = false; }
  });
  app.on('second-instance', () => { focusWindow(activeWindow()); });
  ipcMain.handle('makenovel-window-context', event => {
    const win = trustedEditor(event), record = windows.ownerOf(win);
    return { kind: record ? 'editor' : 'library', gameName: record?.gameName || '', previewSessionId: record?.previewSessionId || '' };
  });
  ipcMain.handle('makenovel-open-project', async (event, name) => {
    trustedEditor(event); await openProject(name); return { opened: true, gameName: name };
  });
  ipcMain.handle('makenovel-open-asset-manager', (event, assetPath, mode) => {
    const record = windows.ownerOf(trustedEditor(event));
    if (typeof assetPath !== 'string' || !/^game\/(background|figure|bgm|se|vocal|video)\/.+/.test(assetPath)
      || assetPath.split('/').some(part => !part || part.startsWith('.') || part.includes('\\'))) throw new Error('请选择作品里的素材文件。');
    openProjectWorkbench(record, { assetTarget: mode === 'folder' ? { mode, path: assetPath } : assetPath });
    return { opened: true };
  });
  ipcMain.handle('makenovel-open-library', async event => {
    trustedEditor(event); await openLibrary(); return { opened: true };
  });
  ipcMain.handle('makenovel-select-directory', async (event, defaultPath) => {
    const win = trustedEditor(event);
    if (win !== windows.library || windows.all().length > 0 || gameWindows.size > 0) throw new Error('请先关闭所有作品编辑和游玩窗口，再从作品库设置数据目录。');
    const result = await dialog.showOpenDialog(win, {
      title: '选择数据目录', properties: ['openDirectory', 'createDirectory'],
      ...(typeof defaultPath === 'string' && path.isAbsolute(defaultPath) ? { defaultPath } : {}),
    });
    return result.canceled ? null : result.filePaths[0];
  });
  app.whenReady().then(async () => {
    app.setAppUserModelId('com.makenovel.studio');
    nativeTheme.themeSource = experience.theme();
    secureSession(session.defaultSession);
    secureSession(session.fromPartition('persist:makenovel-player'));
    const library = createEditorWindow();
    await library.loadURL(pathToFileURL(path.join(__dirname, 'startup.html')).href);
    if (config.repoRoot && config.port !== 3001) {
      const existing = await readProfileStatus('http://127.0.0.1:3001').catch(() => null);
      if (existing?.configRoot && path.resolve(existing.configRoot).toLowerCase() === config.authorData.toLowerCase()) {
        throw new Error('同一作品库的开发服务仍在运行。请先执行 npm run editor:stop，再启动桌面程序。');
      }
    }
    releaseProfileLock = acquireProfileLock(config.authorData);
    backend = await startBackend(config, { manifestCli, onExit: result => {
      if (!quitLifecycle.finishing) reportError('编辑服务已停止',
        new Error(`编辑服务意外退出（${result.code ?? result.signal}）。请先复制尚未保存的文字，再重启程序。\n日志：${result.logFile}`));
    } });
    if (library.isDestroyed()) { await backend.stop(); return; }
    await library.loadURL(config.origin);
    fs.writeFileSync(path.join(config.dataRoot, 'session.json'), JSON.stringify({
      pid: process.pid, backendPid: backend.child.pid, startedAt: new Date().toISOString(),
      origin: config.origin, authorData: config.authorData, backendEntry: config.backendEntry, logFile: backend.logFile,
    }, null, 2));
  }).catch(error => { reportError('MakeNovel 启动失败', error); app.quit(); });
} else if (config) app.quit();

app.on('before-quit', event => {
  if (hasPendingWrite()) {
    event.preventDefault();
    void dialog.showMessageBox(dialogParent(), { type: 'info', message: '作品正在写入，请等待当前操作完成后退出。', buttons: ['知道了'] });
  }
});
app.on('window-all-closed', () => app.quit());
app.on('will-quit', quitLifecycle.handleWillQuit);

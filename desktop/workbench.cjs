const path = require('node:path');
const { checkEditorSaved } = require('./editor-state.cjs');
const fs = require('node:fs/promises');
const { spawn } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const { WorkbenchSession } = require('./workbench-session.cjs');
const { previewKey, createRoutePlan, openRouteWindow } = require('./route-preview.cjs');
const { DialogueBatch } = require('./dialogue-batch.cjs');
const replacementActions = new Set(['replace-preview', 'replace-history', 'replace-apply', 'replace-undo']);
const writingWindows = new Set();
const confirmingWindows = new Set();
const hasWorkbenchWrite = () => writingWindows.size > 0 || confirmingWindows.size > 0;
const workbenchWindows = new Map();
const initialDestinations = new WeakMap();
const initializedWindows = new WeakSet();
function showDestination(win, destination) {
  if (!destination.assetTarget && !destination.openSearch && !destination.sourceTarget) return;
  if (!initializedWindows.has(win)) initialDestinations.set(win, destination);
  else if (destination.assetTarget) win.webContents.send('makenovel-workbench-asset', destination.assetTarget);
  else if (destination.sourceTarget) win.webContents.send('makenovel-workbench-source', destination.sourceTarget);
  else win.webContents.send('makenovel-workbench-search');
}

function openWorkbench({ parent, origin, authorToolsRoot, nodeExecutable, currentGame, assetTarget, openSearch, sourceTarget }) {
  const { BrowserWindow, Menu, ipcMain, dialog } = require('electron');
  if (!parent || parent.isDestroyed()) throw new Error('请先打开所属作品的编辑窗口。');
  const workbenchWindow = workbenchWindows.get(parent);
  if (workbenchWindow && !workbenchWindow.isDestroyed()) {
    showDestination(workbenchWindow, { assetTarget, openSearch, ...(sourceTarget && { sourceTarget }) });
    if (workbenchWindow.isMinimized()) workbenchWindow.restore();
    workbenchWindow.show();
    workbenchWindow.focus();
    return workbenchWindow;
  }
  const page = pathToFileURL(path.join(__dirname, 'workbench.html')).href;
  // A top-level window is independently selectable from the Windows taskbar
  // and Alt+Tab. An Electron parent would make it an owned utility window.
  const win = new BrowserWindow({ width: 1160, height: 820, minWidth: 820, minHeight: 600,
    show: false, skipTaskbar: false,
    title: `${currentGame} · MakeNovel 工作台`, backgroundColor: '#f5f6f8',
    webPreferences: { preload: path.join(__dirname, 'workbench-preload.cjs'), nodeIntegration: false, contextIsolation: true, sandbox: true } });
  workbenchWindows.set(parent, win);
  showDestination(win, { assetTarget, openSearch, ...(sourceTarget && { sourceTarget }) });
  win.webContents.on('page-title-updated', event => { event.preventDefault(); win.setTitle(`${currentGame} · MakeNovel 工作台`); });
  let commitPending = false;
  const focusEditor = () => {
    if (win.isDestroyed() || workbenchWindows.get(parent) !== win) throw Object.assign(new Error('工作台窗口已经关闭。'), { code: 'WORKBENCH_CLOSED' });
    if (commitPending || writingWindows.has(win)) throw Object.assign(new Error('请先完成或取消提交确认，等待写入结果后再返回编辑器。'), { code: 'WORKBENCH_BUSY' });
    if (!parent || parent.isDestroyed()) throw Object.assign(new Error('编辑器窗口已关闭，工作台内容仍保留。'), { code: 'EDITOR_UNAVAILABLE' });
    if (parent.isMinimized()) parent.restore();
    parent.show(); parent.focus();
    return { focused: true };
  };
  win.setMenu(Menu.buildFromTemplate([
    { label: '编辑', submenu: [
      { role: 'undo', label: '撤销' }, { role: 'redo', label: '重做' }, { type: 'separator' },
      { role: 'cut', label: '剪切' }, { role: 'copy', label: '复制' },
      { role: 'paste', label: '粘贴' }, { role: 'selectAll', label: '全选' },
      { type: 'separator' },
      { label: '在作品中查找剧本…', accelerator: 'CmdOrCtrl+Shift+F', click: () => showDestination(win, { openSearch: true }) },
    ] },
    { label: '窗口', submenu: [
      { label: '返回编辑器', accelerator: 'F7', click: () => {
        try { focusEditor(); }
        catch (error) { if (error.code !== 'WORKBENCH_BUSY' && error.code !== 'WORKBENCH_CLOSED') void dialog.showMessageBox(win, { type: 'info', message: error.message, buttons: ['知道了'] }); }
      } },
      { role: 'close', label: '关闭创作工具' },
      { role: 'quit', label: '退出 MakeNovel' },
    ] },
  ]));
  win.once('ready-to-show', () => { win.show(); win.focus(); });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', event => event.preventDefault());
  const children = new Set();
  const run = (action, value) => new Promise((resolve, reject) => {
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; delete env.NODE_OPTIONS;
    const child = spawn(nodeExecutable, [path.join(__dirname, 'workbench-runner.mjs'), authorToolsRoot], { windowsHide: true, env, stdio: ['pipe', 'pipe', 'pipe'] });
    children.add(child);
    const parts = []; let size = 0, stderr = '', failure;
    const timer = setTimeout(() => { failure = new Error('工具请求超时，请重新读取作品核对结果。'); child.kill(); },
      ['asset-preview', 'asset-commit'].includes(action) ? 195000 : action.startsWith('asset-') ? 75000 : 60000);
    // Batch preparation returns both source revisions for the reviewed scenes.
    const outputLimit = (action === 'replace-prepare' ? 64 : 20) * 1024 * 1024;
    child.stdout.on('data', chunk => { size += chunk.length; if (size > outputLimit) { failure = new Error(action === 'replace-prepare' ? '本批场景源码过大，请减少所选场景再应用。' : '工具响应过大。'); child.kill(); } else parts.push(chunk); });
    child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-4000); });
    child.on('error', error => { failure = error; });
    child.on('close', () => {
      clearTimeout(timer); children.delete(child);
      if (failure) return reject(failure);
      try {
        const response = JSON.parse(Buffer.concat(parts).toString('utf8'));
        if (!response.ok) return reject(Object.assign(new Error(response.error.message), response.error));
        resolve(response.result);
      } catch { reject(new Error('工具未返回有效结果。' + stderr)); }
    });
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify({ action, origin, value }));
  });
  const session = new WorkbenchSession(run);
  const replacements = new DialogueBatch(run, () => path.join(require('electron').app.getPath('userData'), 'dialogue-batches'));
  let handling = false;
  // One unique channel per window, and both WebContents + main-frame URL are checked.
  const channel = 'makenovel-workbench-' + win.webContents.id;
  ipcMain.handle(channel, async (event, { action, value } = {}) => {
    if (win.isDestroyed() || workbenchWindows.get(parent) !== win || event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame || event.senderFrame.url !== page) throw new Error('不允许的工具来源。');
    if (action === 'return-editor') {
      try { return { ok: true, result: focusEditor() }; }
      catch (error) { return { ok: false, error: { code: error.code || 'WORKBENCH_ERROR', message: error.message } }; }
    }
    if (action === 'discard') {
      if (writingWindows.has(win)) return { ok: false, error: { code: 'WORKBENCH_COMMITTING', message: '请等待写入完成。' } };
      replacements.discard();
      try { return { ok: true, result: await session.perform('discard') }; }
      catch (error) { return { ok: false, error: { code: error.code || 'WORKBENCH_ERROR', message: error.message } }; }
    }
    if (handling) return { ok: false, error: { code: 'WORKBENCH_BUSY', message: '操作正在进行，请稍候。' } };
    handling = true;
    const epoch = session.epoch;
    try {
      if (action === 'init') {
        initializedWindows.add(win);
        const destination = initialDestinations.get(win);
        initialDestinations.delete(win);
        return { ok: true, result: { currentGame, pinnedGame: currentGame, origin, ...destination } };
      }
      if (action === 'import') {
        const chosen = await dialog.showOpenDialog(win, { title: '打开 AI 创作提案', filters: [{ name: 'MakeNovel 提案', extensions: ['json'] }], properties: ['openFile'] });
        if (chosen.canceled) return { ok: true, result: null };
        session.assertCurrent(epoch);
        const stat = await fs.stat(chosen.filePaths[0]);
        if (!stat.isFile() || stat.size > 16 * 1024 * 1024) throw new Error('提案必须是 16 MiB 以内的 JSON 文件。');
        const bytes = await fs.readFile(chosen.filePaths[0]);
        if (bytes.length > 16 * 1024 * 1024) throw new Error('提案文件过大。');
        session.assertCurrent(epoch);
        value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\uFEFF/, ''));
      }
      const requestedGame = value?.gameName;
      if ((replacementActions.has(action) || ['source', 'scenes', 'inspect', 'search-story', 'asset-references', 'asset-catalog', 'asset-preview', 'run-story', 'preview-route', 'propose', 'import'].includes(action)) && requestedGame !== currentGame) {
        throw Object.assign(new Error('此工作台只操作所属作品。请从另一作品的编辑窗口打开它的工作台。'), { code: 'WORKBENCH_PROJECT_MISMATCH' });
      }
      if (action === 'preview-route') {
        const report = await session.perform('run-story', { ...value.input, gameName: currentGame });
        session.assertCurrent(epoch);
        const plan = createRoutePlan(report, value);
        await openRouteWindow({ BrowserWindow, parent: win, origin, gameName: currentGame, plan });
        return { ok: true, result: { opened: true } };
      }
      if (replacementActions.has(action)) {
        const write = action === 'replace-apply' || action === 'replace-undo';
        if (write) writingWindows.add(win);
        try {
          const result = await replacements.perform(action, value);
          session.assertCurrent(epoch);
          if (write && (result.applied || result.issues.length)) {
            session.validatedHash = null;
            session.clearAssetPlan();
          }
          return { ok: true, result };
        } finally { if (write) writingWindows.delete(win); }
      }
      let replacementName;
      if (action === 'asset-preview') {
        await session.perform('asset-cancel');
        const { gameName, path: targetPath, operation, expectedWorkspaceId, destination, moveId, mappings } = value;
        value = { gameName, path: targetPath, operation, expectedWorkspaceId };
        if (operation === 'move' || operation === 'move-folder') value.destination = destination;
        if (operation === 'move-batch') value.mappings = mappings;
        if (operation === 'undo-move') value.moveId = moveId;
        if (operation === 'replace') {
          const extension = path.extname(targetPath).toLowerCase();
          if (!extension) throw new Error('目标素材没有可识别的文件扩展名。');
          const formats = ['.jpg', '.jpeg'].includes(extension) ? ['jpg', 'jpeg'] : [extension.slice(1)];
          const chosen = await dialog.showOpenDialog(win, { title: '选择替换素材', filters: [{ name: '同格式素材', extensions: formats }], properties: ['openFile'] });
          if (chosen.canceled) return { ok: true, result: null };
          session.assertCurrent(epoch);
          const filename = chosen.filePaths[0];
          if (!formats.includes(path.extname(filename).slice(1).toLowerCase())) throw new Error('请选择与目标格式相同的素材文件。');
          const file = await fs.open(filename, 'r');
          try {
            const stat = await file.stat();
            if (!stat.isFile() || !stat.size || stat.size > 16 * 1024 * 1024) throw new Error('替换素材须为 16 MiB 以内的非空文件。');
            const bytes = await file.readFile();
            if (bytes.length !== stat.size) throw new Error('所选文件在读取期间变化，请重新选择。');
            value.contentBase64 = bytes.toString('base64');
          } finally { await file.close(); }
          replacementName = path.basename(filename);
        }
      }
      if (action === 'asset-export') {
        const report = session.assetReport;
        if (!report || report.planHash !== value?.planHash) throw new Error('请重新预览素材更改。');
        const chosen = await dialog.showSaveDialog(win, { title: '导出素材检查清单', defaultPath: 'makenovel-assets-' + report.planHash.slice(0, 8) + '.json',
          filters: [{ name: 'JSON', extensions: ['json'] }] });
        if (chosen.canceled) return { ok: true, result: null };
        session.assertCurrent(epoch);
        try { await fs.writeFile(chosen.filePath, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' }); }
        catch (error) { if (error.code === 'EEXIST') throw new Error('文件已存在，请选择新名称。'); throw error; }
        return { ok: true, result: { saved: true } };
      }
      if (action === 'export') {
        if (!session.proposal) throw new Error('请先生成或打开提案。');
        const chosen = await dialog.showSaveDialog(win, { title: '另存创作提案', defaultPath: 'makenovel-proposal.json', filters: [{ name: 'JSON', extensions: ['json'] }] });
        if (chosen.canceled) return { ok: true, result: null };
        session.assertCurrent(epoch);
        try { await fs.writeFile(chosen.filePath, JSON.stringify(session.proposal, null, 2) + '\n', { flag: 'wx' }); }
        catch (error) { if (error.code === 'EEXIST') throw new Error('目标文件已存在，请使用新的文件名保存提案。'); throw error; }
        return { ok: true, result: { saved: true } };
      }
      const writing = action === 'commit' || action === 'asset-commit';
      if (writing) {
        commitPending = true;
        confirmingWindows.add(win);
        let prompt = { title: '提交已审阅的提案', message: '将当前提案写入作品源码？', detail: '请先保存编辑器中的修改。提交会重新检查版本与素材；成功后请重新打开该场景，并重新封存作品后导出。', buttons: ['取消', '提交提案'] };
        if (action === 'asset-commit') {
          const plan = session.assetPlan;
          if (!plan || plan.hash !== value?.planHash) throw new Error('请重新预览本次素材更改。');
          if (plan.destination) {
            await checkEditorSaved(ipcMain, parent);
            session.assertCurrent(epoch);
            const undo = plan.input.operation === 'undo-move';
            const [from, to] = undo ? [plan.destination, plan.input.path] : [plan.input.path, plan.destination];
            const verb = undo ? '恢复原路径' : plan.kind === 'folder' ? '移动目录' : '移动素材';
            const names = plan.kind === 'batch' ? '' : from + '\n→ ' + to + '\n';
            prompt = { title: '确认素材更改', message: verb + '并更新引用？',
              detail: names + (plan.count ? plan.count + ' 个素材 · ' : '') + plan.files.length + ' 个引用文件', buttons: ['取消', verb] };
          } else {
            const verb = plan.input.operation === 'replace' ? '替换' : '删除';
            const detail = plan.input.operation === 'delete' ? plan.input.path + '\n将文件移至系统回收站。' : plan.input.path;
            prompt = { title: '确认素材更改', message: `确定${verb}“${currentGame}”的素材？`, detail, buttons: ['取消', verb + '素材'] };
          }
        }
        const result = await dialog.showMessageBox(win, { type: 'question', ...prompt, defaultId: 0, cancelId: 0 });
        if (result.response !== 1) return { ok: true, result: null };
        // The editor can still be changed while the workbench's dialog is open.
        if (action === 'asset-commit' && session.assetPlan?.destination) await checkEditorSaved(ipcMain, parent);
      }
      session.assertCurrent(epoch);
      if (writing) writingWindows.add(win);
      try {
        const result = await session.perform(action, value);
        if (action === 'run-story') return { ok: true, result: { ...result, previewKey: previewKey(result) } };
        if (action === 'asset-commit' && result?.committed && !parent.isDestroyed()) {
          const change = { gameName: currentGame, path: result.path, operation: result.operation };
          if (result.operation === 'replace' && result.replacement?.revision) change.revision = result.replacement.revision;
          if (result.destination) {
            change.destination = result.destination;
            change.files = result.files.map(file => file.path);
            if (result.kind) change.kind = result.kind;
            if (result.mappings) change.mappings = result.mappings.map(({path,destination}) => ({path,destination}));
          }
          try { parent.webContents.send('makenovel-asset-changed', change); }
          catch { /* The disk write has already completed. A reopened editor will read the new snapshots. */ }
        }
        return { ok: true, result: replacementName ? { ...result, replacementName } : result };
      } finally { if (writing) writingWindows.delete(win); }
    } catch (error) { return { ok: false, error: { code: error.code || 'WORKBENCH_ERROR', message: error.message, details: error.details } }; }
    finally { confirmingWindows.delete(win); commitPending = false; handling = false; }
  });
  win.webContents.on('did-finish-load', () => win.webContents.send('makenovel-workbench-channel', channel));
  win.on('close', event => {
    if (writingWindows.has(win) || confirmingWindows.has(win)) {
      event.preventDefault();
      // Its existing confirmation already explains the pending action. Do not
      // stack another modal over it or replace the unresolved decision.
      if (confirmingWindows.has(win)) return;
      void dialog.showMessageBox(win, { type: 'info', message: '作品正在写入，请等待结果后关闭窗口。', buttons: ['知道了'] });
    }
  });
  win.once('closed', () => {
    if (workbenchWindows.get(parent) === win) workbenchWindows.delete(parent);
    ipcMain.removeHandler(channel);
    for (const child of children) child.kill();
  });
  // Reuse the IPC allowlisted URL. Electron's loadFile leaves literal % in
  // directory names unescaped, which can resolve to a different file.
  void win.loadURL(page).catch(error => {
    if (!win.isDestroyed()) { dialog.showErrorBox('打开作品工作台失败', error.message); win.close(); }
  });
  return win;
}
module.exports = { openWorkbench, hasWorkbenchWrite };

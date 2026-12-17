'use strict';
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { Worker } = require('node:worker_threads');
const windows = new WeakMap();
const writes = new Set();
const hasAlignmentWrite = () => writes.size > 0;

function runAlignmentJob(options, jobs) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(path.join(__dirname, 'figure-alignment-job.cjs'), { workerData: options });
    jobs.add(worker);
    worker.once('message', resolve);
    worker.once('error', reject);
    worker.once('exit', () => { jobs.delete(worker); reject(new Error('立绘处理已中断。')); });
  });
}

const pending = new WeakMap();
async function readStageAlignment(parent, options) {
  if (!['stagePlans', 'stageMarks'].includes(options.action)) throw new Error('未知的校准查询。');
  if (!pending.has(parent)) {
    const jobs = new Set();
    pending.set(parent, jobs);
    parent.once('closed', () => { for (const worker of jobs) void worker.terminate(); });
  }
  const jobs = pending.get(parent);
  if (parent.isDestroyed() || jobs.size >= 4) throw new Error('请稍后刷新校准方案。');
  const response = await runAlignmentJob(options, jobs);
  if (response.error) throw new Error(response.error);
  return response.result;
}

function openAlignmentWindow({ parent, gameName, verifiedAuthorDataRoot, origin, authorToolsRoot, backendRoot, hasPendingWrite }) {
  const { BrowserWindow, dialog, ipcMain } = require('electron');
  const existing = windows.get(parent);
  if (existing && !existing.isDestroyed()) {
    if (existing.isMinimized()) existing.restore();
    existing.show(); existing.focus(); return existing;
  }
  const win = new BrowserWindow({parent, show: false, width: 1200, height: 840, minWidth: 760, minHeight: 560,
    title: gameName + ' · 立绘差分对齐', backgroundColor: '#f5f6f8', webPreferences: {
      preload: path.join(__dirname,'figure-alignment-preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false }});
  windows.set(parent, win);
  const file = path.join(__dirname, 'figure-alignment.html'), page = pathToFileURL(file).href;
  const channel = 'makenovel-figure-alignment-' + win.id;
  const jobs = new Set();
  const job = options => runAlignmentJob(options, jobs);
  win.setMenu(null);
  win.webContents.setWindowOpenHandler(() => ({action: 'deny'}));
  win.webContents.on('will-navigate', event => event.preventDefault());
  win.webContents.on('page-title-updated', event => event.preventDefault());
  win.webContents.on('did-finish-load', () => win.webContents.send('makenovel-figure-alignment-channel',channel));
  win.webContents.on('will-prevent-unload', event => {
    if (dialog.showMessageBoxSync(win, {type:'question', message:'放弃未保存的校准修改？',
      buttons:['继续编辑','放弃并关闭'], defaultId:0, cancelId:0}) === 1) event.preventDefault();
  });
  ipcMain.handle(channel, async (event, action, value) => {
    try {
      if (event.sender !== win.webContents || event.senderFrame !== event.sender.mainFrame || event.senderFrame.url !== page)
        throw new Error('校准窗口来源无效。');
      const authorRoot = await verifiedAuthorDataRoot();
      const options = { projectDir: path.join(authorRoot,'games',gameName), gameName, origin, authorToolsRoot, backendRoot, action, value };
      if (action !== 'generate' && action !== 'savePlan') return await job(options);
      if (hasPendingWrite()) throw new Error('请等待当前作品写入完成。');
      writes.add(win);
      try {
        const response = await job(options);
        if (action === 'generate' && response.result && !parent.isDestroyed())
          parent.webContents.send('makenovel-asset-changed',{gameName, path:'game/figure/' + value.folder, operation:'create'});
        return response;
      } finally { writes.delete(win); }
    } catch (error) { return {error: error.message}; }
  });
  win.once('ready-to-show', () => { win.show(); win.focus(); });
  win.on('close', event => { if (writes.has(win)) event.preventDefault(); });
  win.once('closed', () => { windows.delete(parent); ipcMain.removeHandler(channel); for (const worker of jobs) void worker.terminate(); });
  void win.loadURL(page).catch(error => { if (!win.isDestroyed()) { dialog.showErrorBox('打开立绘对齐失败', error.message); win.close(); } });
  return win;
}
module.exports = { openAlignmentWindow, hasAlignmentWrite, readStageAlignment };

'use strict';
const path = require('node:path');
const fs = require('node:fs/promises');
const { pathToFileURL } = require('node:url');
const sessions = new WeakMap();
let editionWrite = false;

function openVoiceWindow({ parent, origin, gameName, authorToolsRoot, verifiedAuthorDataRoot, hasPendingWrite, openProject }) {
  const { BrowserWindow, dialog, ipcMain, shell } = require('electron');
  const existing = sessions.get(parent);
  if (existing && !existing.isDestroyed()) { existing.show(); existing.focus(); return existing; }
  const page = pathToFileURL(path.join(__dirname, 'voice.html')).href;
  const win = new BrowserWindow({ width: 1080, height: 760, minWidth: 720, minHeight: 500, show: false,
    backgroundColor: '#f5f6f8', title: gameName + ' · 配音交接',
    webPreferences: { preload: path.join(__dirname, 'voice-preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false } });
  sessions.set(parent, win);
  win.setMenu(null);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', event => event.preventDefault());
  const channel = 'makenovel-voice-' + win.id;
  const deps = Promise.all([
    import(pathToFileURL(path.join(authorToolsRoot, 'author-tools.mjs')).href),
    import(pathToFileURL(path.join(authorToolsRoot, 'load-native.mjs')).href),
    import('./voice-script.mjs'), import('./voice-delivery.mjs'),
  ]);
  let reviewed, lastOutput, lastEdition, busy = false, creatingEdition = false;
  win.on('close', event => {
    if (creatingEdition) event.preventDefault();
  });
  const choose = async title => {
    const answer = await dialog.showOpenDialog(win, { title, properties: ['openDirectory', 'dontAddToRecent'] });
    return answer.canceled ? null : answer.filePaths[0];
  };
  async function destination(title) {
    const chosen = await choose(title);
    if (!chosen) return null;
    const games = path.join(await verifiedAuthorDataRoot(), 'games');
    const root = await fs.realpath(games);
    const dir = await fs.realpath(chosen);
    const relative = path.relative(root, dir);
    if (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep)) throw Error('请选择作品目录以外的位置存放交接文件。');
    return dir;
  }
  ipcMain.handle(channel, async (event, action, id) => {
    if (event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame ||
        event.senderFrame.url !== page) throw Error('配音窗口已变更。');
    if (busy) throw Error('请等待当前操作完成。');
    busy = true;
    try {
      if (action === 'open-output' && lastOutput) {
        const error = await shell.openPath(lastOutput);
        if (error) throw Error(error);
        return;
      }
      if (action === 'open-edition' && lastEdition) {
        await openProject(lastEdition);
        return;
      }
      const [tools, loader, script, delivery] = await deps;
      if (action === 'listen' && reviewed) return await delivery.readReviewedRecording(reviewed.dir, reviewed.report, id);
      const readScript = async () => {
        await verifiedAuthorDataRoot();
        return script.readVoiceScript({ client: tools.createClient({origin}), gameName, tools, native: await loader.loadNative() });
      };
      if (action === 'scan') {
        const { sheet, verifySource } = await readScript();
        await verifySource();
        return sheet;
      }
      if (action === 'job') {
        const dir = await destination('选择录音任务的存放位置');
        if (!dir) return null;
        const { sheet, verifySource } = await readScript();
        if (!sheet.rows.length) throw Error('当前作品没有可导出的对白。');
        const result = await delivery.exportVoiceJob(dir, sheet, script.scriptCsv(sheet.rows), verifySource);
        lastOutput = result.directory;
        return result;
      }
      if (action === 'review' || action === 'refresh-review') {
        const dir = action === 'review' ? await choose('选择含 voice-job.json 的录音任务目录') : reviewed?.dir;
        if (!dir) return null;
        reviewed = null;
        const { sheet, verifySource } = await readScript();
        const report = await delivery.reviewVoiceJob(dir, sheet);
        await verifySource();
        reviewed = { dir, report, source: { gameName, schemaVersion: sheet.schemaVersion, workspaceId: sheet.workspaceId } };
        return { ...report, bindableIds: report.rows.filter(delivery.canBindRecording).map(row => row.id) };
      }
      if (action === 'deliver' && reviewed) {
        const dir = await destination('选择核准录音的交付位置');
        if (!dir) return null;
        const { sheet, verifySource } = await readScript();
        const result = await delivery.exportReviewedVoices(dir, reviewed.dir, sheet, reviewed.report, verifySource);
        lastOutput = result.directory;
        return result;
      }
      if (action === 'create-edition' && reviewed) {
        if (hasPendingWrite()) throw Error('另一项作品写入正在进行，请稍后再生成配音版。');
        editionWrite = creatingEdition = true;
        try {
          const { createVoicedEdition } = await import('./voiced-edition.mjs');
          const result = await createVoicedEdition({
            authorRoot: await verifiedAuthorDataRoot(), gameName, sheet: reviewed.source, jobDir: reviewed.dir,
            review: reviewed.report, native: await loader.loadNative(), selectedIds: id,
          });
          lastEdition = result.name;
          return result;
        } finally {
          editionWrite = creatingEdition = false;
        }
      }
      throw Error('请先核对录音任务。');
    } finally { busy = false; }
  });
  win.webContents.once('did-finish-load', () => win.webContents.send('makenovel-voice-ready', channel));
  win.once('ready-to-show', () => win.show());
  win.once('closed', () => { ipcMain.removeHandler(channel); sessions.delete(parent); });
  void win.loadURL(page).catch(error => {
    if (!win.isDestroyed()) { dialog.showErrorBox('打开配音窗口失败', error.message); win.close(); }
  });
  return win;
}
module.exports = { openVoiceWindow, hasEditionWrite: () => editionWrite };

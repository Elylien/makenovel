'use strict';
const { randomUUID } = require('node:crypto');
function checkEditorSaved(ipcMain, parent) {
  const unavailable = () => Object.assign(new Error('无法确认编辑器状态，请重新打开作品。'), { code: 'EDITOR_UNAVAILABLE' });
  if (parent.isDestroyed()) return Promise.reject(unavailable());
  const editor = parent.webContents, frame = editor.mainFrame;
  const token = randomUUID(), channel = 'makenovel-asset-write-state';
  return new Promise((resolve, reject) => {
    const finish = error => {
      clearTimeout(timeout);
      ipcMain.removeListener(channel, onState);
      if (error) reject(error);
      else resolve();
    };
    const onState = (event, nonce, clean) => {
      if (event.sender !== editor || event.senderFrame !== frame || token !== nonce) return;
      if (parent.isDestroyed() || editor.mainFrame !== frame) return finish(unavailable());
      finish(clean === true ? null : Object.assign(new Error('请先保存剧本、配置、流程图和资源文件，关闭编辑中的对话框后重试。'), { code: 'EDITOR_PENDING' }));
    };
    const timeout = setTimeout(() => finish(unavailable()), 3500);
    ipcMain.on(channel, onState);
    try { editor.send('makenovel-asset-write-check', token); }
    catch { finish(unavailable()); }
  });
}

module.exports = { checkEditorSaved };

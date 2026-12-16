'use strict';

// Both players use the same allow-list. A fulfilled promise from an older
// engine with no receipt must not silently authorize discarding progress.
const skips = new Set(['title', 'not-started', 'preview', 'restart']);
const reasons = new Map([
  ['blocked:scene', '正在切换场景或读档，请稍后再试。'],
  ['blocked:import', '正在恢复备份。请返回游戏，等恢复完成后再退出。'],
  ['blocked:performance', '演出、图片加载或选择还未结束。请返回剧情，在下一句稳定对白处保存。'],
  ['blocked:changed', '剧情位置在保存期间发生了变化，请重新保存。'],
  ['failed:quota', '玩家数据空间不足。请腾出空间后重试。'],
  ['failed:permission', '无法写入玩家数据。请检查资料目录的写入权限。'],
  ['failed:verification', '作品文件未通过版本校验。请确认原版本文件仍然可用。'],
  ['failed:unavailable', '当前作品未通过存档检查，或玩家存储不可用。请在游戏设置中查看版本与存档状态。'],
  ['failed:image', '舞台图片加载失败，当前位置无法保存。'],
  ['failed:write', '有玩家数据未能写入。请检查可用空间和写入权限，返回游戏核对存档。'],
]);

let sequence = 0;
const timeout = Symbol('deadline');
const obsolete = Symbol('navigation');

async function withDeadline(result, ms) {
  let timer;
  try {
    return await Promise.race([result, new Promise(resolve => {
      timer = setTimeout(() => resolve(timeout), ms);
    })]);
  } finally { clearTimeout(timer); }
}

// Parent owns the single-flight lock and actually closes the window. The only
// value sent to the renderer is a process-local integer, never player input.
async function confirmProgressClose(win, dialog, { leave = '退出游戏', deadline = 15000 } = {}) {
  const contents = win.webContents;
  let replaced = false;
  let gone = Boolean(contents.isCrashed?.());
  let invalidate;
  const navigated = new Promise(resolve => { invalidate = resolve; });
  const invalidatePage = () => { replaced = true; invalidate(obsolete); };
  // A crashed renderer cannot finish the write or answer another JS call.
  // Interrupt a pending receipt without treating this as a successful save.
  const rendererGone = () => { gone = true; invalidate(null); };
  const onNavigation = (_event, _url, sameDocument, mainFrame) => {
    if (mainFrame && !sameDocument) invalidatePage();
  };
  const alive = () => !replaced && !win.isDestroyed() && !contents.isDestroyed?.();
  const canDisable = win.isEnabled?.() !== false;
  const input = enabled => {
    if (canDisable && !win.isDestroyed()) win.setEnabled?.(enabled);
  };
  contents.on('did-start-navigation', onNavigation);
  contents.once('render-process-gone', rendererGone);
  win.once('closed', invalidatePage);
  let attempt;
  let id;
  try {
    while (alive()) {
      input(false);
      if (gone) attempt = Promise.resolve(null);
      else if (!attempt) {
        id = ++sequence;
        try {
          attempt = contents.executeJavaScript(`window.__makenovelFlushPlayerProgress?.(${id})`);
        } catch { attempt = Promise.resolve(null); }
      }
      const result = await withDeadline(Promise.race([attempt, navigated]).catch(() => null), deadline);
      if (!alive() || result === obsolete) return false;
      if (!gone && (result?.status === 'saved' || (result?.status === 'skipped' && skips.has(result.reason)))) return true;
      input(true);
      const waiting = result === timeout;
      const known = reasons.get(`${result?.status}:${result?.reason}`);
      const crashed = gone || contents.isCrashed?.();
      const detail = crashed ? '游戏窗口已停止响应，无法确认这次进度。'
        : waiting ? '仍在等待游戏确认保存。继续等待不会重复发起写入。'
        : known ?? '游戏未返回有效的保存结果。可以返回游戏手动存档，或重试。';
      const choice = await dialog.showMessageBox(win, {
        type: 'warning', title: '尚未确认保存', noLink: true,
        message: known ? '最新进度未能确认保存' : '无法确认最新进度',
        detail: detail + ' 现在离开可能丢失尚未保存的进度。',
        buttons: crashed ? ['关闭游戏窗口'] : ['返回游戏', waiting ? '继续等待' : '重试保存', '仍然' + leave],
        defaultId: 0, cancelId: 0,
      });
      if (!alive()) return false;
      if (crashed || choice.response === 2) return true;
      if (gone) continue;
      if (choice.response !== 1) {
        if (waiting) {
          void contents.executeJavaScript(`window.__makenovelCancelProgressClose?.(${id})`).catch(() => {});
        }
        win.focus();
        return false;
      }
      if (!waiting) attempt = undefined;
    }
  } catch {
    // A failed confirmation dialog is not consent to close.
    if (alive()) win.focus();
  } finally {
    contents.removeListener('did-start-navigation', onNavigation);
    contents.removeListener('render-process-gone', rendererGone);
    win.removeListener('closed', invalidatePage);
    input(true);
  }
  return false;
}

module.exports = { confirmProgressClose };

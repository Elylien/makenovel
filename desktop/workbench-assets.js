'use strict';

function createWorkbenchAssets() {
  let catalog = null;
  let plan = null;
  let pendingPath = '';
  const categoryInput = byId('asset-category'), fileInput = byId('asset-file');
  const state = message => { byId('asset-state').textContent = message; };
  const bytes = value => `${value.size.toLocaleString()} 字节 · SHA-256 ${value.revision}`;
  function clearPlan() {
    plan = null;
    byId('asset-plan').hidden = true;
    byId('asset-blockers').replaceChildren();
    byId('asset-impacts').replaceChildren();
    byId('asset-more').hidden = true;
  }
  function reset(clearCatalog = true) {
    clearPlan();
    if (!clearCatalog) return;
    catalog = null;
    categoryInput.value = ''; fileInput.replaceChildren(); fileInput.value = '';
    state('选择素材类别，查看作品中已保存的文件。');
  }
  function updateControls(blocked) {
    const locked = blocked || !!plan;
    categoryInput.disabled = locked || !view.gameName;
    byId('asset-reload').disabled = locked || !categoryInput.value;
    fileInput.disabled = locked || !catalog?.assets.length;
    byId('asset-replace').disabled = byId('asset-delete').disabled = locked || !catalog || !fileInput.value;
    byId('asset-cancel').disabled = blocked;
    byId('asset-commit').disabled = blocked || !plan?.canCommit;
  }
  async function readCategory(epoch, preferred = '') {
    catalog = null; fileInput.replaceChildren(); fileInput.value = '';
    const category = categoryInput.value;
    if (!category) { state('选择素材类别，查看作品中已保存的文件。'); return; }
    state('正在读取素材目录…');
    try { catalog = await request('asset-catalog', { gameName: view.gameName, category }, epoch); }
    catch (error) {
      if (epoch === view.epoch) state('未能读取素材目录，请刷新目录。');
      throw error;
    }
    for (const asset of catalog.assets) {
      const option = element('option', asset.path.slice(('game/' + category + '/').length));
      option.value = asset.path; fileInput.append(option);
    }
    const exists = preferred && catalog.assets.some(asset => asset.path === preferred);
    fileInput.value = exists ? preferred : preferred ? '' : catalog.assets[0]?.path || '';
    state(preferred && !exists ? `目录中已找不到 ${preferred}。可重新选择文件。`
      : catalog.assets.length ? `此目录共 ${catalog.assets.length} 个文件。` : '此目录暂时没有素材。');
  }
  function loadCategory(preferred) {
    return perform('正在读取素材目录…', async epoch => {
      await readCategory(epoch, preferred); status('素材目录已更新。');
    }, { preserveReview: true });
  }
  function showPlan(report) {
    plan = report;
    const replace = report.operation === 'replace';
    byId('asset-plan-title').textContent = (replace ? '替换预览 · ' : '删除预览 · ') + report.path;
    byId('asset-plan-bytes').textContent = '当前文件 ' + bytes(report.current) + (report.replacement
      ? `\n替换文件 ${report.replacementName || ''} · ${bytes(report.replacement)}` : '');
    const direct = report.impacts.filter(impact => impact.certainty === 'direct').length;
    const scenes = new Set(report.impacts.filter(impact => impact.kind === 'scene').map(impact => impact.sourcePath));
    byId('asset-plan-summary').textContent = `涉及 ${scenes.size} 个场景。共 ${direct} 处已确认引用，${report.impacts.length - direct} 处可能引用。` +
      (replace ? '替换后，原路径将使用新文件。' : '确认后移至系统回收站。');
    byId('asset-blockers').replaceChildren(...report.blockers.map(reason => element('li', reason)));
    byId('asset-impacts').replaceChildren(); showNextImpacts();
    byId('asset-commit').textContent = replace ? '确认替换…' : '确认删除…';
    byId('asset-plan').hidden = false;
    state(report.canCommit ? '请核对影响范围，再确认更改。' : '当前更改无法提交，请先处理下列原因。');
  }
  function showNextImpacts() {
    if (!plan) return;
    const kinds = { scene: '场景', config: '配置', template: '模板', other: '其他文件' };
    const impacts = byId('asset-impacts'), start = impacts.children.length;
    for (const impact of plan.impacts.slice(start, start + 50)) {
      const li = element('li');
      const where = impact.sourcePath + (impact.line === null ? '' : ` · 第 ${impact.line} 行`);
      li.append(element('strong', `${kinds[impact.kind]} · ${where}`),
        element('p', `${impact.certainty === 'direct' ? '已确认引用' : '可能引用'} · ${impact.reason}`, 'hint'));
      if (impact.raw) li.append(element('pre', impact.raw));
      impacts.append(li);
    }
    const remaining = plan.impacts.length - impacts.children.length;
    byId('asset-more').hidden = remaining === 0;
    byId('asset-more').textContent = `查看更多引用（剩余 ${remaining} 处）`;
  }
  function preview(operation) {
    if (!catalog || !fileInput.value || plan) return;
    return perform('正在分析素材及使用位置…', async epoch => {
      const report = await request('asset-preview', { gameName: view.gameName, path: fileInput.value,
        operation, expectedWorkspaceId: catalog.workspaceId }, epoch);
      if (report) { showPlan(report); status('素材更改预览已就绪。'); }
      else { state('已取消选择替换文件。'); status('已取消。'); }
    }, { preserveReview: true });
  }
  function openPending() {
    if (!pendingPath || view.busy || view.discarding || !view.gameName) return;
    const path = pendingPath; pendingPath = '';
    selectTab('references');
    byId('asset-manager').open = true;
    return perform('正在定位作品素材…', async epoch => {
      if (plan) await request('asset-cancel', undefined, epoch);
      clearPlan(); categoryInput.value = path.split('/')[1];
      await readCategory(epoch, path);
      status(fileInput.value ? '已选中 ' + path : '原素材已移走，请重新选择。');
      byId('asset-manager').scrollIntoView({ block: 'center' });
    }, { preserveReview: true });
  }
  categoryInput.onchange = () => loadCategory();
  fileInput.onchange = controls;
  byId('asset-reload').onclick = () => loadCategory(fileInput.value);
  byId('asset-more').onclick = showNextImpacts;
  byId('asset-replace').onclick = () => preview('replace');
  byId('asset-delete').onclick = () => preview('delete');
  byId('asset-cancel').onclick = () => perform('正在关闭素材预览…', async epoch => {
    await request('asset-cancel', undefined, epoch); clearPlan(); state('可以选择其他素材。'); status('已关闭素材预览。');
  }, { preserveReview: true });
  byId('asset-commit').onclick = () => {
    if (!plan?.canCommit) return;
    return perform('正在确认素材更改…', async epoch => {
      let result;
      try { result = await request('asset-commit', { planHash: plan.planHash }, epoch); }
      catch (error) {
        clearPlan(); catalog = null; fileInput.replaceChildren(); fileInput.value = '';
        clearReferences('请重新检查已保存的素材引用。');
        state('请先刷新素材目录，核对文件状态后再准备更改。'); throw error;
      }
      if (!result) { status('已取消提交，可继续查看预览。'); return; }
      clearPlan();
      const message = `已${result.operation === 'replace' ? '替换' : '删除'} ${result.path}。请重新封存后导出。`;
      const refreshReport = !!referenceView.report;
      clearReferences('素材已更改，可重新检查引用。');
      try {
        await readCategory(epoch, result.operation === 'replace' ? result.path : '');
        if (refreshReport) await readReferenceReport(epoch);
        state(message); status(message);
      } catch (error) {
        state(message + ' 自动刷新未完成。');
        status(message + ' 请手动刷新目录或重新检查引用。', 'error', { message: error.message });
      }
    }, { preserveReview: true, commit: true });
  };
  return { reset, updateControls, openPending, queue(path) { pendingPath = path; } };
}

'use strict';

function createWorkbenchAssets() {
  let catalog = null;
  let plan = null;
  let pendingPath = '';
  const categoryInput = byId('asset-category'), fileInput = byId('asset-file');
  const destinationInput = byId('asset-destination'), recordInput = byId('asset-record');
  const relativeName = path => path?.split('/').slice(2).join('/') || '';
  const organize = createAssetOrganizer({ preview, relativeName });
  const moveRecord = () => catalog?.moves?.find(move => move.id === recordInput.value);
  const destinationPath = () => 'game/' + categoryInput.value + '/' + destinationInput.value.trim();
  function emptyHistory() {
    destinationInput.value = ''; recordInput.replaceChildren(); recordInput.value = '';
    byId('asset-history').hidden = true;
  }
  function selectFile() {
    destinationInput.value = relativeName(fileInput.value);
    const records = catalog?.moves || [];
    const preferred = records.find(record => record.state === 'pending')
      || records.find(record => record.destination === fileInput.value) || records[0];
    recordInput.value = preferred?.id || '';
  }
  function catalogState() {
    if (!catalog) return '';
    if (catalog.moveHistoryUnavailable) return '移动记录不可读，请检查恢复目录。';
    if (catalog.coverage === 'move-history') return catalog.limitExceeded ?
      '目录超出扫描限制，仅显示移动记录。' : '目录读取失败，仅显示移动记录。';
    if (catalog.moves?.some(item => item.state === 'pending')) return '上次移动未完成，请先恢复。';
    return catalog.assets.length ? catalog.assets.length + ' 个文件' :
      catalog.directories?.length ? catalog.directories.length + ' 个目录' : '暂无素材';
  }
  const state = message => {
    byId('asset-state').textContent = message;
    byId('asset-state').dataset.summary = String(!!catalog?.assets.length && message === catalog.assets.length + ' 个文件');
  };
  const bytes = value => `${value.size.toLocaleString()} 字节 · SHA-256 ${value.revision}`;
  function clearPlan() {
    plan = null;
    byId('asset-plan').hidden = true;
    byId('asset-inputs').hidden = false;
    organize.show({});
    byId('asset-blockers').replaceChildren();
    byId('asset-impacts').replaceChildren();
    byId('asset-more').hidden = true;
  }
  function reset(clearCatalog = true) {
    clearPlan();
    if (!clearCatalog) return;
    catalog = null;
    categoryInput.value = ''; fileInput.replaceChildren(); fileInput.value = '';
    organize.reset(); organize.switchMode('one');
    emptyHistory(); state('');
  }
  function updateControls(blocked) {
    const locked = blocked || !!plan;
    categoryInput.disabled = locked || !view.gameName;
    byId('asset-reload').disabled = locked || !categoryInput.value;
    fileInput.disabled = locked || !catalog?.assets.length;
    const unavailable = locked || !catalog || !fileInput.value;
    const pending = catalog?.moves?.some(item => item.state === 'pending');
    const historyOnly = !!pending || catalog?.coverage === 'move-history';
    byId('asset-inputs').dataset.historyOnly = String(historyOnly);
    organize.update(locked, !!catalog && !historyOnly && !catalog.moveHistoryUnavailable);
    byId('asset-export').disabled = blocked || !plan;
    byId('asset-replace').disabled = byId('asset-delete').disabled = unavailable || !!pending;
    destinationInput.disabled = unavailable || !!pending || !!catalog?.moveHistoryUnavailable;
    byId('asset-move').disabled = destinationInput.disabled || !destinationInput.value.trim()
      || destinationPath() === fileInput.value;
    recordInput.disabled = locked || !catalog?.moves?.length;
    const record = moveRecord();
    byId('asset-undo').disabled = recordInput.disabled || !record || !!pending && record.state !== 'pending';
    byId('asset-undo').textContent = record?.state === 'pending' ? '预览恢复' : '预览撤销';
    byId('asset-cancel').disabled = blocked;
    byId('asset-commit').disabled = blocked || !plan?.canCommit;
  }
  async function readCategory(epoch, preferred = '', keep = false) {
    catalog = null; fileInput.replaceChildren(); fileInput.value = ''; emptyHistory();
    const category = categoryInput.value;
    if (!keep) organize.reset();
    if (!category) { state(''); return; }
    state('正在读取素材目录…');
    try { catalog = await request('asset-catalog', { gameName: view.gameName, category }, epoch); }
    catch (error) {
      if (epoch !== view.epoch) throw error;
      const history = await request('asset-catalog', { gameName: view.gameName, category, scope: 'moves' }, epoch).catch(() => null);
      if (epoch !== view.epoch) throw error;
      const limitExceeded = error.code === 'CATALOG_TOO_LARGE';
      if (history?.coverage !== 'move-history' || !history.moves.length) {
        if (limitExceeded) {
          state('目录超出扫描限制。');
          throw Object.assign(new Error('请检查目录层数、文件数量和大小。单文件上限 128 MiB，每类共 512 MiB。'), { code: error.code });
        }
        state('未能读取素材目录，请刷新目录。');
        throw error;
      }
      catalog = { ...history, limitExceeded, assets: [], directories: [] };
      preferred = '';
      keep = false;
    }
    for (const asset of catalog.assets) {
      const option = element('option', asset.path.slice(('game/' + category + '/').length));
      option.value = asset.path; fileInput.append(option);
    }
    const exists = preferred && catalog.assets.some(asset => asset.path === preferred);
    fileInput.value = exists ? preferred : preferred ? '' : catalog.assets[0]?.path || '';
    for (const move of catalog.moves ?? []) {
      const label = move.state === 'pending' ? '待恢复' : new Date(move.createdAt).toLocaleString();
      const title = move.kind === 'batch' ? '批量 · ' + move.count + ' 个文件 · ' + relativeName(move.path) :
        (move.kind === 'folder' ? '目录 · ' : '') + relativeName(move.path) + ' → ' + relativeName(move.destination);
      const option = element('option', label + ' · ' + title);
      option.value = move.id; recordInput.append(option);
    }
    byId('asset-history').hidden = !catalog.moves?.length;
    organize.load(catalog, category, keep);
    selectFile();
    state(preferred && !exists && !catalog.moves?.some(item => item.state === 'pending') ? '原文件已移走。' : catalogState());
  }
  function loadCategory(preferred) {
    return perform('正在读取素材目录…', async epoch => {
      await readCategory(epoch, preferred, preferred !== undefined); status('');
    }, { preserveReview: true });
  }
  function showPlan(report) {
    plan = report;
    const reverse = report.operation === 'undo-move';
    const verb = { replace: '替换', delete: '删除', move: '移动', 'move-batch': '批量移动', 'move-folder': '移动目录',
      'undo-move': moveRecord()?.state === 'pending' ? '恢复' : '撤销移动' }[report.operation];
    const names = reverse ? [report.destination, report.path] : [report.path, report.destination];
    byId('asset-inputs').hidden = true;
    organize.show(report);
    byId('asset-plan-title').textContent = verb + '预览 · ' + (report.kind === 'batch' ? report.mappings.length + ' 个文件' :
      names.filter(Boolean).join(' → '));
    byId('asset-files').replaceChildren(...(report.files || []).map(file => element('li', file.path)));
    byId('asset-plan-bytes').textContent = (report.mappings ? '本批素材 ' : '当前文件 ') + bytes(report.current) + (report.replacement
      ? `\n替换文件 ${report.replacementName || ''} · ${bytes(report.replacement)}` : '');
    const direct = report.impacts.filter(impact => impact.certainty === 'direct').length;
    const uncertain = report.impacts.length - direct;
    const count = direct + ' 处引用' + (uncertain ? ' · ' + uncertain + ' 处待核对' : '');
    const changes = report.files?.filter(file => file.before !== file.after).length;
    byId('asset-plan-summary').textContent = count + (report.files ? ' · 更新 ' + changes + ' 个文件'
      : report.operation === 'delete' ? ' · 移至系统回收站' : ' · 保留原路径');
    byId('asset-blockers').replaceChildren(...report.blockers.map(reason => element('li', reason)));
    byId('asset-impacts').replaceChildren();
    byId('asset-impact-section').hidden = !report.impacts.length;
    byId('asset-impact-section').open = !report.canCommit || !report.diffs?.length;
    byId('asset-diffs').open = !!report.diffs?.length && report.canCommit;
    byId('asset-impact-title').textContent = '引用位置 · ' + report.impacts.length + ' 处';
    showNextImpacts();
    byId('asset-commit').textContent = '确认' + verb + '…';
    byId('asset-plan').hidden = false;
    byId('asset-plan-title').focus();
    byId('asset-manager').scrollIntoView({ block: 'start' });
    state('');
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
      if (impact.assetPath) li.append(element('small', relativeName(impact.assetPath)));
      if (impact.raw) li.append(element('pre', impact.raw));
      impacts.append(li);
    }
    const remaining = plan.impacts.length - impacts.children.length;
    byId('asset-more').hidden = remaining === 0;
    byId('asset-more').textContent = `查看更多引用（剩余 ${remaining} 处）`;
  }
  function preview(operation, selected) {
    const reverse = operation === 'undo-move';
    const record = reverse && moveRecord();
    if (!catalog || plan || (reverse ? !record : !selected && !fileInput.value)) return;
    const input = { gameName: view.gameName, path: reverse ? record.path : fileInput.value,
      operation, expectedWorkspaceId: catalog.workspaceId, ...selected };
    if (operation === 'move') input.destination = destinationPath();
    if (reverse) input.moveId = record.id;
    return perform('正在分析引用…', async epoch => {
      const report = await request('asset-preview', input, epoch);
      if (report) { showPlan(report); status(report.canCommit ? '' : '请先处理引用或文件冲突。'); }
      else { state(catalogState()); status('已取消。'); }
    }, { preserveReview: true });
  }
  function openPending() {
    if (!pendingPath || view.busy || view.discarding || !view.gameName) return;
    const target = pendingPath; pendingPath = '';
    selectTab('references');
    byId('asset-manager').open = true;
    if (target.mode === 'manage') {
      byId('asset-manager').scrollIntoView({ block: 'start' });
      if (!plan) categoryInput.focus();
      return;
    }
    const folder = target.mode === 'folder', path = folder ? target.path : target;
    return perform('正在定位素材…', async epoch => {
      if (plan) await request('asset-cancel', undefined, epoch);
      clearPlan(); organize.switchMode(folder ? 'folder' : 'one'); categoryInput.value = path.split('/')[1];
      await readCategory(epoch, folder ? '' : path);
      const found = folder ? organize.selectFolder(path) : fileInput.value;
      status(found || catalog.coverage === 'move-history' ? '' : '原路径已变更，请重新选择。');
      byId('asset-manager').scrollIntoView({ block: 'start' });
      if (found && !catalog.moves?.some(record => record.state === 'pending')) {
        const input = folder ? byId('folder-target') : destinationInput;
        requestAnimationFrame(() => {
          if (epoch !== view.epoch || input.disabled) return;
          input.focus();
          const name = input.value;
          input.setSelectionRange(name.lastIndexOf('/') + 1, folder ? name.length : name.lastIndexOf('.'));
        });
      }
    }, { preserveReview: true });
  }
  categoryInput.onchange = () => loadCategory();
  fileInput.onchange = () => { selectFile(); controls(); };
  destinationInput.oninput = recordInput.onchange = controls;
  byId('asset-move').onclick = () => preview('move');
  byId('asset-undo').onclick = () => preview('undo-move');
  byId('asset-export').onclick = () => {
    if (!plan) return;
    return perform('正在导出清单…', async epoch => {
      const saved = await request('asset-export', { planHash: plan.planHash }, epoch);
      status(saved ? '检查清单已导出。' : '');
    }, { preserveReview: true });
  };
  byId('asset-reload').onclick = () => loadCategory(fileInput.value);
  byId('asset-more').onclick = showNextImpacts;
  byId('asset-replace').onclick = () => preview('replace');
  byId('asset-delete').onclick = () => preview('delete');
  byId('asset-cancel').onclick = () => perform('正在关闭素材预览…', async epoch => {
    await request('asset-cancel', undefined, epoch); clearPlan(); state(catalogState()); status('');
  }, { preserveReview: true });
  byId('asset-commit').onclick = () => {
    if (!plan?.canCommit) return;
    return perform('正在确认素材更改…', async epoch => {
      let result;
      try { result = await request('asset-commit', { planHash: plan.planHash }, epoch); }
      catch (error) {
        if (error.code === 'EDITOR_PENDING' || error.code === 'EDITOR_UNAVAILABLE') throw error;
        const moving = !!plan?.destination;
        const prior = fileInput.value, typed = destinationInput.value;
        clearPlan();
        clearReferences('请重新检查素材引用。');
        if (moving) {
          // A disconnected request can have published a journal or completed.
          await afterSavedEdits(epoch, 'asset');
          try {
            await readCategory(epoch, prior, true);
            if (fileInput.value === prior) destinationInput.value = typed;
          } catch { state('请刷新目录，核对移动记录。'); }
        } else {
          catalog = null; fileInput.replaceChildren(); fileInput.value = ''; emptyHistory();
          state('请刷新目录，核对文件状态。');
        }
        throw error;
      }
      if (!result) { status('已取消提交，可继续查看预览。'); return; }
      clearPlan();
      const moved = !!result.destination && result.operation !== 'undo-move';
      const first = result.mappings?.[0] ?? result;
      const name = moved ? first.destination : first.path;
      const verb = { replace: '替换', delete: '删除', move: '移动至', 'move-batch': '移动', 'move-folder': '移动', 'undo-move': '恢复' }[result.operation];
      const subject = result.mappings?.length ? result.mappings.length + ' 个文件' :
        result.kind === 'folder' ? '目录 ' + relativeName(name) : name;
      const message = '已' + verb + ' ' + subject + '。导出前请重新封存。';
      const refreshReport = !!referenceView.report;
      clearReferences('素材已更改，可重新检查引用。');
      try {
        if (result.destination) await afterSavedEdits(epoch, 'asset');
        await readCategory(epoch, result.operation === 'delete' || result.mappings?.length === 0 ? '' : name);
        if (result.kind === 'folder') organize.selectFolder(moved ? result.destination : result.path);
        if (refreshReport) await readReferenceReport(epoch);
        status(message);
      } catch (error) {
        state(message + ' 自动刷新未完成。');
        status(message + ' 请手动刷新目录或重新检查引用。', 'error', { message: error.message });
      }
    }, { preserveReview: true, commit: true });
  };
  return { reset, updateControls, openPending, queue(path) { pendingPath = path; } };
}

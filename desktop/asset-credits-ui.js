'use strict';

(() => {
  const api = window.assetCredits;
  const el = id => document.getElementById(id);
  const states = {
    unregistered: '未登记', ready: '可署名', pending: '待核实',
    placeholder: '临时占位', changed: '文件已变更', missing: '文件缺失'
  };
  const categories = {
    background: '背景', figure: '立绘', bgm: '背景音乐', vocal: '语音',
    video: '视频', animation: '动画', se: '音效'
  };
  const fields = { status: '登记状态', author: '作者', source: '来源', license: '许可', credit: '署名文字' };
  const defaultEntry = { status: 'pending', author: '', source: '', license: '', credit: '' };
  const field = key => el(key === 'status' ? 'entry-status' : key);
  // A batch applies to the bytes selected, never a replacement at the same path.
  const selection = new Map();
  const pageSize = 30;
  let model, active, previewRevision, scope, queuedTarget;
  let byPath = new Map(), filtered = [];
  let page = 0, reviewPage = 0, busy = false, needsRefresh = false;

  function element(tag, text) {
    const item = document.createElement(tag);
    item.textContent = text;
    return item;
  }
  function option(value, text) {
    const node = element('option', text);
    node.value = value;
    return node;
  }
  function message(text, tone = '') {
    el('status').textContent = text;
    el('status').dataset.tone = tone;
  }
  function draft() {
    return Object.fromEntries(Object.keys(fields).map(key => [key, field(key).value]));
  }
  function dirty() {
    return active && Object.keys(fields).some(key => field(key).value !== active.initial[key]);
  }
  window.addEventListener('beforeunload', event => {
    if (dirty()) {
      event.preventDefault();
      event.returnValue = false;
    }
  });

  async function perform(pending, action) {
    if (busy) return;
    busy = true;
    const origin = document.activeElement;
    el('workspace').disabled = true;
    el('workspace').setAttribute('aria-busy', 'true');
    message(pending);
    let nextFocus;
    try {
      nextFocus = await action();
    } catch (error) {
      message(error?.message || String(error), 'error');
    } finally {
      busy = false;
      el('workspace').disabled = false;
      el('workspace').removeAttribute('aria-busy');
      if (nextFocus) nextFocus.focus();
      else if (document.activeElement === document.body && origin?.isConnected) origin.focus();
      if (queuedTarget) {
        const target = queuedTarget;
        queuedTarget = undefined;
        openTarget(target);
      }
    }
  }

  function canEdit(path) {
    const item = byPath.get(path);
    return item && item.state !== 'missing';
  }
  function stillSelectedVersion(path) {
    return canEdit(path) && selection.get(path) === byPath.get(path).revision;
  }
  function dropReplaced() {
    for (const path of selection.keys()) if (!stillSelectedVersion(path)) selection.delete(path);
  }
  function updateSelection() {
    const eligible = filtered.filter(item => item.state !== 'missing');
    const checked = eligible.filter(item => selection.has(item.path)).length;
    const all = el('select-all');
    all.checked = eligible.length > 0 && checked === eligible.length;
    all.indeterminate = checked > 0 && checked < eligible.length;
    all.disabled = !!active || !eligible.length;
    el('selection-count').textContent = '筛选结果 ' + filtered.length + ' 项 · 共选中 ' + selection.size + ' 项';
    el('edit').disabled = !!active || !selection.size || needsRefresh;
    el('clear').disabled = !!active || !selection.size;
    el('show-all').disabled = !!active;
  }
  function pager(prefix, index, count) {
    const inReview = prefix === 'review';
    const previous = el(inReview ? 'review-previous' : 'previous');
    const next = el(inReview ? 'review-next' : 'next');
    const pages = Math.ceil(count / pageSize);
    el(prefix + '-pages').hidden = pages < 2;
    el(inReview ? 'review-page-label' : 'page-label').textContent = '第 ' + (index + 1) + ' / ' + pages + ' 页';
    previous.disabled = index <= 0;
    next.disabled = index + 1 >= pages;
  }
  function renderRows() {
    const fragment = document.createDocumentFragment();
    for (const item of filtered.slice(page * pageSize, (page + 1) * pageSize)) {
      const row = document.createElement('tr');
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.value = item.path;
      check.setAttribute('aria-label', '选择 ' + item.path);
      check.checked = selection.has(item.path);
      check.disabled = !!active || item.state === 'missing';
      row.insertCell().append(check);
      const path = row.insertCell();
      const category = element('small', categories[item.category] || item.category);
      category.className = 'secondary';
      path.append(element('strong', item.path), category);
      const source = element('small', item.entry?.source || '未填写来源');
      source.className = 'secondary';
      row.insertCell().append(element('span', item.entry?.author || '未填写作者'), source);
      const state = element('span', states[item.state] || item.state);
      state.className = 'state';
      state.dataset.state = item.state;
      row.insertCell().append(state);
      fragment.append(row);
    }
    el('items').replaceChildren(fragment);
    el('empty').hidden = filtered.length > 0;
    pager('catalog', page, filtered.length);
    updateSelection();
  }
  function filter() {
    const term = el('search').value.trim().toLowerCase();
    const category = el('category').value, state = el('filter-state').value;
    filtered = (model?.items || []).filter(item => (!scope || scope.files.has(item.path)) &&
      (!category || item.category === category) && (!state || item.state === state)
      && (!term || item.path.toLowerCase().includes(term) || item.entry?.author?.toLowerCase().includes(term)));
    page = 0;
    renderRows();
  }
  function setScope(target) {
    scope = target ? { ...target, files: new Set(target.paths) } : undefined;
    el('release-scope').hidden = !scope;
    el('scope-label').textContent = scope ? '发布检查 · ' + scope.title : '';
    el('search').value = el('category').value = el('filter-state').value = '';
  }
  function updateModel(next) {
    if (model && model.gameName !== next.gameName) throw new Error('当前作品已切换，请复制草稿后从目标作品重新打开此窗口。');
    model = next;
    byPath = new Map(next.items.map(item => [item.path, item]));
    if (!active) dropReplaced();
    el('game-name').textContent = next.gameName;
    for (const key of ['total', 'ready', 'issues', 'missing']) el(key).textContent = next.summary[key];
    const { total, issues } = next.summary;
    el('credits').disabled = !total || issues > 0;
    el('report').disabled = false;
    el('export-note').textContent = !total ? '当前作品尚无可署名的素材。'
      : issues > 0 ? '处理完 ' + issues + ' 项问题后可导出片尾署名。审核清单可随时导出。'
        : next.summary.missing ? '当前文件均可署名。缺失记录可在审核清单中查看。' : '所有素材均可署名。导出使用已保存的登记。';
    const previous = el('category').value;
    const values = [...new Set(next.items.map(item => item.category))].sort();
    el('category').replaceChildren(option('', '全部类别'), ...values.map(value => option(value, categories[value] || value)));
    if (values.includes(previous)) el('category').value = previous;
    filter();
  }

  function invalidateReview() {
    previewRevision = null;
    el('review').hidden = true;
  }
  function editorState() {
    if (!active) return;
    const unavailable = active.paths.filter(path => !stillSelectedVersion(path)).length;
    const warning = needsRefresh ? '清单需要刷新。当前输入已保留，可先复制草稿，再刷新并重新预览。'
      : unavailable ? unavailable + ' 项素材已更换或移走。请复制草稿，退出编辑后重新选择。'
        : active.base !== model.revision ? '作品清单已有更新。输入已保留，请重新预览各素材当前的登记，再确认替换。' : '';
    el('conflict').textContent = warning;
    el('conflict').hidden = !warning;
    el('preview').disabled = needsRefresh || unavailable > 0;
    const ready = field('status').value === 'ready';
    for (const key of ['author', 'source', 'license']) field(key).required = ready;
  }
  function openTarget(target) {
    if (busy) { queuedTarget = target; return; }
    if (active || selection.size) {
      message(active ? '请先结束当前编辑，再从发布窗口定位。' : '请先清空选择，再从发布窗口定位。');
      el('status').scrollIntoView({ block: 'nearest' });
      return;
    }
    void refresh(target);
  }
  function refresh(target = scope) {
    return perform('正在读取当前作品的素材与登记…', async () => {
      invalidateReview();
      needsRefresh = true;
      try {
        const next = await api.list();
        const stale = target && target.revision !== next.revision;
        if (target && (stale || target !== scope)) setScope(stale ? null : target);
        const count = selection.size;
        updateModel(next);
        needsRefresh = false;
        const removed = count - selection.size;
        message(active ? '已保留当前输入。' : (removed ? removed + ' 项素材已更换或移走，已取消勾选。' : '') +
          (stale ? '素材或登记已变更。请在发布窗口重新检查。' : ''));
        if (active) return el('edit-heading');
        if (removed || stale) el('status').scrollIntoView({ block: 'nearest' });
        if (scope) return el('show-all');
      } finally {
        if (needsRefresh) {
          el('credits').disabled = true;
          el('report').disabled = true;
          el('export-note').textContent = '刷新成功后可导出当前清单。';
        }
        updateSelection();
        editorState();
      }
    });
  }

  function beginEditing() {
    if (active || !selection.size || busy) return;
    const paths = [...selection.keys()];
    const entries = paths.map(path => byPath.get(path).entry || defaultEntry);
    const initial = {};
    for (const key of Object.keys(fields)) {
      const first = entries[0][key] || defaultEntry[key];
      initial[key] = entries.every(entry => (entry[key] || defaultEntry[key]) === first) ? first : defaultEntry[key];
      field(key).value = initial[key];
    }
    active = { paths, initial, base: model.revision, fromRelease: !!scope };
    el('edit-heading').textContent = paths.length === 1 ? '编辑素材登记' : '批量编辑 ' + paths.length + ' 项登记';
    el('edit-note').textContent = paths.length === 1 ? paths[0]
      : '所有所选素材将使用同一份登记。相同字段已带入，不同的文字字段留空，状态不同时预选“待核实”。';
    el('editor').hidden = false;
    renderRows();
    editorState();
    el('edit-heading').focus();
  }
  function endEditing() {
    active = null;
    invalidateReview();
    el('editor').hidden = true;
    el('manual-copy').hidden = true;
    el('draft-text').value = '';
    dropReplaced();
    renderRows();
  }
  function describe(entry, fallback) {
    const values = document.createDocumentFragment();
    for (const [key, label] of Object.entries(fields)) {
      const value = key === 'status' ? states[entry?.status] : entry?.[key];
      values.append(element('dt', label), element('dd', value || fallback));
    }
    return values;
  }
  function renderOriginals() {
    const fragment = document.createDocumentFragment();
    for (const path of active.paths.slice(reviewPage * pageSize, (reviewPage + 1) * pageSize)) {
      const item = byPath.get(path);
      const group = document.createElement('details');
      group.append(element('summary', path + ' · ' + states[item.state]));
      const values = document.createElement('dl');
      values.className = 'values';
      values.append(describe(item.entry, '未填写'));
      group.append(values);
      group.open = active.paths.length === 1;
      fragment.append(group);
    }
    el('originals').replaceChildren(fragment);
    pager('review', reviewPage, active.paths.length);
  }
  function preview(event) {
    event.preventDefault();
    if (busy || !active || el('preview').disabled) return;
    const proposed = draft();
    if (proposed.status === 'ready') {
      const missing = ['author', 'source', 'license'].find(key => !proposed[key].trim());
      if (missing) {
        message('请填写' + fields[missing] + '后再登记为“可署名”。', 'error');
        field(missing).focus();
        return;
      }
    }
    previewRevision = model.revision;
    reviewPage = 0;
    el('review-note').textContent = '将用下列内容整体替换 ' + active.paths.length + ' 项素材原有的状态、作者、来源、许可和署名文字。留空的字段会清除旧值。';
    el('proposed').replaceChildren(describe(proposed, '留空（清除旧值）'));
    renderOriginals();
    el('review').hidden = false;
    el('review-heading').focus();
  }
  function save() {
    if (!active || needsRefresh || previewRevision !== model.revision || el('review').hidden ||
        !active.paths.every(stillSelectedVersion)) return;
    return perform('正在保存素材登记…', async () => {
      const count = active.paths.length;
      try {
        const next = await api.save({ revision: previewRevision, paths: active.paths, entry: draft() });
        if (active.fromRelease) {
          setScope(null);
          selection.clear();
        }
        updateModel(next);
      } catch (error) {
        needsRefresh = true;
        invalidateReview();
        editorState();
        throw error;
      }
      endEditing();
      message('已保存 ' + count + ' 项素材登记。', 'success');
      return el('edit').disabled ? el('refresh') : el('edit');
    });
  }
  async function copyDraft() {
    if (!active || busy) return;
    const text = JSON.stringify({ gameName: model.gameName, paths: active.paths, entry: draft() }, null, 2);
    // Keep a selectable copy available when the desktop clipboard permission is unavailable.
    try {
      await navigator.clipboard.writeText(text);
      message('草稿已复制。', 'success');
    } catch {
      el('manual-copy').hidden = false;
      el('draft-text').value = text;
      el('draft-text').focus();
      el('draft-text').select();
      message('草稿全文已选中，可按 Ctrl+C 复制。');
    }
  }
  function exportFile(kind) {
    if (!model || (kind === 'credits' && el('credits').disabled)) return;
    return perform('正在准备导出已保存的登记…', async () => {
      const result = await api.exportFile({ kind, revision: model.revision });
      message(result.canceled ? '已取消导出。' : '已导出' + (result.filename ? ' ' + result.filename : '文件') + '。',
        result.canceled ? '' : 'success');
    });
  }

  for (const [value, label] of Object.entries(states)) el('filter-state').append(option(value, label));
  el('refresh').addEventListener('click', () => refresh());
  el('show-all').addEventListener('click', () => {
    if (active || busy) return;
    setScope(null);
    filter();
    el('search').focus();
  });
  el('search').addEventListener('input', filter);
  el('category').addEventListener('change', filter);
  el('filter-state').addEventListener('change', filter);
  el('items').addEventListener('change', event => {
    const input = event.target;
    if (busy || active || input.type !== 'checkbox' || !canEdit(input.value)) return;
    if (input.checked) selection.set(input.value, byPath.get(input.value).revision);
    else selection.delete(input.value);
    updateSelection();
  });
  el('select-all').addEventListener('change', event => {
    if (busy || active) return;
    for (const item of filtered) {
      if (item.state === 'missing') continue;
      if (event.target.checked) selection.set(item.path, item.revision);
      else selection.delete(item.path);
    }
    renderRows();
  });
  el('clear').addEventListener('click', () => {
    if (active || busy) return;
    selection.clear();
    renderRows();
  });
  el('previous').addEventListener('click', () => { page--; renderRows(); });
  el('next').addEventListener('click', () => { page++; renderRows(); });
  el('review-previous').addEventListener('click', () => { reviewPage--; renderOriginals(); });
  el('review-next').addEventListener('click', () => { reviewPage++; renderOriginals(); });
  el('edit').addEventListener('click', beginEditing);
  el('entry-form').addEventListener('input', () => {
    invalidateReview();
    el('manual-copy').hidden = true;
    editorState();
  });
  el('entry-form').addEventListener('submit', preview);
  el('save').addEventListener('click', save);
  el('back').addEventListener('click', () => { invalidateReview(); field('status').focus(); });
  el('copy').addEventListener('click', copyDraft);
  el('discard').addEventListener('click', () => {
    if (dirty() && !window.confirm('放弃尚未保存的登记输入？')) return;
    endEditing();
    message('已退出编辑。');
    (el('edit').disabled ? el('refresh') : el('edit')).focus();
  });
  el('credits').addEventListener('click', () => exportFile('credits'));
  el('report').addEventListener('click', () => exportFile('report'));
  api.onOpen(openTarget);
})();

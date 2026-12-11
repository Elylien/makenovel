'use strict';

function createWorkbenchReplace({ getContext, perform, request, onWrite }) {
  const section = byId('replace-section'), query = byId('replace-query'), replacement = byId('replace-with'), matchCase = byId('replace-case');
  const list = byId('replace-list'), note = byId('replace-status');
  const pageSize = 25;
  let scope = '', generation = 0, blocked = false, writing = false;
  let plan = null, page = 0, selected = new Set(), previousSelection = null;
  let history = null, historyNeeded = true;

  const key = context => context ? JSON.stringify([context.workspaceId, context.gameName]) : '';
  const rowKey = row => JSON.stringify([row.path, row.nodeId, row.before, row.after]);
  const inputs = () => ({ query: query.value, replacement: replacement.value, caseSensitive: !!matchCase.checked });
  const currentScope = previous => previous !== '' && key(getContext()) === previous && previous === scope;

  function clearPreview(remember = false) {
    generation++;
    if (remember && plan) previousSelection = new Set([...selected].map(index => rowKey(plan.matches[index])));
    if (!remember) previousSelection = null;
    plan = null; selected.clear(); page = 0;
    list.replaceChildren(); byId('replace-review').hidden = true;
    byId('replace-skipped').hidden = true; byId('replace-skipped').open = false;
    byId('replace-skipped-list').replaceChildren(); byId('replace-skipped-more').hidden = true;
  }
  function showHistory(value) {
    history = value;
    const label = value?.remaining ? '「' + value.query + '」→ ' + (value.replacement ? '「' + value.replacement + '」' : '空文字') : '';
    byId('replace-history-state').textContent = value ? (value.remaining
      ? label + '，可撤销 ' + value.remaining + ' 个场景。' : '这部作品当前没有可撤销的替换。') : '尚未读取撤销记录。';
  }
  function buttons() {
    const locked = blocked || !scope;
    query.disabled = replacement.disabled = matchCase.disabled = !scope || writing;
    byId('replace-preview').disabled = locked || !query.value.length;
    byId('replace-history').disabled = locked;
    byId('replace-undo').disabled = locked || !history?.remaining || !history.batchId;
    const count = plan?.matches.length || 0;
    byId('replace-apply').disabled = locked || !selected.size;
    byId('replace-all').disabled = locked || selected.size === count;
    byId('replace-none').disabled = locked || !selected.size;
    byId('replace-prev').disabled = locked || page === 0;
    byId('replace-next').disabled = locked || (page + 1) * pageSize >= count;
    byId('replace-count').textContent = '已勾选 ' + selected.size + ' / ' + count + ' 句';
    for (const row of list.children) {
      const box = row.children[0].children[0];
      box.disabled = locked; box.checked = selected.has(Number(row.dataset.index));
    }
  }
  function syncScope() {
    const next = key(getContext());
    if (next === scope) return;
    scope = next; clearPreview(); historyNeeded = true; showHistory(null);
    query.value = ''; replacement.value = ''; matchCase.checked = false;
    note.textContent = ''; byId('replace-issues').replaceChildren();
  }
  function scheduleHistory() {
    if (!section.open || !scope || blocked || !historyNeeded) return;
    // The host may still be finishing source/scene reads in this turn.
    Promise.resolve().then(() => {
      if (section.open && currentScope(scope) && !blocked && historyNeeded) return readHistory();
    });
  }
  function readHistory() {
    if (blocked || !currentScope(scope)) return;
    const context = getContext(), identity = scope;
    historyNeeded = false;
    return perform('正在读取撤销记录…', async epoch => {
      try {
        const result = await request('replace-history', context, epoch);
        if (!currentScope(identity)) return;
        showHistory(result); status('已读取本作品的撤销记录。');
      } catch (error) {
        if (!currentScope(identity)) return;
        showHistory(null); byId('replace-history-state').textContent = error.message; throw error;
      }
    }, { preserveReview: true });
  }

  function diffSide(label, side, parts) {
    const block = element('div', undefined, 'replace-side replace-' + side);
    const line = element('pre');
    parts.forEach((part, i) => { if (part) line.append(i % 2 ? element('mark', part) : document.createTextNode(part)); });
    if (!parts.some(Boolean)) line.textContent = '（空）';
    block.append(element('small', label), line);
    return block;
  }
  function renderRows() {
    list.replaceChildren();
    const review = plan, matches = review.matches, start = page * pageSize;
    const fields = review.fields;
    const pattern = new RegExp('(' + fields.query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', fields.caseSensitive ? 'gu' : 'giu');
    for (let index = start; index < Math.min(start + pageSize, matches.length); index++) {
      const match = matches[index], row = element('li');
      row.dataset.index = String(index);
      const label = element('label', undefined, 'replace-check');
      const box = element('input'); box.type = 'checkbox'; box.checked = selected.has(index);
      box.onchange = () => {
        if (plan !== review || blocked) return;
        if (box.checked) selected.add(index); else selected.delete(index);
        buttons();
      };
      label.append(box, element('strong', relative(match.path) + ' · 第 ' + match.line + ' 行'),
        element('small', (match.speaker ? match.speaker + ' · ' : '') + match.count + ' 处'));
      const before = match.before.split(pattern);
      const after = before.map((part, i) => i % 2 ? fields.replacement : part);
      const diff = element('div', undefined, 'replace-diff');
      diff.append(diffSide('修改前', 'before', before),
        diffSide('修改后', 'after', after.join('') === match.after ? after : [match.after]));
      row.append(label, diff); list.append(row);
    }
    byId('replace-pages').hidden = matches.length <= pageSize;
    byId('replace-page').textContent = '第 ' + (page + 1) + ' / ' + Math.ceil(matches.length / pageSize) + ' 页';
    buttons();
  }
  function moreSkipped() {
    const rows = byId('replace-skipped-list');
    for (const skip of plan.skipped.slice(rows.children.length, rows.children.length + pageSize)) {
      const item = element('li');
      item.append(element('strong', relative(skip.path) + ' · 第 ' + skip.line + ' 行'),
        element('p', skip.reason, 'hint'), element('span', skip.before));
      rows.append(item);
    }
    byId('replace-skipped-more').hidden = rows.children.length >= plan.skipped.length;
  }

  function preview() {
    if (blocked || !currentScope(scope) || !query.value.length) return;
    const context = getContext(), fields = inputs(), identity = scope;
    clearPreview(true);
    const version = generation;
    note.textContent = '正在读取对白…'; byId('replace-issues').replaceChildren();
    return perform('正在准备对白替换预览…', async epoch => {
      try {
        const result = await request('replace-preview', { gameName: context.gameName, expectedWorkspaceId: context.workspaceId, ...fields }, epoch);
        if (!currentScope(identity)) return;
        if (version !== generation) { status('替换条件已更改，请重新预览。'); return; }
        if (key(result) !== identity) throw new Error('作品资料库已变化，请重新读取后预览。');
        plan = { ...result, fields };
        selected = new Set(result.matches.flatMap((row, i) => !previousSelection || previousSelection.has(rowKey(row)) ? [i] : []));
        previousSelection = null;
        byId('replace-review').hidden = !result.matches.length;
        renderRows();
        byId('replace-skipped').hidden = !result.skipped.length;
        byId('replace-skipped-summary').textContent = '查看略过的 ' + result.skipped.length + ' 句对白';
        moreSkipped();
        note.textContent = result.matches.length ? '共 ' + result.matches.length + ' 句可替换，略过 ' + result.skipped.length + ' 句。' :
          result.skipped.length ? '命中的对白均已略过，可展开查看原因。' : '没有找到可替换的对白。';
        status(note.textContent);
      } catch (error) {
        if (!currentScope(identity) || version !== generation) return;
        clearPreview();
        note.textContent = error.message; throw error;
      }
    }, { preserveReview: true });
  }

  function write(undo) {
    if (blocked || !currentScope(scope) || (undo ? !history?.batchId || !history.remaining : !plan || !selected.size)) return;
    if (!undo && JSON.stringify(inputs()) !== JSON.stringify(plan.fields)) {
      clearPreview(); note.textContent = '替换条件已更改，请重新预览。'; buttons(); return;
    }
    const context = getContext(), identity = scope;
    const input = undo ? { ...context, batchId: history.batchId } :
      { ...context, token: plan.token, indices: [...selected].sort((a, b) => a - b) };
    const verb = undo ? '撤销' : '替换';
    writing = true;
    return perform('正在' + verb + '对白…', async epoch => {
      try {
        let result;
        try { result = await request(undo ? 'replace-undo' : 'replace-apply', input, epoch); }
        catch (error) {
          if (!currentScope(identity)) return;
          clearPreview(true);
          showHistory(null); historyNeeded = false;
          note.textContent = error.message + ' 请刷新撤销记录或重新预览。';
          throw error;
        }
        if (!currentScope(identity)) return;
        clearPreview();
        const text = '已' + verb + ' ' + result.applied + ' 个场景。';
        let refreshError = '';
        if (result.applied || result.issues.length) {
          try { await onWrite(epoch); }
          catch (error) { refreshError = '重新读取场景失败。' + error.message; }
        }
        if (!currentScope(identity)) return;
        historyNeeded = false; showHistory(result);
        byId('replace-issues').replaceChildren(...result.issues.map(issue => element('li', issue)));
        note.textContent = text + (result.issues.length ? '请查看下方未完成的场景。' : '') + refreshError;
        status(note.textContent, result.issues.length || refreshError ? 'error' : '');
      } finally { writing = false; buttons(); }
    }, { preserveReview: true, commit: true });
  }

  query.oninput = replacement.oninput = matchCase.onchange = () => {
    clearPreview(); note.textContent = ''; byId('replace-issues').replaceChildren(); buttons();
  };
  query.onkeydown = replacement.onkeydown = event => {
    if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229) return;
    event.preventDefault(); return preview();
  };
  section.ontoggle = scheduleHistory;
  byId('replace-preview').onclick = preview;
  byId('replace-history').onclick = readHistory;
  byId('replace-undo').onclick = () => write(true);
  byId('replace-apply').onclick = () => write(false);
  byId('replace-all').onclick = () => { if (plan && !blocked) selected = new Set(plan.matches.map((_, i) => i)); buttons(); };
  byId('replace-none').onclick = () => { selected.clear(); buttons(); };
  byId('replace-prev').onclick = () => { page--; renderRows(); };
  byId('replace-next').onclick = () => { page++; renderRows(); };
  byId('replace-skipped-more').onclick = moreSkipped;
  return {
    refresh() { syncScope(); clearPreview(true); showHistory(null); historyNeeded = true; buttons(); scheduleHistory(); },
    controls(value) { blocked = value; syncScope(); buttons(); scheduleHistory(); },
  };
}

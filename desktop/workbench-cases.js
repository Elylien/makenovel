'use strict';

function createWorkbenchCases({ getContext, getReport, loadInput, runBatch }) {
  const api = window.RouteCases;
  const name = byId('case-name');
  const list = byId('case-list');
  const progress = byId('case-progress');
  const rows = new Map();
  const outcomes = new Map();
  let scopeKey = '';
  let store = null;
  let items = [];
  let active = null;
  let blocked = false;
  let lastReport;
  let savable = false;

  const key = context => context ? JSON.stringify([context.workspaceId, context.gameName]) : '';
  const message = text => { byId('case-status').textContent = text; };
  const inScope = () => scopeKey !== '' && scopeKey === key(getContext());
  const editable = item => !blocked && !active && store && inScope() && items.includes(item);
  function setOutcome(id, outcome) {
    outcomes.set(id, outcome);
    const row = rows.get(id);
    if (!row) return;
    row.result.replaceChildren();
    const badge = element('span', outcome.title, 'pill ' + (outcome.tone || ''));
    row.result.append(badge);
    if (outcome.notes?.length) {
      const notes = element('ul');
      for (const note of outcome.notes) notes.append(element('li', note));
      row.result.append(notes);
    }
    row.update.hidden = !outcome.replacement;
    row.update.disabled = row.update.hidden || blocked || !!active;
  }

  function updateControls() {
    const locked = blocked || !!active || !store;
    name.disabled = !store;
    byId('case-save').disabled = locked || !savable || !name.value.trim();
    byId('case-run-all').disabled = locked || !items.length;
    byId('case-refresh').disabled = blocked || !!active || !scopeKey;
    byId('case-stop').hidden = !active || active.total < 2;
    byId('case-stop').disabled = !active || active.stop || active.current >= active.total;
    for (const row of rows.values()) {
      row.run.disabled = row.load.disabled = row.remove.disabled = locked;
      row.update.disabled = locked || row.update.hidden;
    }
  }

  function action(caption, kind, handler) {
    const button = element('button', caption, 'small-button quiet');
    button.type = 'button'; button.dataset.caseAction = kind; button.onclick = handler;
    return button;
  }

  function renderList() {
    list.replaceChildren(); rows.clear();
    byId('case-count').textContent = `已保存的用例（${items.length}）`;
    for (const item of items) {
      const li = element('li', undefined, 'case-item');
      li.dataset.caseId = item.id;
      const title = element('h4', item.name); title.tabIndex = -1;
      const route = relative(item.input.entryPath);
      li.append(title, element('p', `${route} · 选项序列 ${item.input.choices.join(' → ') || '（空）'}`, 'case-input'),
        element('p', '预期 · ' + api.describe(item.expected)));
      const details = element('details');
      details.append(element('summary', '查看初态与完整预期'));
      const record = element('pre'); details.append(record);
      details.ontoggle = () => { record.textContent = details.open ? JSON.stringify({ input: item.input, expected: item.expected }, null, 2) : ''; };
      const result = element('div', undefined, 'case-result'); result.dataset.caseResult = '';
      const buttons = element('div', undefined, 'case-actions');
      const load = action('载入试走参数', 'load', () => {
        if (!editable(item)) return;
        try { loadInput(item.input); message(`已载入「${item.name}」的参数，可在上方调整或试走。`); }
        catch (error) { message(error.message); }
      });
      const run = action('重跑这一条', 'run', () => { if (editable(item)) return runCases([item]); });
      const update = action('用这次结果更新预期', 'update', () => {
        const outcome = outcomes.get(item.id);
        if (!editable(item) || !outcome?.replacement) return;
        try {
          store.update(item.id, outcome.replacement);
          reload(); setOutcome(item.id, { title: '已采用本次重跑结果', tone: 'good' });
          rows.get(item.id)?.title.focus();
          message(`已更新「${item.name}」的预期。`);
        } catch (error) { message(error.message); }
      });
      const remove = action('删除用例', 'remove', () => {
        if (!editable(item)) return;
        try {
          const index = items.indexOf(item);
          store.remove(item.id); outcomes.delete(item.id); reload();
          (rows.get(items[Math.min(index, items.length - 1)]?.id)?.title || name).focus();
          message(`已删除「${item.name}」。`);
        } catch (error) { message(error.message); }
      });
      buttons.append(load, run, update, remove); li.append(details, result, buttons); list.append(li);
      rows.set(item.id, { title, load, run, update, remove, result });
      setOutcome(item.id, outcomes.get(item.id) || { title: '尚未重跑' });
    }
    updateControls();
  }

  function reload() {
    const next = store.list();
    const versions = new Map(next.map(item => [item.id, item]));
    for (const item of items) {
      const current = versions.get(item.id);
      if (!current || JSON.stringify(current) !== JSON.stringify(item)) outcomes.delete(item.id);
    }
    items = next; renderList();
  }
  function refresh(retryStore = true) {
    const context = getContext(), next = key(context);
    if (next !== scopeKey) {
      scopeKey = next; active = null; store = null; items = []; outcomes.clear();
      name.value = ''; progress.textContent = ''; lastReport = undefined; savable = false;
      renderList(); message(next ? '' : '读取作品后可使用用例库。');
      retryStore = true;
    }
    if (next && !store && retryStore) {
      try { store = api.create(window.localStorage, context.workspaceId, context.gameName); reload(); lastReport = undefined; }
      catch (error) { store = null; message(error.message); }
    }
    const report = getReport();
    if (report !== lastReport) {
      lastReport = report;
      savable = !!store && !!report && report.workspaceId === context.workspaceId &&
        report.gameName === context.gameName && api.canSave(report);
      if (store) message(savable ? '可以把这次试走保存为用例。' : '试走到结局或可选择的分支后，再保存用例。');
    }
    updateControls();
  }

  async function runCases(batchItems) {
    if (active || blocked || !inScope() || !batchItems.length) return;
    const batch = { total: batchItems.length, current: 0, stop: false };
    active = batch;
    const isCurrent = () => active === batch && inScope();
    const counts = { pass: 0, diff: 0, fail: 0 };
    for (const item of batchItems) setOutcome(item.id, { title: '等待重跑' });
    updateControls();
    try {
      await runBatch(async execute => {
        for (const item of batchItems) {
          if (!isCurrent() || batch.stop) break;
          batch.current++;
          progress.textContent = `正在重跑 ${batch.current} / ${batch.total} · ${item.name}`;
          setOutcome(item.id, { title: '正在重跑' }); updateControls();
          try {
            const actual = await execute(item.input);
            if (!isCurrent()) return;
            if (key(actual) !== scopeKey) {
              batch.stop = true;
              throw new Error('报告所属的资料库或作品已变化，请重新读取作品。');
            }
            const notes = api.compare(item.expected, actual);
            if (!api.canSave(actual)) {
              counts.fail++;
              setOutcome(item.id, { title: '未到达可保存的结果', tone: 'error', notes });
            } else if (notes.length) {
              counts.diff++;
              setOutcome(item.id, { title: '发现差异', tone: 'warning', notes, replacement: actual });
            } else {
              counts.pass++;
              const missing = !Object.hasOwn(item.expected, 'locals') ? '局部变量' :
                !Object.hasOwn(item.expected, 'callerFrames') ? '调用场景的状态' : null;
              setOutcome(item.id, missing ? { title: '符合已记录的预期',
                notes: ['旧用例没有记录' + missing + '。更新预期后，下次重跑会一并核对。'], replacement: actual,
              } : { title: '符合预期', tone: 'good' });
            }
          } catch (error) {
            if (!isCurrent()) return;
            if (['STALE_UI', 'WORKBENCH_DISCARDED', 'WORKSPACE_CHANGED'].includes(error.code)) batch.stop = true;
            counts.fail++;
            setOutcome(item.id, { title: '重跑失败', tone: 'error', notes: [error.message] });
          }
        }
      });
    } catch (error) { if (isCurrent()) message(error.message); }
    finally {
      if (isCurrent()) {
        const remaining = batchItems.slice(batch.current);
        for (const item of remaining) setOutcome(item.id, { title: '本轮未运行' });
        active = null;
        progress.textContent = `${counts.pass} 条符合预期，${counts.diff} 条有差异，${counts.fail} 条失败` +
          (remaining.length ? `，${remaining.length} 条未运行。` : '。');
        updateControls();
      }
    }
  }

  name.oninput = updateControls;
  function save() {
    const report = getReport();
    if (blocked || active || !inScope() || !store || !name.value.trim() || report !== lastReport || !savable) return;
    try {
      const item = store.save(name.value.trim(), report);
      name.value = ''; reload(); rows.get(item.id)?.title.focus(); message(`已保存「${item.name}」。`);
    } catch (error) { message(error.message); }
  }
  name.onkeydown = event => {
    if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229) return;
    event.preventDefault(); save();
  };
  byId('case-save').onclick = save;
  byId('case-refresh').onclick = () => {
    if (blocked || active || !inScope()) return;
    try {
      if (store) { reload(); message('已重新读取本机用例。'); }
      else refresh();
    } catch (error) { message(error.message); }
  };
  byId('case-run-all').onclick = () => runCases(items.slice());
  byId('case-stop').onclick = () => {
    if (!active) return;
    active.stop = true; progress.textContent = `等待当前用例完成，后续用例将停止（${active.current} / ${active.total}）。`;
    updateControls();
  };
  return { refresh, controls(value) { blocked = value; refresh(false); } };
}

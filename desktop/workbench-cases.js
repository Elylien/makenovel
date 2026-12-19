'use strict';

function createCheckpointEditor(api, message) {
  const panel = byId('point-panel'), picker = byId('point-event'), list = byId('point-list');
  const confirm = byId('point-confirm'), apply = byId('point-apply');
  let report, editing, events = [], locked = false, focusEditor = false;
  const selected = new Map(), buttons = new Map();
  const describe = point => api.pointName(point) + ' · ' + point.label;
  const scalar = value => ['string', 'boolean'].includes(typeof value) || Number.isFinite(value);
  function controls(value = locked) {
    locked = value;
    panel.inert = locked;
    picker.disabled = byId('point-add').disabled = locked || !events.length;
    apply.disabled = locked || !editing || (!byId('point-confirm-line').hidden && !confirm.checked);
    for (const [index, button] of buttons) {
      button.disabled = locked;
      button.textContent = selected.has(index) ? '查看检查点' : '在此检查';
    }
    if (!locked && focusEditor) {
      focusEditor = false;
      const title = byId('point-title');
      title.focus({ preventScroll: true }); title.scrollIntoView({ block: 'center' });
    }
  }
  const changed = () => { confirm.checked = false; controls(); };
  confirm.onchange = () => controls();
  function checkbox(label, checked, handler) {
    const wrapper = element('label', undefined, 'point-check');
    const box = element('input'); box.type = 'checkbox'; box.checked = checked;
    box.onchange = () => { handler(box.checked); changed(); };
    wrapper.append(box, element('span', label));
    return wrapper;
  }
  function render(focus) {
    list.replaceChildren();
    const entries = [...selected.entries()].sort(([a], [b]) => a - b);
    for (const [index, draft] of entries) {
      const event = events[index];
      const row = element('li'), title = element('h5', describe(event)); title.tabIndex = -1;
      row.append(title);
      if (event.kind === 'dialogue' && !event.anchor?.startsWith('id:')) {
        row.append(element('p', '这句没有稳定节点标识。改稿后若原句丢失或有多个候选，需要重新绑定。', 'hint'));
      }
      const options = element('div', undefined, 'point-options');
      if (event.kind === 'dialogue') options.append(
        checkbox('对白原文', draft.text, value => { draft.text = value; }),
        checkbox('说话人', draft.speaker, value => { draft.speaker = value; }));
      else options.append(element('span', '必经场景 · 核对次数与顺序', 'hint'));
      const remove = element('button', '移除检查点', 'small-button quiet');
      remove.type = 'button';
      remove.onclick = () => {
        if (locked) return;
        selected.delete(index); render(); picker.value = String(index); picker.focus();
      };
      options.append(remove); row.append(options);
      if (event.values) {
        const details = element('details'), heading = element('summary'), fields = element('div', undefined, 'point-vars');
        const update = () => { heading.textContent = '核对当前位置的变量 · 已选 ' + draft.variables.length + ' 项'; };
        let available = false;
        for (const [scope, label] of Object.entries(api.scopes)) {
          for (const [name, value] of Object.entries(event.values[scope] ?? {})) {
            if (!scalar(value)) continue;
            available = true;
            const matches = item => item.scope === scope && item.name === name;
            fields.append(checkbox(label + ' ' + name + ' = ' + JSON.stringify(value), draft.variables.some(matches), on => {
              draft.variables = draft.variables.filter(item => !matches(item));
              if (on) draft.variables.push({ scope, name });
              update();
            }));
          }
        }
        update(); details.append(heading, fields);
        row.append(available ? details : element('p', '这里还没有已设置的变量。', 'hint'));
      } else row.append(element('p', '此处变量快照超出报告限额，不能自动核对变量。', 'hint'));
      const visual = element('label', '需画面复核（选填）', 'point-visual');
      const note = element('input'); note.type = 'text'; note.maxLength = 160;
      note.placeholder = '要核对的角色、位置或背景'; note.value = draft.visual;
      note.oninput = () => { draft.visual = note.value; changed(); };
      visual.append(note); row.append(visual); list.append(row);
      if (focus === index) { title.focus({ preventScroll: true }); title.scrollIntoView({ block: 'center' }); }
    }
    changed();
  }
  function add(index) {
    if (locked || !events[index]) return;
    if (!selected.has(index)) {
      if (selected.size >= api.maxPoints) { message('每条用例最多选择 32 个检查点。'); return; }
      const isLine = events[index].kind === 'dialogue';
      selected.set(index, { index, text: isLine, speaker: isLine, visual: '', variables: [] });
    }
    picker.value = String(index);
    render(index);
  }
  byId('point-add').onclick = () => add(Number(picker.value));
  function reset(actual) {
    report = actual; editing = null; focusEditor = false; selected.clear(); buttons.clear();
    events = api.moments(report);
    panel.hidden = !events.length;
    byId('case-new').hidden = false; byId('point-edit').hidden = true;
    byId('point-title').textContent = '这条路线的检查点';
    list.replaceChildren(); picker.replaceChildren();
    for (const event of events) {
      const option = element('option', '第 ' + event.step + ' 步 · ' + describe(event));
      option.value = String(event.index); picker.append(option);
    }
    picker.value = '0';
    controls();
  }
  function begin(item) {
    if (!events.length) { message('本次没有可用的检查轨迹，请核对路线状态或降低步数上限。原预期仍保留。'); return; }
    editing = item;
    byId('case-new').hidden = true; byId('point-edit').hidden = false;
    const title = byId('point-title');
    title.textContent = '编辑检查点 · ' + item.name;
    const prior = api.inspectPoints(item.expected, report);
    const review = [];
    for (const { point, actual, messages } of prior) {
      if (messages.length) review.push(...messages);
      if (!actual) continue;
      const variables = point.variables.filter(v => scalar(actual.values?.[v.scope]?.[v.name]));
      selected.set(actual.index, { index: actual.index, text: Object.hasOwn(point, 'text'),
        speaker: Object.hasOwn(point, 'speaker'), visual: point.visual, variables });
    }
    byId('point-confirm-line').hidden = !prior.length;
    review.push('只更新检查点，保留用例初态和原来的终点预期。未匹配的旧位置或变量需重新选择，未选内容将移除。');
    byId('point-review').textContent = review.join('\n');
    focusEditor = true; render();
  }
  function buttonFor(step) {
    const event = events.find(item => item.kind === 'dialogue' && item.step === step);
    if (!event) return null;
    const button = element('button', '在此检查', 'small-button quiet point-link');
    button.type = 'button'; button.disabled = locked;
    button.onclick = () => add(event.index);
    buttons.set(event.index, button);
    return button;
  }
  function cancel() {
    editing = null; focusEditor = false; selected.clear();
    byId('case-new').hidden = false; byId('point-edit').hidden = true;
    byId('point-title').textContent = '这条路线的检查点';
    render();
  }
  byId('point-cancel').onclick = () => { cancel(); byId('case-name').focus(); message('未更改原用例。'); };
  return { begin, cancel, reset, controls, buttonFor, editing: () => editing, selection: () => [...selected.values()] };
}

function createWorkbenchCases({ getContext, getReport, loadInput, runBatch, editRoute, verify, locate }) {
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
  const points = createCheckpointEditor(api, message);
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
    if (outcome.location) row.result.append(action('定位首个偏差', 'locate', () => {
      if (!blocked && !active && inScope()) return locate(outcome.source, outcome.location);
    }));
    row.update.hidden = !outcome.replacement;
    row.update.disabled = row.update.hidden || blocked || !!active;
  }

  function updateControls() {
    const locked = blocked || !!active || !store;
    points.controls(locked || !savable);
    name.disabled = locked;
    byId('case-save').disabled = locked || !savable || !!points.editing() || !name.value.trim();
    byId('case-run-all').disabled = locked || !items.length;
    byId('case-refresh').disabled = blocked || !!active || !scopeKey;
    byId('case-stop').hidden = !active || active.total < 2;
    byId('case-stop').disabled = !active || active.stop || active.current >= active.total;
    for (const row of rows.values()) {
      row.run.disabled = row.load.disabled = row.remove.disabled = row.edit.disabled = locked;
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
      if (item.expected.checkpoints?.length) {
        const assertions = element('ol', undefined, 'case-assertions');
        for (const point of item.expected.checkpoints) {
          const labels = [api.pointName(point)];
          if (point.kind === 'scene') labels.push('必经场景');
          else {
            labels.push('「' + point.label + '」');
            if (Object.hasOwn(point, 'text')) labels.push('核对对白');
            if (Object.hasOwn(point, 'speaker')) labels.push('核对说话人');
          }
          for (const v of point.variables) labels.push(api.scopes[v.scope] + ' ' + v.name + ' = ' + JSON.stringify(v.value));
          if (point.visual) labels.push('需画面复核：' + point.visual);
          assertions.append(element('li', labels.join(' · ')));
        }
        li.append(assertions);
      }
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
      const edit = action('编辑检查点', 'edit-points', () => {
        if (editable(item)) return editRoute(item.input, () => { if (items.includes(item)) points.begin(item); });
      });
      const update = action('用这次结果更新预期', 'update', () => {
        const outcome = outcomes.get(item.id);
        if (!editable(item) || !outcome?.replacement) return;
        return verified(outcome.replacement, () => {
          store.update(item.id, outcome.replacement);
          reload(); setOutcome(item.id, { title: '已采用本次重跑结果', tone: 'good' });
          rows.get(item.id)?.title.focus();
          message(`已更新「${item.name}」的预期。`);
        });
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
      buttons.append(load, run, edit, update, remove); li.append(details, result, buttons); list.append(li);
      rows.set(item.id, { title, load, run, edit, update, remove, result });
      setOutcome(item.id, outcomes.get(item.id) || { title: '尚未重跑' });
    }
    updateControls();
  }

  function reload() {
    const next = store.list();
    if (points.editing()) points.cancel();
    clearSummary();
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
      points.reset(null); clearSummary();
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
      points.reset(savable ? report : null);
      if (store) message(!savable ? '试走到结局或可选择的分支后，再保存用例。' :
        report.checkpointTrace?.events?.length ? '可以把这次试走保存为用例。' :
          '可以保存终点预期。本次没有可用的检查点记录。若路线过长，请缩短后重试。');
    }
    updateControls();
  }

  function clearSummary() {
    progress.textContent = '';
    byId('case-first').hidden = true; byId('case-first').replaceChildren();
    byId('case-sources').hidden = true; byId('case-revisions').textContent = '';
  }

  function expire() {
    clearSummary();
    for (const [id, outcome] of outcomes) {
      if (outcome.source || outcome.replacement) setOutcome(id, { title: '结果已过期', tone: 'warning' });
    }
    if (lastReport) savable = false;
    if (lastReport || outcomes.size) progress.textContent = '结果已过期，请重新试走或重跑后再保存。';
    updateControls();
  }

  function verified(report, commit) {
    return verify(report, error => {
      if (error) {
        message(error.message);
        if (error.code === 'CASE_STALE') expire();
      } else if (inScope()) {
        try { commit(); } catch (failure) { message(failure.message); }
      }
    });
  }

  byId('point-apply').onclick = () => {
    const report = getReport(), item = points.editing();
    if (!editable(item) || byId('point-apply').disabled || report !== lastReport || !savable) return;
    return verified(report, () => {
      store.setPoints(item.id, report, points.selection());
      reload(); rows.get(item.id)?.title.focus();
      message(`已更新「${item.name}」的检查点。原来的终点预期保持不变，请重跑核对。`);
    });
  };

  function assess(item, actual, source) {
    const checks = api.inspectPoints(item.expected, actual);
    const issue = checks.find(check => check.messages.length);
    const notes = api.compare(item.expected, actual, checks);
    const outcome = { source, notes };
    if (issue && notes[0] === issue.messages[0]) {
      outcome.change = issue.change;
      outcome.location = issue.location;
    }
    if (!api.canSave(actual)) {
      Object.assign(outcome, { category: 'fail', title: '未到达可保存的结果', tone: 'error' });
      const stop = actual.stop;
      if (Number.isSafeInteger(stop?.line) && stop.line > 0 && source.sources.some(file => file.path === stop.path)) {
        outcome.location = { path: stop.path, line: stop.line };
        notes[0] += ' ' + relative(stop.path) + ' 第 ' + stop.line + ' 行';
      }
    } else if (notes.length) {
      Object.assign(outcome, { category: 'diff', title: '发现差异', tone: 'warning' });
      if (issue) notes.push('请用「编辑检查点」逐项核对，重新绑定后再更新终点。');
      else outcome.replacement = actual;
    } else {
      const missing = !Object.hasOwn(item.expected, 'locals') ? '局部变量' :
        !Object.hasOwn(item.expected, 'callerFrames') ? '调用场景的状态' : null;
      Object.assign(outcome, { category: 'pass', title: '符合预期', tone: 'good' });
      if (missing) {
        notes.push('旧用例没有记录' + missing + '。更新预期后，下次重跑会一并核对。');
        Object.assign(outcome, { title: '符合已记录的预期', tone: '', replacement: actual });
      }
    }
    if (actual.omissions.length) notes.push('已省略 ' + actual.omissions.length + ' 项演出，未核对画面或音频。');
    if (checks.some(check => check.point.visual)) {
      notes.push('需画面复核。请按检查点中的说明，在实际预览中核对。');
      if (outcome.category === 'pass') Object.assign(outcome, { title: '控制流符合预期 · 需画面复核', tone: '' });
    }
    return outcome;
  }

  function showSummary(results, source) {
    const counts = { pass: 0, diff: 0, fail: 0 };
    const affected = [];
    if (source) {
      const version = api.sourceKey(source);
      for (const [id, outcome] of outcomes) {
        if (outcome.source && api.sourceKey(outcome.source) !== version) setOutcome(id, { title: '结果已过期', tone: 'warning' });
      }
      if (savable && api.sourceKey(lastReport) !== version) {
        savable = false; message('上方试走版本已过期，请重新试走。');
      }
    }
    for (const [item, outcome] of results) {
      counts[outcome.category]++;
      setOutcome(item.id, outcome);
      if (outcome.category !== 'pass') affected.push(item);
    }
    progress.textContent = `${counts.pass} 条符合预期，${counts.diff} 条有差异，${counts.fail} 条失败。仅核对已保存脚本的控制流。`;
    if (source) {
      byId('case-sources').hidden = false;
      byId('case-revisions').textContent = source.sources.map(file => relative(file.path) + '  ' + file.revision).join('\n');
    }
    if (!affected.length) return;
    const first = affected[0], outcome = results.get(first), panel = byId('case-first');
    panel.hidden = false;
    panel.append(element('strong', '首个偏差 · ' + first.name));
    if (outcome.change) workbenchChanges.checkpoint(panel, outcome.change);
    else panel.append(element('p', outcome.notes[0]));
    if (outcome.location) panel.append(action('定位首个偏差', 'locate', () => {
      if (!blocked && !active && inScope()) return locate(source, outcome.location);
    }));
    if (affected.length > 1) panel.append(element('p', '另需查看：' + affected.slice(1).map(item => item.name).join('、')));
  }

  async function runCases(batchItems) {
    if (active || blocked || !inScope() || !batchItems.length) return;
    try { store.forgetChecks(batchItems); } catch { /* Optional release summary is unavailable. */ }
    const batch = { total: batchItems.length, current: 0, stop: false };
    active = batch;
    const isCurrent = () => active === batch && inScope();
    clearSummary();
    const results = new Map();
    let reference, referenceKey, expired;
    for (const item of batchItems) setOutcome(item.id, { title: '等待重跑' });
    updateControls();
    try {
      await runBatch(async (execute, recheck) => {
        for (const item of batchItems) {
          if (!isCurrent() || batch.stop) break;
          batch.current++;
          progress.textContent = `正在重跑 ${batch.current} / ${batch.total} · ${item.name}`;
          setOutcome(item.id, { title: '正在重跑' }); updateControls();
          try {
            const actual = await execute(item.input);
            if (!isCurrent()) return;
            let version;
            try { version = api.sourceKey(actual); } catch (error) { expired = error.message; break; }
            if (key(actual) !== scopeKey || (reference && version !== referenceKey)) {
              expired = '资料库、作品或源码版本已变化。'; break;
            }
            reference ??= { workspaceId: actual.workspaceId, gameName: actual.gameName, sources: actual.sources };
            referenceKey = version;
            results.set(item, assess(item, actual, reference));
            setOutcome(item.id, { title: '待复核版本' });
          } catch (error) {
            if (!isCurrent()) return;
            if (['STALE_UI', 'WORKBENCH_DISCARDED', 'WORKSPACE_CHANGED', 'SCENE_CHANGED', 'SCENE_CATALOG_CHANGED'].includes(error.code)) {
              expired = '运行中资料库或源码已变化。'; break;
            }
            results.set(item, { category: 'fail', title: '重跑失败', tone: 'error', notes: [error.message] });
            setOutcome(item.id, { title: '重跑失败，待复核版本' });
          }
        }
        if (expired || !isCurrent() || batch.stop || !reference) return;
        progress.textContent = '正在复核本批次的全部场景版本…';
        try {
          const latest = await recheck();
          if (!isCurrent()) return;
          if (api.sourceKey(latest) !== referenceKey) expired = '运行后源码版本已变化。';
          else if (!store.unchanged(batchItems)) expired = '本机用例已变化，请刷新用例库。';
          else if (!batch.stop && results.size === batchItems.length) {
            try { await store.recordChecks(reference, results); }
            catch { message('本机无法保存发布页的路线摘要，运行结果仍可在此查看。'); }
          }
        } catch (error) { expired = '无法复核本批次版本。' + error.message; }
      });
    } catch (error) { expired = error.message; }
    finally {
      if (isCurrent()) {
        const remaining = batchItems.slice(batch.current);
        for (const item of remaining) setOutcome(item.id, { title: '本轮未运行' });
        active = null;
        if (expired || batch.stop || results.size !== batchItems.length) {
          if (expired) expire();
          const title = expired ? '结果已过期' : '已停止，版本未复核';
          for (const item of batchItems.slice(0, batch.current)) setOutcome(item.id, { title, tone: 'warning' });
          progress.textContent = title + '。' + (expired || '') + remaining.length + ' 条未运行。请重新运行。';
        } else showSummary(results, reference);
        updateControls();
      }
    }
  }

  name.oninput = updateControls;
  function save() {
    const report = getReport();
    if (blocked || active || !inScope() || !store || !name.value.trim() || report !== lastReport || !savable) return;
    if (points.editing()) return;
    return verified(report, () => {
      const item = store.save(name.value.trim(), report, points.selection());
      name.value = ''; reload(); rows.get(item.id)?.title.focus(); message(`已保存「${item.name}」。`);
    });
  }
  name.onkeydown = event => {
    if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229) return;
    event.preventDefault(); return save();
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
  return { refresh, expire, buttonFor: points.buttonFor, controls(value) { blocked = value; refresh(false); } };
}

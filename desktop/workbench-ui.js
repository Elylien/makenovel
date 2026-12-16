'use strict';
const byId = id => document.getElementById(id);
const view = { epoch: 0, projects: [], gameName: '', pinnedGame: '', path: '', scenes: [], source: null, report: null, review: null,
  validated: false, busy: false, committing: false, discarding: false, barrier: Promise.resolve(), tab: 'check', operation: null };
let requestTail = Promise.resolve();
const stale = () => Object.assign(new Error('旧操作已取消。'), { code: 'STALE_UI' });
const current = epoch => { if (epoch !== view.epoch) throw stale(); };
const element = (tag, text, className) => { const node = document.createElement(tag); if (text !== undefined) node.textContent = text; if (className) node.className = className; return node; };
const relative = path => String(path || '').replace(/^game\/scene\//, '');
const target = () => ({ gameName: view.gameName, path: view.path });
const inputDrafts = window.WorkbenchDrafts.create({
  get length() { return window.localStorage.length; },
  key: index => window.localStorage.key(index),
  getItem: key => window.localStorage.getItem(key),
  setItem: (key, value) => window.localStorage.setItem(key, value),
  removeItem: key => window.localStorage.removeItem(key),
});
const selectedNodes = new Map();
const tabs = ['check', 'routes', 'references', 'search', 'edit', 'review'];
const referenceView = { report: null, page: 0, pages: 0, expanded: null };
const referencePageSize = 50;
const referenceStatuses = { present: '文件存在', missing: '缺失文件', dynamic: '动态路径', external: '外部资源', unresolved: '待人工判断' };
const assetManager = createWorkbenchAssets();
const storySearch = createWorkbenchSearch();
const dialogueReplace = createWorkbenchReplace({ getContext: routeCaseContext, perform, request, onWrite: afterSavedEdits });
const routeMap = createWorkbenchRouteMap({ locate: locateMapLine });
const caseLibrary = createWorkbenchCases({
  getContext: routeCaseContext,
  getReport: () => view.routeReport,
  loadInput(input) {
    if (!view.scenes.some(scene => scene.path === input.entryPath)) throw new Error('用例的起始场景已移除，请检查作品目录。');
    applyRouteInput(input);
    view.routeReport = null;
    renderRoute();
    byId('run-story').focus();
  },
  editRoute(input, afterRun) {
    if (!view.scenes.some(scene => scene.path === input.entryPath)) {
      status('用例的起始场景已移除，请检查作品目录。', 'error'); return;
    }
    applyRouteInput(input);
    return runRoute(input, afterRun);
  },
  verify: verifyCaseVersion,
  locate: locateCaseDifference,
  runBatch: replayCases,
});
let routeChoiceButtons = [];
const sceneScope = source => JSON.stringify([source.workspaceId, source.gameName, source.path]);
function draftWarning(error) { byId('draft-warning').hidden = !error; byId('draft-warning').textContent = error?.message || ''; }
function inputContext(kind) {
  if (!view.source || !view.input) return null;
  return { workspaceId: view.source.workspaceId, gameName: view.source.gameName, path: view.source.path, nodeId: view.input.nodeId, kind };
}
function targetSnippet() {
  if (!view.source) return '';
  const node = view.source.nodes.find(item => item.nodeId === view.input?.nodeId);
  return node ? view.source.text.split(/\r\n|\n|\r/).slice(node.startLine, (node.endLine ?? node.startLine) + 1).join('\n') : '场景末尾';
}
function renderInputDrafts() {
  for (const kind of ['text', 'statement']) {
    const candidate = view.input?.candidates[kind], ref = view.input?.refs[kind];
    byId(`draft-${kind}-conflict`).hidden = !candidate || !!ref;
    if (candidate && !ref) {
      byId(`draft-${kind}-conflict-note`).textContent = '发现其他保存版本的输入稿，尚未应用到当前输入框。请对照当前片段后决定是否继续使用。';
      byId(`draft-${kind}-old`).textContent = candidate.text || '（旧稿为空白输入）';
      byId(`draft-${kind}-current`).textContent = targetSnippet();
    }
  }
}
function saveInput(kind, force = false) {
  const context = inputContext(kind); if (!context) return;
  const text = byId(kind).value;
  if (!force && text === view.input.seen[kind]) return;
  const result = inputDrafts.put(context, view.source.revision, text, targetSnippet());
  view.input.seen[kind] = text; view.input.refs[kind] = result.entry || null;
  byId(`draft-${kind}-state`).textContent = result.ok ? (text ? '输入已保存在本机，尚未写入作品。' : '空白输入已保存在本机，尚未写入作品。') : '输入仅暂留当前窗口，尚未持久保存。';
  draftWarning(result.error); renderInputDrafts();
}
function saveInputs() { for (const kind of ['text', 'statement']) saveInput(kind); }
function restoreInputs() {
  if (!view.source) return;
  view.input = { nodeId: byId('node').value, refs: {}, seen: {}, candidates: {} };
  selectedNodes.set(sceneScope(view.source), view.input.nodeId);
  let error;
  for (const kind of ['text', 'statement']) {
    const result = inputDrafts.read(inputContext(kind), view.source.revision);
    byId(kind).value = result.current?.text ?? ''; view.input.seen[kind] = byId(kind).value;
    view.input.refs[kind] = result.current; view.input.candidates[kind] = result.stale[0] || null;
    byId(`draft-${kind}-state`).textContent = result.current ? (result.localOnly ? '已恢复当前窗口中的输入，尚未持久保存。' : result.current.text ? '已恢复此保存版本的本机输入稿。' : '已恢复此保存版本的空白输入。') : '仅保存到本机。';
    if (result.error) error = result.error;
  }
  draftWarning(error); renderInputDrafts(); controls();
}
for (const kind of ['text', 'statement']) {
  byId(`draft-${kind}-restore`).onclick = () => {
    if (view.busy || !view.input?.candidates[kind]) return;
    byId(kind).value = view.input.candidates[kind].text; saveInput(kind, true); controls();
  };
  byId(`draft-${kind}-dismiss`).onclick = () => {
    if (view.busy || !view.input?.candidates[kind]) return;
    const result = inputDrafts.consume([view.input.candidates[kind]]); restoreInputs(); if (!result.ok) draftWarning(result.error);
  };
  byId(`draft-${kind}-forget`).onclick = () => {
    if (view.busy || !view.input?.refs[kind]) return;
    const result = inputDrafts.consume([view.input.refs[kind]]); byId(kind).value = ''; view.input.seen[kind] = ''; restoreInputs(); if (!result.ok) draftWarning(result.error);
  };
}
function status(message, tone = '', details = null) {
  byId('status').textContent = message; byId('status').className = 'status' + (tone ? ' ' + tone : '');
  byId('status-details').hidden = !details; byId('status-footer').hidden = !details; byId('status-error-link').hidden = !details; byId('error-details').textContent = details ? JSON.stringify(details, null, 2) : '';
}
byId('status-error-link').onclick = () => { byId('status-details').open = true; byId('status-details-summary').focus(); byId('status-details').scrollIntoView({ block: 'center' }); };
async function invoke(action, value) {
  const response = await window.authorWorkbench.invoke(action, value);
  if (!response.ok) throw Object.assign(new Error(response.error?.message || '操作未完成，请重试。'), response.error);
  return response.result;
}
function request(action, value, epoch = view.epoch) {
  const barrier = view.barrier;
  const next = requestTail.then(async () => { await barrier; current(epoch); const result = await invoke(action, value); current(epoch); return result; });
  requestTail = next.catch(() => {}); return next;
}
function clearReview(message = '尚无待审阅提案。请从场景编辑生成修改，或打开 MakeNovel 提案。') {
  view.review = null; view.validated = false; view.reviewDraftRefs = [];
  byId('review-empty').textContent = message; byId('review-empty').hidden = false; byId('review-content').hidden = true;
  byId('tab-review-count').hidden = true; byId('validation-results').replaceChildren();
  for (const id of ['review-target', 'review-summary', 'removed', 'added', 'review']) byId(id).textContent = '';
}
function clearSource(message = '从左侧目录选择一个已保存的场景。') {
  saveInputs(); view.input = null; renderInputDrafts();
  byId('back-to-search').hidden = true;
  view.source = null; byId('edit-content').hidden = true; byId('edit-empty').hidden = false; byId('edit-empty').textContent = message;
  byId('text').value = ''; byId('statement').value = ''; byId('node').replaceChildren();
  byId('source').replaceChildren(); byId('nodes').textContent = ''; byId('diagnostics').replaceChildren(); byId('source-details').open = false;
}
function resetContext({ keepSource = false, keepReport = false } = {}) {
  if (view.committing) return null;
  const epoch = ++view.epoch; clearReview('上下文已切换，旧提案已失效。请重新生成或打开提案。');
  assetManager.reset(!keepReport);
  if (!keepSource) clearSource('正在读取所选场景…');
  view.routeReport = null; renderRoute();
  if (!keepReport) { view.report = null; renderReport(); clearReferences(); storySearch.clear(); }
  view.discarding = true;
  // Discard bypasses the main-process request lock. New work still waits for all older IPC calls.
  view.barrier = invoke('discard').then(result => { if (epoch === view.epoch) view.discarding = false; return result; });
  view.barrier.catch(() => {}); controls(); return epoch;
}
async function perform(message, task, { epoch = view.epoch, replace = false, commit = false, preserveReview = false } = {}) {
  if (view.busy && !replace) return;
  const operation = {}; view.operation = operation; view.busy = true; view.committing = commit; controls(); status(message, 'busy');
  try { await task(epoch); }
  catch (error) {
    if (epoch !== view.epoch || error.code === 'STALE_UI' || error.code === 'WORKBENCH_DISCARDED') return;
    if (!preserveReview) view.validated = false;
    if (view.path && !view.source) byId('edit-empty').textContent = '未能读取场景。请查看错误信息，或点击“重新读取场景”重试。';
    if (view.review && !preserveReview) { byId('review-state').textContent = error.code === 'REVISION_CONFLICT' ? '提案已过期' : '需要重新校验'; byId('review-state').className = 'pill warning'; }
    const messages = { REVISION_CONFLICT: '场景已被其他操作修改。请重新读取场景，并根据新版本生成提案。', WORKSPACE_CHANGED: '作品目录已经变化，请刷新后重新准备提案。' };
    status((preserveReview ? null : messages[error.code]) || error.message, 'error', { code: error.code, message: error.message, details: error.details });
  } finally { if (view.operation === operation) { view.busy = false; view.committing = false; controls(); if (!openReleaseLine()) void assetManager.openPending(); } }
}
function controls() {
  const blocked = view.busy || view.discarding;
  assetManager.updateControls(blocked);
  storySearch.updateControls(blocked);
  dialogueReplace.controls(blocked);
  caseLibrary.controls(blocked);
  byId('game').disabled = !!view.pinnedGame || view.committing || !view.projects.length;
  byId('return-editor').disabled = view.committing || !!view.returningEditor;
  byId('refresh').disabled = view.committing;
  byId('read').disabled = view.committing || !view.path;
  byId('inspect').disabled = blocked || !view.gameName;
  byId('scan-references').disabled = blocked || !view.gameName;
  for (const id of ['reference-search', 'reference-filter']) byId(id).disabled = blocked;
  byId('reference-prev').disabled = blocked || referenceView.page === 0;
  byId('reference-next').disabled = blocked || referenceView.page + 1 >= referenceView.pages;
  for (const item of byId('reference-list').children) item.children[0].disabled = blocked;
  for (const id of ['route-entry', 'route-sequence', 'route-skip', 'route-variables', 'route-globals', 'route-limit', 'route-seed', 'run-story']) byId(id).disabled = blocked || !view.scenes.length;
  for (const { button, enabled } of routeChoiceButtons) button.disabled = blocked || !enabled;
  for (const id of ['node', 'text', 'statement', 'register', 'insert']) byId(id).disabled = blocked || !view.source;
  const selected = view.source?.nodes.find(node => node.nodeId && node.nodeId === byId('node').value);
  const block = selected && view.source.analysis.blocks.find(item => item.startLine === selected.startLine + 1);
  const dialogue = selected && block?.graphicalEditable && (selected.commandRaw === 'say' || block.kind === 'dialogue');
  byId('patch').disabled = blocked || !dialogue || !byId('text').value.trim();
  byId('insert').disabled = blocked || !view.source || !byId('statement').value.trim();
  byId('patch').textContent = view.review ? '用对白修改替换当前提案' : '生成对白提案';
  byId('register').textContent = view.review ? '用身份登记替换当前提案' : '登记缺失身份';
  byId('insert').textContent = view.review ? '用插入语句替换当前提案' : '生成插入提案';
  byId('import').disabled = blocked;
  for (const id of ['export', 'validate']) byId(id).disabled = blocked || !view.review;
  byId('discard').disabled = view.committing || !view.review;
  byId('commit').disabled = blocked || !view.review || !view.validated;
  for (const kind of ['text', 'statement']) {
    byId(`draft-${kind}-forget`).disabled = blocked || !view.input?.refs[kind];
    for (const action of ['restore', 'dismiss']) byId(`draft-${kind}-${action}`).disabled = blocked || !view.input?.candidates[kind];
  }
  document.querySelectorAll('[data-scene-path]').forEach(button => { button.disabled = view.committing; });
  byId('context-path').textContent = relative(view.path) || '尚未选择场景';
  byId('context-state').textContent = view.source ? '已读取保存版本' : view.path ? '尚未读取 / 需刷新' : '尚未选择';
  byId('context-state').className = 'pill' + (view.source ? ' good' : '');
}
const tabScroll = new Map();
let returnTab = 'check';
function selectTab(name, focus = false, restoreScroll = false) {
  const scroll = document.scrollingElement;
  const switchPanel = view.tab !== name;
  if (switchPanel && scroll) tabScroll.set(view.tab, scroll.scrollTop);
  if (name === 'check' || name === 'routes') returnTab = name;
  else if (name !== 'edit' && name !== 'review') returnTab = 'check';
  view.tab = name;
  byId('return-check').hidden = name !== 'edit' && name !== 'review';
  byId('return-check').textContent = returnTab === 'routes' ? '返回路线测试' : '返回作品检查';
  for (const item of tabs) {
    const active = item === name; byId('tab-' + item).setAttribute('aria-selected', String(active)); byId('tab-' + item).tabIndex = active ? 0 : -1; byId('panel-' + item).hidden = !active;
  }
  if (focus) byId('tab-' + name).focus();
  if (restoreScroll && switchPanel && scroll) scroll.scrollTop = tabScroll.get(name) || 0;
}
byId('return-check').onclick = () => selectTab(returnTab, true, true);
byId('return-editor').onclick = async () => {
  if (view.committing || view.returningEditor) return;
  const epoch = view.epoch; view.returningEditor = true; controls();
  try {
    // This focus-only action is independent of the queued author operations.
    // It must not discard a proposal, cancel a read, or clear unsaved input.
    await invoke('return-editor');
    if (epoch === view.epoch && !view.busy) status('已返回编辑器。工作台内容仍保留，可从任务栏切回。');
  } catch (error) {
    if (epoch === view.epoch) status(error.message, 'error', { code: error.code, message: error.message });
  } finally { view.returningEditor = false; controls(); }
};
for (const name of tabs) {
  byId('tab-' + name).onclick = () => selectTab(name, false, true);
  byId('tab-' + name).onkeydown = event => {
    let index = tabs.indexOf(name);
    if (event.key === 'ArrowRight') index = (index + 1) % tabs.length;
    else if (event.key === 'ArrowLeft') index = (index + tabs.length - 1) % tabs.length;
    else if (event.key === 'Home') index = 0; else if (event.key === 'End') index = tabs.length - 1; else return;
    event.preventDefault(); selectTab(tabs[index], true, true);
  };
}
function renderScenes() {
  const search = byId('scene-search').value.trim().toLocaleLowerCase();
  const visible = view.scenes.filter(scene => (scene.relativePath + ' ' + scene.name).toLocaleLowerCase().includes(search));
  byId('scene-count').textContent = view.scenes.length + ' 个'; byId('scene-list').replaceChildren();
  const buttons = [];
  for (const scene of visible) {
    const button = element('button', undefined, 'scene-item'); button.type = 'button'; button.dataset.scenePath = scene.path;
    button.setAttribute('aria-current', String(scene.path === view.path)); button.append(element('strong', scene.name));
    if (scene.relativePath !== scene.name) button.append(element('span', scene.relativePath));
    button.onclick = () => selectScene(scene.path); button.disabled = view.committing;
    buttons.push(button); const li = element('li'); li.append(button); byId('scene-list').append(li);
  }
  const selected = Math.max(0, visible.findIndex(scene => scene.path === view.path));
  buttons.forEach((button, index) => { button.tabIndex = index === selected ? 0 : -1; button.onkeydown = event => {
    let next = index; if (event.key === 'ArrowDown') next = Math.min(index + 1, buttons.length - 1); else if (event.key === 'ArrowUp') next = Math.max(0, index - 1); else return;
    event.preventDefault(); buttons.forEach((item, itemIndex) => { item.tabIndex = itemIndex === next ? 0 : -1; }); buttons[next].focus();
  }; });
  byId('scene-empty').hidden = visible.length > 0;
  byId('scene-empty').textContent = view.catalogLoading ? '正在读取场景目录…' : view.catalogError ? '场景目录读取失败，请点击上方“刷新”重试。' : search && view.scenes.length ? '没有匹配的场景，试试其他名称。' : view.gameName ? '这个作品暂时没有可读取的场景。' : '请先在编辑器中新建或导入作品。';
}
function renderReport() {
  const report = view.report; const summary = report?.summary;
  routeMap.render(report);
  for (const [id, key] of [['metric-scenes', 'sceneCount'], ['metric-dialogues', 'dialogueCount'], ['metric-errors', 'errorCount'], ['metric-warnings', 'warningCount']]) {
    const number = byId(id);
    number.textContent = summary ? String(summary[key]) : id === 'metric-scenes' && view.scenes.length ? String(view.scenes.length) : '—';
    number.dataset.active = String(summary?.[key] > 0);
  }
  byId('check-state').textContent = report ? `已检查 ${summary.sceneCount} 个场景、${summary.routeCount} 处引用。静态检查不运行剧情。` : '尚未检查。仅读取已保存的剧本。';
  byId('inspection-issues').hidden = !report?.diagnostics.length;
  byId('check-state').className = 'hint check-note'; byId('inspection-detail').hidden = !report;
  byId('inspection-json').textContent = report ? JSON.stringify(report, null, 2) : '';
  const filter = byId('issue-filter').value || 'all';
  const grouped = new Map();
  for (const issue of report?.diagnostics || []) {
    const key = JSON.stringify([issue.severity, issue.code, issue.path, issue.line, issue.message]);
    if (grouped.has(key)) grouped.get(key).count++;
    else grouped.set(key, { ...issue, count: 1 });
  }
  const issues = [...grouped.values()].filter(issue => filter === 'all' || issue.severity === filter);
  byId('issues').replaceChildren();
  for (const issue of issues) {
    const button = element('button', undefined, 'issue-button'); button.type = 'button'; button.dataset.scenePath = issue.path;
    const label = element('span', issue.severity === 'error' ? '修复' : '留意', 'severity' + (issue.severity === 'warning' ? ' warning' : ''));
    const copy = element('span', undefined, 'issue-copy'); copy.append(element('strong', issue.message), element('small', `${relative(issue.path)}${issue.line ? ' · 第 ' + issue.line + ' 行' : ''}`));
    const options = (report?.routes || []).filter(route => route.sourcePath === issue.path && route.line === issue.line && route.condition && route.label);
    if (options.length && /CONDITION|条件/i.test(String(issue.code) + issue.message)) copy.append(element('small', '涉及选项：' + options.map(route => `${route.label}（${route.condition}）`).join('；')));
    if (issue.count > 1) copy.append(element('small', `${issue.count} 条相同位置的提醒合并显示；上方计数保留原始数量。`));
    button.append(label, copy, element('span', '›', 'issue-arrow')); button.onclick = () => selectScene(issue.path, issue.line); button.disabled = view.committing;
    const li = element('li'); li.append(button); byId('issues').append(li);
  }
  byId('issues-empty').hidden = issues.length > 0;
  byId('issues-empty').textContent = !report ? '检查后显示结果。' : (report.diagnostics.length ? '当前筛选下没有问题。' : '未发现静态问题。按 F6 试玩。');
  byId('scene-cards').replaceChildren();
  for (const scene of report?.scenes || view.scenes) {
    const button = element('button', undefined, 'scene-card'); button.type = 'button'; button.dataset.scenePath = scene.path;
    button.append(element('strong', scene.name));
    if (scene.relativePath !== scene.name) button.append(element('small', scene.relativePath));
    button.append(element('small', report ? `${scene.dialogueCount} 句对白 · ${scene.choiceCount} 处选择 · ${scene.lineCount} 行` : '查看场景', 'scene-numbers'));
    button.onclick = () => selectScene(scene.path); button.disabled = view.committing; byId('scene-cards').append(button);
  }
}
function clearReferences(message = '尚未检查。') {
  byId('reference-search').value = '';
  byId('reference-filter').value = 'all';
  referenceView.report = null;
  referenceView.page = 0;
  byId('reference-summary').textContent = message;
  renderReferenceList();
}
function renderReferenceList() {
  const report = referenceView.report;
  const list = byId('reference-list');
  list.replaceChildren();
  referenceView.expanded = null;
  byId('reference-results').hidden = !report;
  const filter = byId('reference-filter').value || 'all';
  const search = byId('reference-search').value.trim().toLocaleLowerCase();
  const matches = (report?.references || []).filter(ref =>
    (filter === 'all' || filter === ref.status) &&
    [ref.path, ref.expression, ref.scenePath].some(text => text?.toLocaleLowerCase().includes(search)));
  referenceView.pages = Math.ceil(matches.length / referencePageSize);
  const start = referenceView.page * referencePageSize;
  const end = Math.min(start + referencePageSize, matches.length);
  byId('reference-count').textContent = !matches.length
    ? (report?.references.length ? '没有符合筛选条件的引用。' : '未找到可识别的场景素材引用。')
    : `显示第 ${start + 1}–${end} 处，共 ${matches.length} 处。`;
  byId('reference-paging').hidden = referenceView.pages < 2;
  for (const ref of matches.slice(start, end)) {
    const item = element('li', undefined, 'reference-item');
    const button = element('button', undefined, 'issue-button');
    button.type = 'button';
    button.setAttribute('aria-expanded', 'false');
    const tone = { present: 'good', missing: 'error', dynamic: 'warning', unresolved: 'warning' }[ref.status] || '';
    const copy = element('span', undefined, 'issue-copy');
    copy.append(element('strong', ref.path || ref.expression), element('small', `${relative(ref.scenePath)} · 第 ${ref.line} 行 · ${ref.command}`));
    button.append(element('span', referenceStatuses[ref.status], 'pill ' + tone), copy, element('span', '查看原句', 'hint'));
    button.onclick = () => locateReference(ref, item, button);
    item.append(button); list.append(item);
  }
  controls();
}
async function locateReference(ref, item, button) {
  if (view.busy || view.discarding) return;
  const previous = referenceView.expanded;
  if (previous) {
    previous.button.setAttribute('aria-expanded', 'false');
    previous.item.replaceChildren(previous.button);
    referenceView.expanded = null;
    if (previous.item === item) return;
  }
  const report = referenceView.report;
  return perform('正在核对引用位置…', async epoch => {
    const source = await request('source', { gameName: report.gameName, path: ref.scenePath }, epoch);
    if (source.workspaceId !== report.workspaceId || source.revision !== ref.sceneRevision) {
      const message = '资料库或场景已变化，请重新检查素材引用后定位。';
      clearReferences(message); status(message, 'error'); return;
    }
    const lines = source.text.split(/\r\n|\n|\r/);
    const excerpt = element('pre', undefined, 'source-code');
    const endLine = ref.endLine ?? ref.line;
    for (let n = Math.max(1, ref.line - 2); n <= Math.min(lines.length, endLine + 2); n++) {
      excerpt.append(sourceLine(lines[n - 1], n, n >= ref.line && n <= endLine));
    }
    button.setAttribute('aria-expanded', 'true');
    item.append(excerpt);
    referenceView.expanded = { item, button };
    if (view.tab === 'references') excerpt.scrollIntoView({ block: 'nearest' });
    status(`已定位 ${relative(ref.scenePath)} 第 ${ref.line} 行。`);
  }, { preserveReview: true });
}
function renderDiagnostics(id, diagnostics) {
  byId(id).replaceChildren();
  for (const item of diagnostics || []) {
    const line = item.line || item.range?.start?.line;
    byId(id).append(element('div', (line ? `第 ${line} 行 · ` : '') + item.message, 'diagnostic ' + (item.severity || 'warning')));
  }
}
function sourceLine(text, number, selected) {
  const row = element('span', undefined, 'source-line' + (selected ? ' selected' : ''));
  row.dataset.line = String(number);
  row.append(element('span', String(number), 'line-number'), document.createTextNode(text || ' '));
  return row;
}
function showSource(source, line, selectLocatedNode = false) {
  if (view.source && view.source.path === source.path && view.source.revision !== source.revision) dialogueReplace.refresh();
  storySearch.observeSource(source);
  if (view.report && view.report.scenes.find(scene => scene.path === view.path)?.revision !== source.revision) {
    view.report = null; renderReport(); byId('check-state').textContent = '场景保存版本已变化，旧检查结果已失效。请重新检查作品。'; byId('check-state').className = 'hint check-note stale';
  }
  view.source = source; byId('edit-empty').hidden = true; byId('edit-content').hidden = false;
  caseLibrary.refresh();
  const lines = source.text.split(/\r\n|\n|\r/); byId('source-summary').textContent = `${lines.length} 行源码 · ${source.nodes.length} 个节点 · ${source.analysis.valid ? '语法检查通过' : '有问题需要修复'}。这里只展示已保存版本。`;
  renderDiagnostics('diagnostics', source.analysis.diagnostics); byId('nodes').textContent = JSON.stringify(source.nodes, null, 2); byId('node').replaceChildren();
  const names = { say: '对白', return: '场景返回', end: '结束游戏', label: '标签', choose: '选择', callScene: '调用场景', changeScene: '切换场景', jumpLabel: '跳转', changeBg: '背景', changeFigure: '立绘', bgm: '音乐' };
  for (const node of source.nodes) {
    if (!node.nodeId) continue;
    const block = source.analysis.blocks.find(item => item.startLine === node.startLine + 1);
    const raw = (block?.raw || lines[node.startLine] || '').replace(/;.*$/s, '').replace(/^say:/, '').replace(/\s+-[A-Za-z].*$/s, '').trim();
    const option = element('option', `第 ${node.startLine + 1} 行 · ${names[node.commandRaw] || node.commandRaw || '语句'} · ${raw.slice(0, 65)}`);
    option.value = node.nodeId; byId('node').append(option);
  }
  const end = element('option', '场景末尾（仅用于插入）'); end.value = ''; byId('node').append(end);
  const first = source.nodes.find(node => node.nodeId), previousNode = selectedNodes.get(sceneScope(source));
  const locatedNode = selectLocatedNode && source.nodes.find(node => node.markerLine === line - 1 ||
    (node.startLine <= line - 1 && line - 1 <= (node.endLine ?? node.startLine)));
  if (selectLocatedNode) byId('node').value = locatedNode?.nodeId || '';
  else byId('node').value = previousNode !== undefined && (previousNode === '' || source.nodes.some(node => node.nodeId === previousNode)) ? previousNode : first?.nodeId || '';
  restoreInputs();
  byId('source').replaceChildren(); let marked;
  lines.forEach((text, index) => { const row = sourceLine(text, index + 1, index + 1 === line); byId('source').append(row); if (index + 1 === line) marked = row; });
  if (line) {
    byId('source-details').open = true;
    if (selectLocatedNode && marked) { marked.tabIndex = -1; marked.focus({ preventScroll: true }); }
    marked?.scrollIntoView({ block: 'center' });
  }
  controls();
}
async function readSource(epoch, line) {
  const source = await request('source', target(), epoch); current(epoch);
  showSource(source, line);
}
async function afterSavedEdits(epoch, reason) {
  current(epoch);
  saveInputs();
  if (view.review) {
    view.validated = false;
    byId('review-state').textContent = reason === 'asset' ? '素材已更改，请重新校验提案' : '剧本已批改，请重新校验提案';
    byId('review-state').className = 'pill warning';
    byId('validation-results').replaceChildren();
  }
  storySearch.clear('剧本已更新，可重新查找。');
  clearReferences('剧本已更新，可重新检查素材引用。');
  assetManager.reset(false);
  caseLibrary.expire();
  view.report = null; renderReport();
  view.routeReport = null; renderRoute();
  if (view.path) {
    try { await readSource(epoch); }
    catch (error) {
      current(epoch);
      clearSource('读取保存版本失败，请重新读取场景。');
      status(error.message, 'error');
    }
  }
}

function openLocatedSource(source, line) {
  saveInputs();
  view.path = source.path;
  renderScenes();
  selectTab('edit');
  showSource(source, line, true);
}

function locateMapLine(report, path, line, sourcePath = path) {
  if (report !== view.report || view.busy || view.discarding || view.gameName !== report.gameName) return;
  return perform('正在核对分支位置…', async epoch => {
    for (const scenePath of new Set([sourcePath, path])) {
      const expected = report.scenes.find(scene => scene.path === scenePath);
      let source;
      try {
        source = await request('source', { gameName: report.gameName, path: scenePath }, epoch);
      } catch (error) {
        if (view.report === report) {
          view.report = null; renderReport();
          byId('check-state').textContent = '场景读取失败，请重新检查整个作品后定位。';
        }
        throw error;
      }
      if (report !== view.report) return;
      if (!expected || source.workspaceId !== report.workspaceId || source.revision !== expected.revision ||
          source.path !== scenePath || source.gameName !== report.gameName) {
        view.report = null;
        renderReport();
        const message = '分支来源或目标已变化，请重新检查整个作品后定位。';
        byId('check-state').textContent = message;
        throw new Error(message);
      }
      if (scenePath === path) {
        byId('back-to-search').hidden = true;
        openLocatedSource(source, line);
        status(`已定位 ${relative(path)} 第 ${line} 行。可用「返回作品检查」继续查看分支。`);
      }
    }
  }, { preserveReview: true });
}
function selectScene(path, line, keepTab = false) {
  if (view.committing) return;
  if (!view.scenes.some(scene => scene.path === path)) { status('这个场景不在当前目录中，请刷新作品目录后再查看。', 'error'); return; }
  view.path = path; const epoch = resetContext({ keepReport: true }); renderScenes(); if (!keepTab) selectTab('edit');
  return perform('正在读取场景的保存版本…', async () => { await readSource(epoch, line); status(line ? `已定位 ${relative(path)} 第 ${line} 行。` : '已读取保存版本。准备提案不会直接修改作品。'); }, { epoch, replace: true });
}
async function readCatalog(epoch, preferredPath = '') {
  view.catalogLoading = true; view.catalogError = false; renderScenes();
  try { const catalog = await request('scenes', { gameName: view.gameName }, epoch); current(epoch); view.scenes = catalog.scenes;
    view.path = view.scenes.some(scene => scene.path === preferredPath) ? preferredPath : (view.scenes.find(scene => scene.relativePath === 'start.txt') || view.scenes[0])?.path || '';
  } catch (error) { if (epoch === view.epoch) view.catalogError = true; throw error; }
  finally { if (epoch === view.epoch) { view.catalogLoading = false; renderScenes(); renderReport(); renderRouteEntries(); controls(); } }
}
function changeGame(gameName) {
  if (view.pinnedGame && gameName !== view.pinnedGame) { byId('game').value = view.gameName; status('此工作台属于当前作品。请从另一个作品窗口打开它的工作台。', 'error'); return; }
  if (view.committing) { byId('game').value = view.gameName; return; }
  storySearch.clear('', true);
  view.gameName = gameName; view.path = ''; view.scenes = []; resetRouteInputs(); byId('scene-search').value = ''; const epoch = resetContext(); renderScenes(); selectTab('check');
  tabScroll.clear();
  if (document.scrollingElement) document.scrollingElement.scrollTop = 0;
  return perform('正在读取作品场景…', async () => { await readCatalog(epoch); if (view.path) await readSource(epoch); else clearSource('作品中还没有场景。请先在编辑器新建场景。'); status(view.path ? '' : '作品中还没有场景，请先在编辑器创建。'); }, { epoch, replace: true });
}
async function refreshProjects() {
  if (view.committing) return;
  const previousGame = view.gameName, previousPath = view.path; view.scenes = []; view.path = ''; resetRouteInputs(); const epoch = resetContext(); renderScenes();
  return perform('正在刷新作品与场景目录…', async () => {
    const init = await request('init', undefined, epoch); const allProjects = await request('projects', undefined, epoch); current(epoch);
    if (init.openSearch) storySearch.open();
    if (init.assetTarget) assetManager.queue(init.assetTarget);
    if (init.sourceTarget) pendingReleaseLine = init.sourceTarget;
    view.pinnedGame = typeof init.pinnedGame === 'string' ? init.pinnedGame : '';
    const projects = view.pinnedGame ? allProjects.filter(project => project.gameName === view.pinnedGame) : allProjects;
    view.projects = projects; byId('game').replaceChildren();
    byId('project-note').textContent = view.pinnedGame ? '与所属作品窗口绑定。' : '切换作品前请先保存。';
    for (const project of projects) { const option = element('option', project.name && project.name !== project.gameName ? `${project.name} · ${project.gameName}` : project.gameName); option.value = project.gameName; byId('game').append(option); }
    view.gameName = projects.some(project => project.gameName === previousGame) ? previousGame : projects.some(project => project.gameName === init.currentGame) ? init.currentGame : projects[0]?.gameName || '';
    if (previousGame && previousGame !== view.gameName) storySearch.clear('', true);
    byId('game').value = view.gameName;
    if (!view.gameName) { const message = view.pinnedGame ? '所属作品已不在当前目录中。请返回编辑器核对作品，再刷新工作台。' : '尚无作品，请先在编辑器中新建或导入。'; clearSource(message); renderScenes(); status(message, view.pinnedGame ? 'error' : ''); return; }
    await readCatalog(epoch, previousGame === view.gameName ? previousPath : ''); if (view.path) await readSource(epoch);
    else clearSource('作品中还没有场景。请先在编辑器新建场景。'); status(previousGame ? '已刷新，旧提案已清除。' : '');
  }, { epoch, replace: true });
}
function reviewSummary(review, intent = []) {
  const container = byId('review-summary'); container.replaceChildren(element('h3', '这次会改什么'));
  const list = element('ul');
  if (intent.length) for (const item of intent) {
    const li = element('li', item.title);
    if (item.text !== undefined) li.append(element('div', `对白：${item.text}`));
    if (item.speaker) li.append(element('small', item.speaker));
    if (item.statement) li.append(element('div', `语句：${item.statement}`));
    list.append(li);
  } else {
    const labels = { registerIds: '登记节点身份', patchDialogue: '修改对白文字', insertBefore: '插入原生语句' };
    const kinds = [...new Set((review.changes || []).map(item => labels[item.type] || '修改场景'))];
    list.append(element('li', `${kinds.join('、') || '修改场景内容'}；差异从第 ${review.diff.firstLine} 行开始。`));
    // Imported proposals expose a verified diff, not the original edit form. Do not guess execution-time speakers.
    const dialogueLines = review.diff.added.filter(line => /^say:/.test(line.trim())).slice(0, 5);
    for (const line of dialogueLines) list.append(element('li', '新增或修改的对白语句：' + line.trim()));
    if (dialogueLines.length) list.append(element('li', '说话人以语句参数与前文状态为准，请核对下方原始差异。'));
  }
  container.append(list, element('small', '摘要便于阅读；完整原始差异仍保留在下方。提交前请核对并校验。'));
}
function proposalIntent(operations) {
  return operations.map(operation => {
    const node = view.source.nodes.find(item => item.nodeId === (operation.nodeId || operation.beforeNodeId));
    const place = node ? `第 ${node.startLine + 1} 行` : '场景末尾';
    if (operation.type === 'patchDialogue') {
      const raw = view.source.analysis.blocks.find(block => block.startLine === (node?.startLine ?? -1) + 1)?.raw || '';
      const speaker = raw.match(/\s-speaker=([^\s;]+)/)?.[1];
      return { title: `修改 ${relative(view.path)} ${place} 的对白文字`, text: operation.text, speaker: speaker ? `说话人参数：${speaker}（保留原参数）` : '说话人：保留原语句参数；实际显示还取决于前文。' };
    }
    if (operation.type === 'insertBefore') {
      const title = `在 ${relative(view.path)} ${place}${node ? '之前' : ''}插入语句`;
      const say = operation.statement.trim().match(/^say:([^\r\n;]*?)(?:\s+-speaker=([^\s;]+))?;$/);
      if (say && !/\s-[A-Za-z]/.test(say[1])) return { title, text: say[1], speaker: say[2] ? `说话人参数：${say[2]}` : '未指定说话人参数；实际显示取决于前文。' };
      return { title, statement: operation.statement };
    }
    return { title: '登记场景中缺失的节点身份，便于后续精确修改；请核对对白原文未变。' };
  });
}
function showReview(review, draftRefs = [], intent = []) {
  view.review = review; view.reviewDraftRefs = draftRefs; view.validated = false; byId('review-empty').hidden = true; byId('review-content').hidden = false; byId('tab-review-count').hidden = false;
  byId('review-target').textContent = `${view.projects.find(project => project.gameName === review.gameName)?.name || review.gameName} / ${relative(review.path)} · 从第 ${review.diff.firstLine} 行开始`;
  byId('removed').textContent = review.diff.removed.map(line => '− ' + line).join('\n') || '（没有删除的行）';
  byId('added').textContent = review.diff.added.map(line => '+ ' + line).join('\n') || '（没有新增的行）';
  reviewSummary(review, intent);
  byId('review').textContent = JSON.stringify(review, null, 2); byId('review-state').textContent = '待审阅 · 尚未写入'; byId('review-state').className = 'pill warning';
  byId('validation-results').replaceChildren(); selectTab('review'); controls();
  status('提案已准备好，作品尚未修改。请审阅差异，再校验版本与素材。');
}
function propose(operations) {
  if (!view.source || view.busy || view.discarding) return;
  saveInputs();
  const draftRefs = operations.flatMap(operation => operation.type === 'patchDialogue' && view.input?.refs.text ? [view.input.refs.text] : operation.type === 'insertBefore' && view.input?.refs.statement ? [view.input.refs.statement] : []);
  const selected = target(), intent = proposalIntent(operations); clearReview();
  return perform('正在准备修改提案…', async epoch => { const review = await request('propose', { ...selected, operations }, epoch); showReview(review, draftRefs, intent); });
}
function resetRouteInputs() {
  byId('route-entry').value = ''; byId('route-sequence').value = ''; byId('route-skip').checked = false;
  byId('route-variables').value = '{}'; byId('route-globals').value = '{}'; byId('route-limit').value = '256'; byId('route-seed').value = '0';
}
function renderRouteEntries() {
  const previous = byId('route-entry').value; byId('route-entry').replaceChildren();
  for (const scene of view.scenes) { const option = element('option', scene.relativePath); option.value = scene.path; byId('route-entry').append(option); }
  byId('route-entry').value = view.scenes.some(scene => scene.path === previous) ? previous : (view.scenes.find(scene => scene.relativePath === 'start.txt') || view.scenes[0])?.path || '';
}
function readRouteInput() {
  const variables = (id, label) => {
    let value; try { value = JSON.parse(byId(id).value || '{}'); } catch { throw new Error(`${label}不是有效 JSON，请填写对象，例如 {"count":5}。`); }
    if (!value || typeof value !== 'object' || Array.isArray(value) || Object.values(value).some(item => !['string', 'number', 'boolean'].includes(typeof item) || (typeof item === 'number' && !Number.isFinite(item)))) throw new Error(`${label}必须是仅含字符串、有限数字或布尔值的对象。`);
    return value;
  };
  const sequence = byId('route-sequence').value.trim();
  const parts = sequence ? sequence.split(/[\s,，]+/) : [];
  if (parts.some(item => !/^[1-9]\d*$/.test(item) || !Number.isSafeInteger(Number(item)))) throw new Error('选择序列请填写从 1 开始的整数，用逗号或空格分隔。');
  const maxSteps = Number(byId('route-limit').value), seed = Number(byId('route-seed').value);
  if (!Number.isInteger(maxSteps) || maxSteps < 1 || maxSteps > 1000) throw new Error('执行上限必须是 1–1000 的整数。');
  if (!Number.isInteger(seed) || seed < 0 || seed > 4294967295) throw new Error('随机种子必须是 0–4294967295 的整数。');
  return { gameName: view.gameName, entryPath: byId('route-entry').value, initialVariables: variables('route-variables', '初始变量'), initialGlobals: variables('route-globals', '初始全局变量'), choices: parts.map(Number), maxSteps, seed, presentation: byId('route-skip').checked ? 'record-and-skip' : 'stop' };
}
function renderRoute() {
  caseLibrary.refresh();
  const result = view.routeReport; routeChoiceButtons = []; byId('route-choices').replaceChildren(); byId('route-dialogues').replaceChildren(); byId('route-dialogue-scroll').scrollTop = 0;
  byId('route-result').hidden = !result; byId('route-pending').hidden = !result?.pendingChoice;
  byId('route-state').className = 'route-state';
  if (!result) { byId('route-state').textContent = ''; byId('route-context').textContent = ''; byId('route-summary').textContent = ''; byId('route-json').textContent = ''; return; }
  const labels = { completed: '本次剧情控制流已走到结束', 'completed-with-omissions': '本次剧情控制流已走到结束（省略了演出）', 'choice-required': '等待选择下一条路线', blocked: '本次路线在此停下', 'limit-reached': '已达到本次执行步数上限' };
  const reasons = { end: '到达结束指令', 'scene-exhausted': '当前场景已读完', 'choice-required': '还没有提供下一次选择', 'unsupported-command': '遇到尚不支持的指令', 'unsupported-presentation': '遇到画面或音频演出指令', 'unknown-statement': '遇到无法识别的语句', 'missing-scene': '目标场景缺失', 'missing-label': '目标标签缺失', 'invalid-source': '场景源码无法安全运行', 'unsupported-state-access': '读取了本次运行不支持的玩家或舞台状态', 'runtime-stalled': '剧情没有继续推进', 'invalid-choice': '提供的选择不存在或不可选', 'no-visible-choice': '当前条件下没有可见选项', 'all-choices-disabled': '当前可见选项全部被禁用', 'runtime-error': '剧情运行发生错误', 'step-limit': '可以检查循环或调整执行上限' };
  byId('route-state').textContent = `${labels[result.status] || result.status}：${reasons[result.reason] || result.reason}。`;
  byId('route-state').className = 'route-state' + (result.status === 'completed' ? '' : ' warning');
  byId('route-context').textContent = `本次入口：${relative(result.input.entryPath)} · 选择序列：${result.input.choices.length ? result.input.choices.join(', ') : '尚未选择'}。`;
  byId('route-summary').textContent = `仅核对剧情路径 · ${result.summary.steps} 步 · ${result.summary.dialogues} 句对白 · ${result.summary.choicesUsed} 次选择 · 省略 ${result.summary.omissions} 项演出`;
  for (const dialogue of result.dialogues) {
    const li = element('li'); li.append(element('strong', dialogue.speaker ? `${dialogue.speaker}：` : ''), element('span', dialogue.text), element('small', `${relative(dialogue.path)} · 第 ${dialogue.line} 行`));
    if (result.previewKey) {
      const preview = element('button', '带前文预览', 'route-preview');
      const choices = result.choices.filter(item => item.step < dialogue.step && item.selectedIndex);
      const visit = result.checkpointTrace?.events.find(e => e.kind === 'dialogue' && e.step === dialogue.step)?.visit;
      if (visit > 1) li.append(element('small', `第 ${visit} 次到达`));
      preview.title = choices.length ? choices.map(item => {
        const picked = item.options[item.selectedIndex - 1];
        return `${relative(item.path)} 第 ${item.line} 行 · ${item.selectedIndex}. ${picked.text}`;
      }).join('\n') : '从起始场景还原到这句对白';
      preview.onclick = () => {
        if (view.busy || view.discarding || result !== view.routeReport) return;
        return perform('正在核对已保存的剧本…', async epoch => {
          await request('preview-route', { gameName: view.gameName, input: result.input, previewKey: result.previewKey, step: dialogue.step }, epoch);
          status('');
        }, { preserveReview: true });
      };
      routeChoiceButtons.push({ button: preview, enabled: true });
      li.append(preview);
    }
    const mark = caseLibrary.buttonFor(dialogue.step);
    if (mark) li.append(mark);
    byId('route-dialogues').append(li);
  }
  if (!result.dialogues.length) byId('route-dialogues').append(element('li', '本次尚未经过对白。'));
  for (const option of result.pendingChoice?.options || []) {
    const button = element('button', `${option.index}. ${option.text}${option.enabled ? '' : '（不可选）'}`); button.disabled = !option.enabled;
    button.onclick = () => { if (!option.enabled || view.busy || view.discarding || view.routeReport !== result) return; const input = { ...result.input, gameName: view.gameName, choices: [...result.input.choices, option.index] }; applyRouteInput(input); return runRoute(input); };
    routeChoiceButtons.push({ button, enabled: option.enabled }); byId('route-choices').append(button);
  }
  byId('route-omissions').hidden = !result.omissions.length; byId('route-omission-label').textContent = `本次省略的演出（${result.omissions.length} 项）`;
  byId('route-omission-list').textContent = result.omissions.map(item => `${relative(item.path)} · 第 ${item.line} 行 · ${item.command}：${item.reason}`).join('\n');
  byId('route-json').textContent = JSON.stringify(result, null, 2);
}
function applyRouteInput(input) {
  byId('route-entry').value = input.entryPath; byId('route-sequence').value = input.choices.join(','); byId('route-variables').value = JSON.stringify(input.initialVariables); byId('route-globals').value = JSON.stringify(input.initialGlobals);
  byId('route-limit').value = String(input.maxSteps); byId('route-seed').value = String(input.seed); byId('route-skip').checked = input.presentation === 'record-and-skip';
}
function routeCaseContext() {
  const source = view.source;
  return source?.workspaceId && source.gameName === view.gameName
    ? { workspaceId: source.workspaceId, gameName: source.gameName } : null;
}
function verifyCaseVersion(report, done) {
  return perform('正在核对本次路线的保存版本…', async epoch => {
    try {
      const latest = await request('inspect', { gameName: report.gameName }, epoch);
      if (window.RouteCases.sourceKey(report) !== window.RouteCases.sourceKey(latest)) {
        throw new Error('资料库、作品或源码版本已变化。');
      }
    } catch (error) {
      current(epoch);
      const expired = Object.assign(new Error('无法确认当前路线版本，请重新试走或重跑。' + error.message), { code: 'CASE_STALE' });
      done(expired);
      throw expired;
    }
    done();
    status('已核对路线版本。请在路线用例库查看保存结果。');
  }, { preserveReview: true });
}
function locateCaseDifference(reference, { path, line }) {
  return perform('正在核对检查点位置…', async epoch => {
    const expected = reference.sources.find(file => file.path === path);
    const latest = await request('inspect', { gameName: reference.gameName }, epoch);
    if (window.RouteCases.sourceKey(reference) !== window.RouteCases.sourceKey(latest)) {
      caseLibrary.expire();
      throw new Error('本批次源码版本已过期，请重新运行后定位。');
    }
    const source = await request('source', { gameName: reference.gameName, path }, epoch);
    if (!expected || source.workspaceId !== reference.workspaceId || source.gameName !== reference.gameName ||
        source.path !== path || source.revision !== expected.revision || !Number.isInteger(line) ||
        line < 1 || line > source.text.split(/\r\n|\n|\r/).length) {
      caseLibrary.expire();
      throw new Error('检查点场景或行号已变化，请重新运行后定位。');
    }
    byId('back-to-search').hidden = true;
    openLocatedSource(source, line);
    status(`已定位 ${relative(path)} 第 ${line} 行。`);
  }, { preserveReview: true });
}
function replayCases(task) {
  const context = routeCaseContext();
  if (!context || view.busy || view.discarding) return;
  return perform('正在复跑保存的路线用例…', async epoch => {
    await task(input => request('run-story', { ...input, gameName: context.gameName }, epoch),
      () => request('inspect', { gameName: context.gameName }, epoch));
    current(epoch);
    status('本次复跑已结束，可在路线用例库查看每条路线的结果。');
  }, { preserveReview: true });
}
function runRoute(replayInput, afterRun) {
  if (!view.gameName || view.busy || view.discarding) return;
  return perform('正在从初态试走剧情路线…', async epoch => {
    view.routeReport = null; renderRoute();
    try {
      const input = replayInput || readRouteInput(); byId('route-state').textContent = '正在试走…';
      const result = await request('run-story', input, epoch); view.routeReport = result; renderRoute(); status('');
      afterRun?.();
    } catch (error) { if (epoch === view.epoch) { byId('route-state').textContent = '试走未完成，请处理错误后重试。'; byId('route-state').className = 'route-state warning'; } throw error; }
  });
}
byId('run-story').onclick = () => runRoute();
byId('game').onchange = () => changeGame(byId('game').value);
byId('refresh').onclick = refreshProjects;
byId('read').onclick = () => { if (view.path) return selectScene(view.path, undefined, true); };
byId('scene-search').oninput = renderScenes;
byId('issue-filter').onchange = renderReport;
async function readReferenceReport(epoch) {
  referenceView.report = null; referenceView.page = 0; renderReferenceList();
  byId('reference-summary').textContent = '正在检查已保存的场景…';
  try {
    const report = await request('asset-references', { gameName: view.gameName }, epoch);
    referenceView.report = report;
    const missing = report.references.filter(ref => ref.status === 'missing').length;
    const uncertain = report.references.filter(ref => ref.status === 'dynamic' || ref.status === 'unresolved').length;
    byId('reference-summary').textContent = `共检查 ${report.scenesScanned} 个场景，发现 ${report.references.length} 处引用。其中 ${missing} 处缺失文件，${uncertain} 处需人工判断。`;
    renderReferenceList();
  } catch (error) {
    if (epoch === view.epoch) byId('reference-summary').textContent = '本次检查未完成，可重新检查。';
    throw error;
  }
}
byId('scan-references').onclick = () => {
  if (!view.gameName || view.busy || view.discarding) return;
  return perform('正在检查素材引用…', async epoch => {
    await readReferenceReport(epoch); status('素材引用检查完成。');
  }, { preserveReview: true });
};
byId('reference-search').oninput = byId('reference-filter').onchange = () => { referenceView.page = 0; renderReferenceList(); };
byId('reference-prev').onclick = () => { referenceView.page--; renderReferenceList(); };
byId('reference-next').onclick = () => { referenceView.page++; renderReferenceList(); };
byId('node').onchange = () => { saveInputs(); restoreInputs(); };
byId('text').oninput = () => { saveInput('text', true); controls(); };
byId('statement').oninput = () => { saveInput('statement', true); controls(); };
byId('inspect').onclick = () => {
  if (!view.gameName || view.busy || view.discarding) return;
  const gameName = view.gameName; view.report = null; renderReport(); byId('check-state').textContent = '正在检查已保存的场景与引用，请稍候…';
  return perform('正在检查整个作品…', async epoch => {
    try { const report = await request('inspect', { gameName }, epoch); view.report = report; renderReport(); status(report.diagnostics.length ? '点击问题定位源场景。' : ''); }
    catch (error) { if (epoch === view.epoch) { byId('check-state').textContent = '本次检查未完成。请处理错误后重新检查；未显示部分结果。'; byId('check-state').className = 'hint check-note stale'; } throw error; }
  }, { preserveReview: true });
};
byId('patch').onclick = () => { if (!byId('patch').disabled) return propose([{ type: 'patchDialogue', nodeId: byId('node').value, text: byId('text').value }]); };
byId('register').onclick = () => { if (!byId('register').disabled) return propose([{ type: 'registerIds' }]); };
byId('insert').onclick = () => { if (!byId('insert').disabled) return propose([{ type: 'insertBefore', beforeNodeId: byId('node').value || null, statement: byId('statement').value }]); };
byId('import').onclick = () => perform('正在打开创作提案…', async epoch => {
  clearReview(); assetManager.reset(false); await invoke('discard'); current(epoch);
  const review = await request('import', undefined, epoch);
  if (!review) { status('已取消打开提案。'); return; }
  try {
    if (view.pinnedGame && review.gameName !== view.pinnedGame) throw new Error('这份提案属于另一个作品。请在对应作品窗口的工作台中打开。');
    if (!view.projects.some(project => project.gameName === review.gameName)) throw new Error('提案所属作品不在当前作品目录中，请先导入该作品，再重新打开提案。');
    if (review.gameName !== view.gameName || review.path !== view.path) {
      if (review.gameName !== view.gameName) { clearReferences(); assetManager.reset(); storySearch.clear('', true); }
      view.gameName = review.gameName; view.scenes = []; view.path = ''; view.report = null; view.routeReport = null; resetRouteInputs(); renderRoute(); byId('game').value = view.gameName; byId('scene-search').value = ''; clearSource('正在读取提案所属场景…');
      await readCatalog(epoch, review.path);
      if (view.path !== review.path) throw new Error('提案所属场景不在当前目录中，已停止审阅。请核对提案目标。');
      await readSource(epoch);
    }
    current(epoch); showReview(review);
  } catch (error) { if (epoch === view.epoch) { clearReview('无法读取提案目标，提案已丢弃。请核对目标作品和场景。'); await invoke('discard'); } throw error; }
});
byId('export').onclick = () => { if (!view.review || view.busy || view.discarding) return; return perform('正在另存提案…', async epoch => { const result = await request('export', undefined, epoch); status(result ? '提案已另存，作品文件没有改变。' : '已取消另存。'); }); };
byId('discard').onclick = () => {
  if (!view.review || view.committing) return;
  const epoch = resetContext({ keepSource: true, keepReport: true });
  return perform('正在丢弃当前提案…', async () => { await view.barrier; current(epoch); status('提案已丢弃，作品文件没有改变。'); }, { epoch, replace: true });
};
byId('validate').onclick = () => {
  if (!view.review || view.busy || view.discarding) return;
  view.validated = false; byId('review-state').textContent = '正在校验…';
  return perform('正在校验提案版本与素材…', async epoch => {
    const result = await request('validate', undefined, epoch); view.validated = result.valid === true && result.proposalHash === view.review.proposalHash;
    renderDiagnostics('validation-results', result.diagnostics);
    byId('review-state').textContent = view.validated ? '校验通过 · 等待确认提交' : '校验未通过'; byId('review-state').className = 'pill ' + (view.validated ? 'good' : 'warning');
    status(view.validated ? '当前版本与素材校验通过。确认差异后，可以提交提案。' : '校验未通过。作品没有修改，请查看问题并重新准备提案。', view.validated ? '' : 'error');
  });
};
byId('commit').onclick = () => {
  if (!view.review || !view.validated || view.busy || view.discarding) return;
  view.validated = false;
  return perform('等待确认并提交提案；完成前请勿切换作品…', async epoch => {
    const result = await request('commit', undefined, epoch);
    if (result?.committed) {
      saveInputs(); const consumed = inputDrafts.consume(view.reviewDraftRefs);
      const reviewingCurrentScene = view.review.path === view.path;
      storySearch.clear('提案已写入剧本，请重新查找。');
      clearReferences('场景已保存，可重新检查素材引用。');
      assetManager.reset(false);
      clearReview('提案已提交。可以回到场景编辑重新读取，核对刚保存的内容。');
      if (reviewingCurrentScene) clearSource('提案已写入。点击上方“重新读取场景”核对内容。');
      caseLibrary.expire();
      view.report = null; renderReport(); view.routeReport = null; renderRoute();
      if (!consumed.ok) draftWarning(consumed.error);
      status('提案已提交。请重新读取核对，并在编辑器重新打开该场景；导出前需重新封存作品。');
    } else { byId('review-state').textContent = '提交已取消 · 请重新校验'; byId('review-state').className = 'pill warning'; status('已取消提交，作品没有改变。'); }
  }, { commit: true });
};
let pendingReleaseLine;
function openReleaseLine() {
  if (!pendingReleaseLine || view.busy || view.discarding || !view.gameName) return false;
  const { path, line, revision, workspaceId, gameName } = pendingReleaseLine;
  pendingReleaseLine = null;
  void perform('正在核对发布检查位置…', async epoch => {
    const source = await request('source', { gameName: view.gameName, path }, epoch);
    if (gameName !== view.gameName || source.gameName !== gameName || !workspaceId || source.workspaceId !== workspaceId ||
        source.revision !== revision || source.path !== path || !Number.isSafeInteger(line) || line < 1 ||
        line > source.text.split(/\r\n|\n|\r/).length) {
      throw new Error('作品或剧本已变化，请回到发布页重新检查。');
    }
    byId('back-to-search').hidden = true;
    openLocatedSource(source, line);
    status('已定位 ' + relative(path) + ' 第 ' + line + ' 行。');
  }, { preserveReview: true });
  return true;
}
window.authorWorkbench.onSourceTarget?.(target => { pendingReleaseLine = target; openReleaseLine(); });
window.authorWorkbench.onAssetTarget?.(path => { assetManager.queue(path); void assetManager.openPending(); });
window.authorWorkbench.onOpenSearch?.(storySearch.open);
controls(); void refreshProjects();

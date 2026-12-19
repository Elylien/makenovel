'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// Execute the shipped renderer unchanged. DOM layout/native dialogs and IPC are
// host boundaries here; the main-process session and sender checks have their own tests.
const html = fs.readFileSync(path.join(__dirname, 'workbench.html'), 'utf8');
const script = fs.readFileSync(path.join(__dirname, 'workbench-ui.js'), 'utf8');
const draftsScript = fs.readFileSync(path.join(__dirname, 'workbench-drafts.js'), 'utf8');
const assetsScript = fs.readFileSync(path.join(__dirname, 'workbench-assets.js'), 'utf8');
const searchScript = fs.readFileSync(path.join(__dirname, 'workbench-search.js'), 'utf8');
const draftKey = require('./workbench-drafts.js').key;
function storageFixture() { const data = new Map(); return { get length() { return data.size; }, key: index => [...data.keys()][index] ?? null, getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value), removeItem: key => data.delete(key), data }; }
const persistedDrafts = storage => [...storage.data].filter(([name]) => name.startsWith(require('./workbench-drafts.js').prefix)).flatMap(([, raw]) => JSON.parse(raw).entries);
const clone = value => value === undefined ? undefined : structuredClone(value);
const tick = () => new Promise(resolve => setImmediate(resolve));
async function settle() { await tick(); await tick(); }
function deferred() { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; }

function documentFixture() {
  const nodes = new Map();
  const document = { activeElement: null };
  class Element {
    constructor(tagName = 'div') {
      this.tagName = tagName.toUpperCase(); this.children = []; this.dataset = {}; this.attributes = {};
      this.value = ''; this._text = ''; this.className = ''; this.disabled = false; this.hidden = false; this.open = false;
    }
    set textContent(value) { this._text = String(value); this.children = []; }
    get textContent() { return this._text + this.children.map(child => child.textContent).join(''); }
    append(...items) { this.children.push(...items); }
    replaceChildren(...items) { this._text = ''; this.children = [...items]; }
    setAttribute(name, value) { this.attributes[name] = String(value); }
    getAttribute(name) { return this.attributes[name] ?? null; }
    focus() { document.activeElement = this; }
    scrollIntoView(options) { this.scrollOptions = options; }
    click() { if (!this.disabled) return this.onclick?.({ target: this }); }
  }
  for (const match of html.matchAll(/<([\w-]+)\b([^>]*\bid="([^"]+)"[^>]*)>/g)) {
    assert.ok(!nodes.has(match[3]), 'HTML IDs must be unique');
    const node = new Element(match[1]); node.id = match[3]; node.hidden = /\bhidden\b/.test(match[2]);
    node.disabled = /\bdisabled\b/.test(match[2]); nodes.set(node.id, node);
  }
  const walk = (node, visit) => { visit(node); node.children.forEach(child => walk(child, visit)); };
  document.getElementById = id => { assert.ok(nodes.has(id), `renderer requested missing HTML control ${id}`); return nodes.get(id); };
  document.createElement = tag => new Element(tag);
  document.createTextNode = text => { const node = new Element('#text'); node.textContent = text; return node; };
  document.querySelectorAll = selector => {
    assert.equal(selector, '[data-scene-path]', 'extend the DOM boundary explicitly for a new selector');
    const found = new Set(); for (const node of nodes.values()) walk(node, child => { if (child.dataset.scenePath) found.add(child); });
    return [...found];
  };
  document.getElementById('issue-filter').value = 'all';
  return document;
}

const firstPath = 'game/scene/start.txt';
const nestedPath = 'game/scene/章节/回忆.txt';
const otherPath = 'game/scene/另章/结尾.txt';
const scene = path => ({ path, relativePath: path.replace('game/scene/', ''), name: path.split('/').at(-1) });
const catalogs = { alpha: [scene(firstPath), scene(nestedPath)], beta: [scene(firstPath), scene(otherPath)] };
function source(gameName, path) {
  const text = `say:${gameName} / ${path};\nlabel:done;\nsay:第三行;`;
  const nodes = [{ nodeId: `${gameName}:one`, commandRaw: 'say', startLine: 0 }, { nodeId: `${gameName}:last`, commandRaw: 'say', startLine: 2 }];
  return { gameName, path, text, workspaceId: 'f'.repeat(64), revision: 'a'.repeat(64), nodes,
    analysis: { valid: true, diagnostics: [], blocks: nodes.map(node => ({ startLine: node.startLine + 1, kind: 'dialogue', graphicalEditable: true, raw: text.split('\n')[node.startLine] })) } };
}
function review(gameName = 'alpha', path = firstPath) {
  return { gameName, path, proposalHash: 'b'.repeat(64), baseRevision: 'a'.repeat(64), proposedRevision: 'c'.repeat(64),
    diff: { firstLine: 1, removed: ['say:原文;'], added: ['say:新文;'] }, analysis: { valid: true, diagnostics: [] }, resources: [], changes: [] };
}
function report(gameName = 'alpha') {
  const selected = catalogs[gameName];
  return { gameName, workspaceId: 'f'.repeat(64), executed: false, summary: { sceneCount: selected.length, dialogueCount: 4, routeCount: 2, errorCount: 1, warningCount: 1 },
    scenes: selected.map(item => ({ ...item, revision: 'a'.repeat(64), dialogueCount: 2, choiceCount: 1, lineCount: 3 })),
    diagnostics: [{ path: selected[1].path, line: 3, severity: 'error', message: '找不到标签：下一页。' },
      { path: firstPath, line: 1, severity: 'warning', message: '条件未求值。' }], routes: [] };
}

function referenceReport(gameName) {
  const shared = { scenePath: firstPath, line: 1, sceneRevision: 'a'.repeat(64), command: 'changeBg',
    status: 'present', category: 'background', path: 'game/background/码头.png', expression: '码头.png', raw: 'changeBg:码头.png;' };
  return { gameName, workspaceId: 'f'.repeat(64), scenesScanned: 2, references: [
    shared, { ...shared, scenePath: nestedPath },
    { ...shared, scenePath: nestedPath, line: 3, command: 'say', status: 'missing', category: 'vocal',
      path: 'game/vocal/远行.ogg', expression: '远行.ogg', raw: '林:该走了。 -远行.ogg;' },
    { ...shared, line: 2, path: null, status: 'dynamic', expression: '{weather}.png', raw: 'changeBg:{weather}.png;' },
  ] };
}

function searchReport(input) {
  const excerpt = 'say:回忆与回忆;';
  return { ...input, workspaceId: 'f'.repeat(64), searchRevision: 'd'.repeat(64), scannedScenes: 2, totalLines: 1, totalMatches: 2,
    matches: [{ path: nestedPath, revision: 'a'.repeat(64), line: 3, column: 5, matchCount: 2,
      excerpt, excerptStart: 0, lineLength: excerpt.length, ranges: [{ start: 4, end: 6 }, { start: 7, end: 9 }] }] };
}

function routeResult(input, overrides = {}) {
  return { schemaVersion: 1, status: 'choice-required', reason: 'choice-required', executed: true, coverage: 'headless-native-control-flow', input,
    summary: { steps: 2, dialogues: 1, choicesUsed: input.choices.length, omissions: 0, sourceScenes: 1, maxDepth: 0 },
    dialogues: [{ step: 1, path: input.entryPath, line: 1, nodeId: 'one', text: '你终于来了。', speaker: '林' }],
    pendingChoice: { path: input.entryPath, line: 2, sequenceIndex: input.choices.length + 1, options: [{ index: 1, text: '同行', enabled: true }, { index: 2, text: '回忆', enabled: false }] },
    choices: [], trace: [], omissions: [], finalState: {}, sources: [], workspaceId: 'f'.repeat(64), ...overrides };
}
async function fixture(options = {}) {
  const document = documentFixture(), calls = [], holds = [], imports = [];
  const storage = options.storage || storageFixture();
  let active = 0, maximumActive = 0, busyRejections = 0;
  const normal = (action, value) => {
    if (action === 'discard') return { discarded: true };
    if (action === 'init') return options.init || { currentGame: 'alpha' };
    if (action === 'return-editor') return { focused: true };
    if (action === 'projects') return [{ gameName: 'alpha', name: '甲作品' }, { gameName: 'beta', name: '乙作品' }];
    if (action === 'scenes') return { gameName: value.gameName, scenes: catalogs[value.gameName] || [] };
    if (action === 'source') return (options.source || source)(value.gameName, value.path);
    if (action === 'search-story') return (options.search || searchReport)(value);
    if (action.startsWith('replace-')) return options.replace(action, value);
    if (action === 'inspect') return (options.inspect || report)(value.gameName);
    if (options.asset && action.startsWith('asset-')) return options.asset(action, value);
    if (action === 'asset-references') return referenceReport(value.gameName);
    if (action === 'asset-catalog') return { workspaceId: 'f'.repeat(64), assets: [
      { path: 'game/background/未被引用.png', size: 120, revision: 'c'.repeat(64) }] };
    if (action === 'asset-cancel') return { cancelled: true };
    if (action === 'propose') return review(value.gameName, value.path);
    if (action === 'import') return imports.shift() ?? null;
    if (action === 'validate') return { valid: true, proposalHash: 'b'.repeat(64), diagnostics: [] };
    if (action === 'commit') return { committed: true };
    if (action === 'export') return { saved: true };
    if (action === 'run-story') return (options.runStory || routeResult)(value);
    if (action === 'preview-route') return { opened: true };
    throw new Error(`unexpected IPC action ${action}`);
  };
  const invoke = async (action, value) => {
    calls.push({ action, value: clone(value) });
    const authorOperation = action !== 'discard' && action !== 'return-editor';
    if (authorOperation) {
      if (active) { busyRejections++; return { ok: false, error: { code: 'WORKBENCH_BUSY', message: '宿主正忙。' } }; }
      active++; maximumActive = Math.max(maximumActive, active);
    }
    try {
      const index = holds.findIndex(hold => hold.action === action && hold.matches(value));
      let result;
      if (index >= 0) { const hold = holds.splice(index, 1)[0]; hold.entered.resolve(); result = await hold.result.promise; }
      else result = normal(action, value);
      return { ok: true, result: clone(result) };
    } finally { if (authorOperation) active--; }
  };
  let openSearch, openReleaseLine;
  const context = vm.createContext({ document, window: { authorWorkbench: { invoke, onOpenSearch(callback) { openSearch = callback; }, onSourceTarget(callback) { openReleaseLine = callback; } }, localStorage: storage }, crypto: require('node:crypto').webcrypto, console });
  vm.runInContext(draftsScript, context, { filename: 'desktop/workbench-drafts.js' });
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'workbench-organize.js'), 'utf8'), context, { filename: 'desktop/workbench-organize.js' });
  vm.runInContext(assetsScript, context, { filename: 'desktop/workbench-assets.js' });
  vm.runInContext(searchScript, context, { filename: 'desktop/workbench-search.js' });
  for (const name of ['story-route-map.js', 'workbench-route-map.js', 'route-cases.js', 'workbench-changes.js', 'workbench-cases.js', 'workbench-replace.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, name), 'utf8'), context, { filename: name });
  }
  vm.runInContext(script, context, { filename: 'desktop/workbench-ui.js' });
  await settle();
  const get = id => document.getElementById(id);
  const f = {
    document, calls, imports, get, normal, storage, openSearch, openReleaseLine,
    defer(action, matches = () => true) { const hold = { action, matches, result: deferred(), entered: deferred() }; holds.push(hold); return hold; },
    sceneButtons() { return get('scene-list').children.map(li => li.children[0]); },
    async change(gameName) { get('game').value = gameName; const pending = get('game').onchange(); await settle(); return pending; },
    async propose() { get('text').value = '修改后的对白'; get('text').oninput(); const pending = get('patch').click(); await settle(); return pending; },
    assertSerialized() { assert.equal(maximumActive, 1); assert.equal(busyRejections, 0); },
  };
  if (!options.empty) assert.match(get('source').textContent, /alpha/); f.assertSerialized(); return f;
}

const releaseTarget = { gameName: 'alpha', workspaceId: 'f'.repeat(64), revision: 'a'.repeat(64), path: nestedPath, line: 3 };

test('a new release window locates a line in a nested scene and keeps prior input on subsequent requests', async () => {
  const f = await fixture({ init: { currentGame: 'alpha', pinnedGame: 'alpha', sourceTarget: releaseTarget } });
  assert.equal(f.get('context-path').textContent, '章节/回忆.txt');
  assert.equal(f.document.activeElement.dataset.line, '3');
  assert.equal(f.get('node').value, 'alpha:last');
  await f.propose(); await f.get('validate').click();
  f.get('text').value = '未应用的改动'; f.get('text').oninput();
  f.openReleaseLine({ ...releaseTarget, path: firstPath, line: 1 });
  await settle();
  assert.equal(f.get('context-path').textContent, 'start.txt');
  assert.equal(f.get('node').value, 'alpha:one');
  assert.equal(f.get('commit').disabled, false);
  f.openReleaseLine(releaseTarget);
  await settle();
  assert.equal(f.get('text').value, '未应用的改动');
  assert.equal(f.calls.some(call => call.action === 'commit'), false);
  f.assertSerialized();
});

test('release navigation rechecks workspace, project, saved revision and line without disturbing a proposal', async () => {
  const f = await fixture({ init: { currentGame: 'alpha', pinnedGame: 'alpha' } });
  await f.propose(); await f.get('validate').click();
  for (const changed of [{ workspaceId: 'd'.repeat(64) }, { gameName: 'beta' }, { revision: '0'.repeat(64) },
    { line: 4 }, { line: 0 }, { line: 1.5 }]) {
    f.openReleaseLine({ ...releaseTarget, ...changed });
    await settle();
    assert.match(f.get('status').textContent, /回到发布页重新检查/);
    assert.equal(f.get('context-path').textContent, 'start.txt');
    assert.equal(f.get('commit').disabled, false);
  }
  f.assertSerialized();
});

test('a workbench bound to one editor only lists that project and rejects a forged selection change', async () => {
  const f = await fixture({ init: { currentGame: 'alpha', pinnedGame: 'alpha' } });
  assert.equal(f.get('game').disabled, true);
  assert.deepEqual(f.get('game').children.map(node => node.value), ['alpha']);
  assert.match(f.get('project-note').textContent, /所属作品窗口绑定/);
  const before = f.calls.length;
  await f.change('beta');
  assert.equal(f.calls.length, before);
  assert.equal(f.get('game').value, 'alpha');
  assert.match(f.get('source').textContent, /alpha/);
});

test('a bound workbench refuses an imported proposal for another project without replacing its source', async () => {
  const f = await fixture({ init: { currentGame: 'alpha', pinnedGame: 'alpha' } });
  f.imports.push(review('beta', firstPath));
  await f.get('import').click();
  assert.match(f.get('status').textContent, /属于另一个作品/);
  assert.equal(f.get('review-content').hidden, true);
  assert.match(f.get('source').textContent, /alpha/);
  assert.equal(f.calls.filter(call => call.action === 'source' && call.value.gameName === 'beta').length, 0);
  assert.equal(f.calls.at(-1).action, 'discard');
});

test('a missing pinned project does not silently fall back to another project in the library', async () => {
  const f = await fixture({ init: { currentGame: 'missing', pinnedGame: 'missing' }, empty: true });
  assert.equal(f.get('game').disabled, true);
  assert.equal(f.get('game').children.length, 0);
  assert.match(f.get('status').textContent, /所属作品已不在/);
  assert.equal(f.calls.filter(call => call.action === 'source' || call.action === 'scenes').length, 0);
});

test('renderer loads recursive catalog, searches paths and moves keyboard focus between tabs and scenes', async () => {
  const f = await fixture();
  assert.equal(f.get('scene-count').textContent, '2 个');
  f.get('scene-search').value = '章节'; f.get('scene-search').oninput();
  assert.equal(f.sceneButtons().length, 1); assert.equal(f.sceneButtons()[0].dataset.scenePath, nestedPath);
  await f.sceneButtons()[0].click(); assert.match(f.get('source').textContent, /章节\/回忆/);
  assert.equal(f.get('panel-edit').hidden, false); assert.equal(f.get('panel-check').hidden, true);
  let prevented = false;
  f.get('tab-edit').onkeydown({ key: 'ArrowRight', preventDefault() { prevented = true; } });
  assert.equal(prevented, true); assert.equal(f.document.activeElement, f.get('tab-review'));
  assert.equal(f.get('panel-review').hidden, false); assert.equal(f.get('tab-review').getAttribute('aria-selected'), 'true');
  f.get('scene-search').value = ''; f.get('scene-search').oninput();
  f.sceneButtons()[0].onkeydown({ key: 'ArrowDown', preventDefault() {} });
  assert.equal(f.document.activeElement, f.sceneButtons()[1]);
});

test('route tests have their own keyboard-accessible tab with preserved choices and independent scrolling', async () => {
  const f = await fixture();
  f.document.scrollingElement = { scrollTop: 320 };
  assert.equal(f.get('panel-routes').hidden, true);
  f.get('tab-check').onkeydown({ key: 'ArrowRight', preventDefault() {} });
  assert.equal(f.document.activeElement, f.get('tab-routes'));
  assert.equal(f.get('panel-check').hidden, true);
  assert.equal(f.get('panel-routes').hidden, false);
  assert.equal(f.document.scrollingElement.scrollTop, 0);
  f.get('route-sequence').value = '1,2';
  f.document.scrollingElement.scrollTop = 806;
  f.get('tab-check').click();
  assert.equal(f.document.scrollingElement.scrollTop, 320);
  f.get('tab-routes').click();
  assert.equal(f.document.scrollingElement.scrollTop, 806);
  assert.equal(f.get('route-sequence').value, '1,2');
});

test('a clean inspection hides redundant warnings and uses neutral counters', async () => {
  const f = await fixture({ inspect(gameName) {
    const output = report(gameName);
    output.diagnostics = [];
    Object.assign(output.summary, { errorCount: 0, warningCount: 0 });
    return output;
  } });
  await f.get('inspect').click();
  assert.equal(f.get('inspection-issues').hidden, true);
  assert.equal(f.get('map-summary').hidden, true);
  assert.equal(f.get('metric-errors').dataset.active, 'false');
  assert.equal(f.get('metric-warnings').dataset.active, 'false');
});

test('readonly inspection filters diagnostics and opens the exact nested source line without writing', async () => {
  const f = await fixture(); await f.get('inspect').click();
  assert.equal(f.get('metric-errors').textContent, '1'); assert.equal(f.get('issues').children.length, 2);
  assert.match(f.get('check-state').textContent, /不运行剧情/);
  assert.equal(f.get('inspection-issues').hidden, false);
  assert.equal(f.get('metric-errors').dataset.active, 'true');
  f.get('issue-filter').value = 'error'; f.get('issue-filter').onchange();
  assert.equal(f.get('issues').children.length, 1);
  await f.get('issues').children[0].children[0].click();
  const lastRead = f.calls.filter(call => call.action === 'source').at(-1);
  assert.deepEqual(lastRead.value, { gameName: 'alpha', path: nestedPath });
  const selected = f.get('source').children.find(node => node.className.includes('selected'));
  assert.equal(selected.dataset.line, '3'); assert.equal(selected.scrollOptions.block, 'center');
  assert.equal(f.get('source-details').open, true);
  assert.equal(f.get('inspection-detail').hidden, false, 'unchanged saved source retains its diagnostic report');
  assert.equal(f.calls.some(call => ['propose', 'validate', 'commit'].includes(call.action)), false);
});

test('story search opens the saved nested line and edits its node while retaining a validated proposal and both input drafts', async () => {
  const f = await fixture({ init: { currentGame: 'alpha', openSearch: true }, source(game, path) {
    const data = source(game, path);
    if (path === nestedPath) data.text = data.text.replace('第三行', '回忆与回忆');
    return data;
  } });
  const field = f.get('story-query');
  assert.equal(f.document.activeElement, field);
  assert.equal(f.get('panel-search').hidden, false);
  await f.propose(); await f.get('validate').click();
  f.get('text').value = '原节点上的后续输入'; f.get('text').oninput();
  const before = f.calls.length;
  f.openSearch();
  field.value = '回忆'; field.oninput();
  const key = { key: 'Enter', preventDefault() {} };
  await field.onkeydown({ ...key, isComposing: true });
  assert.equal(f.calls.length, before);
  await field.onkeydown(key);
  assert.match(f.get('story-search-summary').textContent, /1 行.*2 处/);
  const hit = f.get('story-search-list').children[0].children[0];
  assert.deepEqual(hit.children[1].children.filter(node => node.tagName === 'MARK').map(node => node.textContent), ['回忆', '回忆']);
  await hit.click();
  assert.equal(f.get('panel-edit').hidden, false);
  assert.equal(f.get('source-details').open, true);
  assert.equal(f.document.activeElement.dataset.line, '3');
  assert.equal(f.get('node').value, 'alpha:last');
  assert.equal(f.get('text').value, '');
  assert.equal(f.get('commit').disabled, false);
  assert.deepEqual(f.calls.slice(before).map(call => call.action), ['search-story', 'source']);
  f.get('text').value = '目标节点的输入'; f.get('text').oninput();
  assert.match(f.get('patch').textContent, /替换当前提案/);
  f.get('back-to-search').click();
  assert.equal(field.value, '回忆'); assert.equal(f.document.activeElement, hit);
  await hit.click(); assert.equal(f.get('text').value, '目标节点的输入');
  assert.ok(persistedDrafts(f.storage).some(entry => entry.text === '原节点上的后续输入'));
  await f.get('commit').click();
  assert.equal(f.get('story-search-list').children.length, 0);
  assert.equal(f.get('text').value, '目标节点的输入'); f.assertSerialized();
});

test('story search rechecks the workspace, game, path and revision before navigating or touching a review', async () => {
  for (const changed of [{ workspaceId: 'e'.repeat(64) }, { gameName: 'beta' }, { path: firstPath }, { revision: 'd'.repeat(64) }]) {
    const f = await fixture(); await f.propose(); await f.get('validate').click();
    f.openSearch(); f.get('story-query').value = '回忆'; f.get('story-query').oninput();
    await f.get('story-search-submit').click();
    const old = f.get('story-search-list').children[0].children[0];
    const hold = f.defer('source'); const locating = old.click(); await hold.entered.promise;
    hold.result.resolve({ ...source('alpha', nestedPath), ...changed }); await locating;
    assert.equal(f.get('panel-search').hidden, false);
    assert.equal(f.get('context-path').textContent, 'start.txt');
    assert.match(f.get('status').textContent, /重新查找/);
    assert.equal(f.get('story-search-list').children.length, 0);
    assert.equal(f.get('commit').disabled, false);
    const count = f.calls.length; await old.click(); assert.equal(f.calls.length, count);
  }
});

test('search pages retain literal whitespace and case and reject a late page after project switch', async () => {
  const f = await fixture({ search(input) {
    const page = searchReport(input);
    return { ...page, totalLines: 52, totalMatches: 104,
      matches: Array.from({ length: Math.min(52 - input.offset, input.limit) }, (_, i) => ({ ...page.matches[0], line: input.offset + i + 1 })) };
  } });
  f.openSearch(); const field = f.get('story-query');
  field.value = ' Say '; field.oninput(); f.get('story-case').checked = true; f.get('story-case').onchange();
  await f.get('story-search-submit').click();
  assert.equal(f.get('story-search-list').children.length, 50);
  await f.get('story-search-next').click();
  assert.deepEqual(f.calls.at(-1).value, { gameName: 'alpha', query: ' Say ', caseSensitive: true, offset: 50, limit: 50, expectedSearchRevision: 'd'.repeat(64) });
  assert.match(f.get('story-search-page').textContent, /2 \/ 2/);
  assert.equal(f.get('story-search-list').children.length, 2);
  assert.equal(f.get('story-search-next').disabled, true);
  const hold = f.defer('search-story'), previous = f.get('story-search-prev').click(); await hold.entered.promise;
  const changing = f.change('beta'); hold.result.resolve(searchReport(f.calls.find(call => call.action === 'search-story').value));
  await Promise.all([previous, changing]);
  assert.equal(f.get('story-search-list').children.length, 0);
  assert.equal(field.value, ''); assert.equal(f.get('story-case').checked, false);
  f.assertSerialized();
});

test('navigating back to the first page also detects a changed saved search', async () => {
  let revision = 'a'.repeat(64);
  const f = await fixture({ search(input) {
    return { ...searchReport(input), totalLines: 52, totalMatches: 52, searchRevision: revision };
  } });
  f.openSearch(); f.get('story-query').value = '约定'; f.get('story-query').oninput();
  await f.get('story-search-submit').click();
  await f.get('story-search-next').click();
  revision = 'b'.repeat(64);
  await f.get('story-search-prev').click();
  assert.equal(f.calls.at(-1).value.expectedSearchRevision, 'a'.repeat(64));
  assert.equal(f.get('story-search-list').children.length, 0);
  assert.match(f.get('status').textContent, /重新查找/);
  await f.get('story-search-submit').click();
  assert.equal(f.get('story-search-list').children.length, 1);
});

const replaceScope = { workspaceId: 'f'.repeat(64), gameName: 'alpha' };
function replacementPreview(input, size = 2) {
  const { query, replacement, caseSensitive } = input;
  const matches = Array.from({ length: size }, (_, i) => ({ path: i % 2 ? nestedPath : firstPath, line: i + 1,
    nodeId: 'n' + i, speaker: '林', count: 2, revision: 'a'.repeat(64), before: query + ' / ' + query, after: replacement + ' / ' + replacement }));
  return { ...replaceScope, query, replacement, caseSensitive, token: 'review-1', matches,
    skipped: [{ path: firstPath, line: 30, before: '保留的高级对白', reason: '此句未登记身份。' }] };
}
async function openReplace(f) {
  f.get('tab-search').click();
  const section = f.get('replace-section'); section.open = true; section.ontoggle(); await settle();
}
function replaceTerms(f, from, to) {
  const query = f.get('replace-query'), replacement = f.get('replace-with');
  query.value = from; query.oninput(); replacement.value = to; replacement.oninput();
}

test('dialogue replacement reviews literal diffs, selects across pages, and undoes the named batch after reopening', async () => {
  let history = { remaining: 0, batchId: null, query: '', replacement: '' };
  const replacementHost = (action, value) => {
    if (action === 'replace-preview') return replacementPreview(value, 26);
    if (action === 'replace-history') return history;
    if (action === 'replace-apply') {
      history = { remaining: 1, batchId: 'batch-a', query: '[旧]', replacement: '$&' };
      return { ...history, applied: 1, issues: [] };
    }
    if (action === 'replace-undo') {
      history = { remaining: 1, batchId: 'older', query: '灯', replacement: '灯塔' };
      return { ...history, applied: 1, issues: [] };
    }
    throw new Error('unexpected action ' + action);
  };
  const f = await fixture({ replace: replacementHost }); await openReplace(f);
  assert.equal(f.get('replace-undo').disabled, true);
  replaceTerms(f, '[旧]', '$&'); f.get('replace-case').checked = true; f.get('replace-case').onchange();
  const query = f.get('replace-query'), count = f.calls.length;
  await query.onkeydown({ key: 'Enter', keyCode: 229, preventDefault() {} });
  assert.equal(f.calls.length, count);
  await query.onkeydown({ key: 'Enter', preventDefault() {} });
  assert.deepEqual(f.calls.at(-1).value, { gameName: 'alpha', expectedWorkspaceId: replaceScope.workspaceId, query: '[旧]', replacement: '$&', caseSensitive: true });
  const rows = f.get('replace-list');
  assert.equal(rows.children.length, 25); assert.equal(f.get('replace-skipped').hidden, false);
  assert.match(f.get('replace-skipped-list').textContent, /start.txt.*30.*未登记身份/);
  const diff = rows.children[0].children[1];
  assert.deepEqual(diff.children.map(side => side.children[1].children.filter(node => node.tagName === 'MARK').map(node => node.textContent)), [['[旧]', '[旧]'], ['$&', '$&']]);
  f.get('replace-none').click(); assert.equal(f.get('replace-apply').disabled, true);
  f.get('replace-next').click(); assert.equal(rows.children.length, 1);
  const box = rows.children[0].children[0].children[0]; box.checked = true; box.onchange();
  assert.match(f.get('replace-count').textContent, /1 \/ 26/);
  f.get('replace-prev').click();
  await f.get('replace-apply').click();
  assert.deepEqual(f.calls.find(call => call.action === 'replace-apply').value, { ...replaceScope, token: 'review-1', indices: [25] });
  assert.equal(f.get('replace-review').hidden, true);
  assert.match(f.get('replace-history-state').textContent, /旧.*\$&.*1 个场景/);

  const reopened = await fixture({ replace: replacementHost }); await openReplace(reopened);
  assert.equal(reopened.get('replace-undo').disabled, false);
  await reopened.get('replace-undo').click();
  assert.deepEqual(reopened.calls.find(call => call.action === 'replace-undo').value, { ...replaceScope, batchId: 'batch-a' });
  assert.match(reopened.get('replace-history-state').textContent, /灯塔/);
  assert.equal(reopened.get('replace-undo').disabled, false);
  f.assertSerialized(); reopened.assertSerialized();
});

test('literal braces show reviewable changes and a failed render leaves no applicable selection', async () => {
  const f = await fixture({ replace(action, value) {
    if (action === 'replace-history') return { remaining: 0, batchId: null };
    if (action === 'replace-preview') return replacementPreview(value, 1);
    throw new Error('Unexpected write');
  } });
  await openReplace(f);
  const list = f.get('replace-list');
  for (const term of ['}', '{', '{2}']) {
    replaceTerms(f, term, '新');
    await f.get('replace-preview').click();
    const diff = list.children[0].children[1];
    const highlights = diff.children.map(side => side.children[1].children.filter(node => node.tagName === 'MARK').map(node => node.textContent));
    assert.deepEqual(highlights, [[term, term], ['新', '新']]);
    assert.equal(f.get('replace-apply').disabled, false);
  }
  list.append = () => { throw new Error('预览显示中断'); };
  await f.get('replace-preview').click();
  assert.match(f.get('replace-status').textContent, /预览显示中断/);
  assert.equal(list.children.length, 0);
  assert.equal(f.get('replace-apply').disabled, true);
  assert.equal(f.get('replace-review').hidden, true);
  await f.get('replace-apply').onclick();
  assert.ok(!f.calls.some(call => call.action === 'replace-apply'));
});

test('dialogue replacement invalidates edited or late previews and preserves checked identities after a conflicting apply', async () => {
  let size = 2;
  const f = await fixture({ replace(action, value) {
    if (action === 'replace-preview') return replacementPreview(value, size);
    if (action === 'replace-history') return { remaining: 0, batchId: null };
    if (action === 'replace-apply') throw new Error('场景版本已变化。');
  } });
  await openReplace(f); replaceTerms(f, '一盏', '两盏');
  await f.get('replace-preview').click();
  const rows = f.get('replace-list'), box = rows.children[0].children[0].children[0];
  box.checked = false; box.onchange(); await f.get('replace-apply').click();
  assert.match(f.get('replace-status').textContent, /版本已变化/); assert.equal(f.get('replace-review').hidden, true);
  size = 3; await f.get('replace-preview').click();
  assert.deepEqual(rows.children.map(row => row.children[0].children[0].checked), [false, true, false]);
  const original = f.get('replace-query').value;
  const hold = f.defer('replace-preview'), pending = f.get('replace-preview').click(); await hold.entered.promise;
  replaceTerms(f, '换词', ''); hold.result.resolve(replacementPreview({ query: original, replacement: '两盏', caseSensitive: false }));
  await pending; assert.equal(rows.children.length, 0); assert.equal(f.get('replace-apply').disabled, true);

  const old = f.defer('replace-preview'), search = f.get('replace-preview').click(); await old.entered.promise;
  const switching = f.change('beta'); old.result.resolve(replacementPreview({ query: '换词', replacement: '', caseSensitive: false }));
  await Promise.all([search, switching]); await settle();
  assert.equal(f.get('replace-query').value, ''); assert.equal(rows.children.length, 0); f.assertSerialized();
});

test('dialogue replacement surfaces an uncertain scene receipt and rereads saved source even with zero confirmed writes', async () => {
  const f = await fixture({ replace(action, value) {
    if (action === 'replace-history') return { remaining: 0, batchId: null };
    if (action === 'replace-preview') return replacementPreview(value);
    if (action === 'replace-apply') return { applied: 0, remaining: 1, batchId: 'pending', query: '旧名', replacement: '新名',
      issues: [nestedPath + ' 写入回执中断。'] };
  } });
  await f.propose(); await f.get('validate').click();
  await openReplace(f); replaceTerms(f, '旧名', '新名'); await f.get('replace-preview').click();
  assert.equal(f.get('commit').disabled, false);
  const count = f.calls.length; await f.get('replace-apply').click();
  assert.match(f.get('replace-issues').textContent, /回忆.*回执中断/);
  assert.ok(f.calls.slice(count).some(call => call.action === 'source'));
  assert.equal(f.get('replace-undo').disabled, false);
  assert.equal(f.get('commit').disabled, true);
  assert.equal(f.get('review-content').hidden, false); f.assertSerialized();
});

test('rereading a changed saved source invalidates the old inspection instead of keeping stale diagnostics', async () => {
  const f = await fixture(); await f.get('inspect').click();
  const hold = f.defer('source'), reading = f.get('read').click(); await hold.entered.promise;
  hold.result.resolve({ ...source('alpha', firstPath), revision: 'd'.repeat(64) }); await reading;
  assert.equal(f.get('inspection-detail').hidden, true); assert.equal(f.get('issues').children.length, 0);
  assert.match(f.get('check-state').textContent, /已变化.*已失效/);
  assert.equal(f.get('edit-content').hidden, false); f.assertSerialized();
});

test('asset lookup finds shared files, missing voices and dynamic paths, and opens the saved statement without disturbing a proposal', async () => {
  const f = await fixture({ source: (game, path) => path === nestedPath
    ? { ...source(game, path), text: 'changeBg:码头.png;\r\n; 暮色\r\n林:该走了。 -远行.ogg;' } : source(game, path) });
  await f.propose(); await f.get('validate').click();
  const draft = f.get('text').value, before = f.calls.length;
  f.get('tab-references').click(); await f.get('scan-references').click();
  assert.match(f.get('reference-summary').textContent, /2 个场景.*4 处引用.*1 处缺失.*1 处需人工判断/);
  const search = f.get('reference-search'), filter = f.get('reference-filter'), list = f.get('reference-list');
  search.value = '码头'; search.oninput(); assert.equal(list.children.length, 2);
  assert.match(list.textContent, /start\.txt/); assert.match(list.textContent, /章节\/回忆\.txt/);
  search.value = ''; filter.value = 'dynamic'; filter.onchange(); assert.match(list.textContent, /\{weather\}\.png/);
  filter.value = 'missing'; filter.onchange(); assert.equal(list.children.length, 1);
  const item = list.children[0]; await item.children[0].click();
  const highlight = item.children[1].children.find(line => line.className.includes('selected'));
  assert.equal(highlight.dataset.line, '3'); assert.match(highlight.textContent, /该走了。 -远行.ogg;/);
  assert.deepEqual(f.calls.slice(before).map(call => call.action), ['asset-references', 'source']);
  assert.deepEqual(f.calls.at(-1).value, { gameName: 'alpha', path: nestedPath });
  assert.equal(f.get('text').value, draft); assert.equal(f.get('context-path').textContent, 'start.txt');
  assert.equal(f.get('commit').disabled, false); f.assertSerialized();
});

test('locating a reference after its version or workspace changed clears the report instead of highlighting a new line', async () => {
  for (const changed of [{ revision: 'b'.repeat(64) }, { workspaceId: 'd'.repeat(64) }]) {
    const f = await fixture(); await f.get('scan-references').click();
    const hold = f.defer('source');
    const opening = f.get('reference-list').children[0].children[0].click(); await hold.entered.promise;
    hold.result.resolve({ ...source('alpha', firstPath), ...changed }); await opening;
    assert.equal(f.get('reference-results').hidden, true); assert.equal(f.get('reference-list').children.length, 0);
    assert.match(f.get('status').textContent, /已变化.*重新检查/); f.assertSerialized();
  }
});

test('switching projects clears prior reference results and ignores an in-flight scan', async () => {
  const f = await fixture(); await f.get('scan-references').click();
  const hold = f.defer('asset-references'), scanning = f.get('scan-references').click(); await hold.entered.promise;
  f.get('game').value = 'beta'; const changing = f.get('game').onchange();
  hold.result.resolve(referenceReport('alpha')); await Promise.all([scanning, changing]);
  assert.equal(f.get('reference-results').hidden, true); assert.equal(f.get('reference-list').children.length, 0);
  assert.match(f.get('source').textContent, /beta/); f.assertSerialized();
});

test('moving a reviewed file invalidates validation, refreshes sources and offers exact undo from the journal', async () => {
  const path = 'game/background/start.png', destination = 'game/background/sub/新图.png', moveId = '8'.repeat(64);
  let moved = false, dirty = true, report;
  const f = await fixture({ asset(action, value) {
    if (action === 'asset-catalog') return { workspaceId: 'f'.repeat(64), assets: [{ path: moved ? destination : path }],
      moves: moved ? [{ id: moveId, path, destination, state: 'complete', createdAt: '2026-01-01', references: 1 }] : [] };
    if (action === 'asset-preview') return report = { ...value, destination, current: { size: 3, revision: 'a'.repeat(64) },
      planHash: moved ? 'a' : 'b', canCommit: true, files: [{ path: 'game/scene/start.txt', before: 'a', after: 'b' }], impacts: [], blockers: [] };
    if (action === 'asset-commit') {
      if (dirty) throw Object.assign(new Error('先保存'), { code: 'EDITOR_PENDING' });
      moved = !moved;
      return { ...report, committed: true, moveId };
    }
    throw new Error(action);
  } });
  await f.propose(); await f.get('validate').click();
  f.get('tab-references').click();
  f.get('asset-category').value = 'background'; await f.get('asset-category').onchange();
  assert.equal(f.get('asset-move').disabled, true);
  assert.equal(f.get('asset-destination').value, 'start.png');
  f.get('asset-destination').value = 'sub/新图.png';
  f.get('asset-destination').oninput();
  assert.equal(f.get('asset-move').disabled, false);
  await f.get('asset-move').click();
  assert.deepEqual(f.calls.at(-1).value, { gameName: 'alpha', path, destination, operation: 'move', expectedWorkspaceId: 'f'.repeat(64) });
  assert.match(f.get('asset-files').textContent, /start.txt/);
  assert.equal(f.get('asset-destination').disabled, true);
  await f.get('asset-commit').click();
  assert.equal(f.get('asset-plan').hidden, false);
  dirty = false;
  await f.get('asset-commit').click();
  assert.equal(f.get('asset-history').hidden, false);
  assert.equal(f.get('asset-file').value, destination);
  assert.equal(f.get('commit').disabled, true);
  assert.equal(f.get('text').value, '修改后的对白');
  await f.get('asset-undo').click();
  assert.deepEqual(f.calls.at(-1).value, { gameName: 'alpha', path, moveId, operation: 'undo-move', expectedWorkspaceId: 'f'.repeat(64) });
  assert.ok(f.get('asset-plan-title').textContent.includes(destination + ' → ' + path));
  await f.get('asset-commit').click();
  assert.equal(f.get('asset-file').value, path);
  assert.equal(f.get('asset-history').hidden, true);
  f.assertSerialized();
});

test('batch selection spans filters and pages, validates naming and keeps the draft across a stale preview', async () => {
  const prefix = 'game/figure/';
  const assets = Array.from({length:52}, (_,i) => ({ path: prefix + '组' + (i<50 ? '一' : '二') + '/i' + String(i).padStart(2,'0') + '.png', size: 1000 }));
  const reports = [];
  const f = await fixture({ asset(action,value) {
    if (action === 'asset-catalog') return { assets, workspaceId:'selected' };
    if (action === 'asset-preview') {
      reports.push(value);
      return { ...value, kind:'batch', current:{size:2000,revision:'a'}, destination:value.mappings[0].destination,
        mappings:value.mappings.map(item => ({...item,size:1000})), files:[], impacts:[], blockers:[], canCommit:true, planHash:'batch' };
    }
    if (action === 'asset-commit') throw Object.assign(new Error('重新预览'), {code:'ASSET_PLAN_CHANGED'});
    if (action === 'asset-cancel') return {};
    throw new Error(action);
  } });
  const { get } = f;
  const input = (id, value) => { get(id).value = value; get(id).oninput(); };
  get('asset-category').value = 'figure'; await get('asset-category').onchange();
  get('asset-mode-batch').click();
  assert.equal(get('asset-one').hidden,true);
  assert.equal(get('batch-items').children.length,48);
  get('batch-next').click();
  assert.equal(get('batch-items').children.length,4);
  input('batch-search','组二');
  get('batch-all').checked = true; get('batch-all').onchange();
  input('batch-search','');
  assert(get('batch-all').indeterminate);
  input('batch-target','新图');
  get('batch-naming').value = 'sequence'; get('batch-naming').onchange();
  input('batch-width','90');
  assert(get('batch-preview').disabled);
  input('batch-width','4'); input('batch-prefix','角色 #');
  get('batch-tree').checked=true; get('batch-tree').onchange();
  await get('batch-preview').click();
  assert.equal(get('asset-inputs').hidden,true);
  assert.equal(get('asset-pairs').children.length,2);
  assert.deepEqual(clone(reports[0].mappings), [
    {path:assets[50].path,destination:prefix+'新图/组二/角色 #0001.png'},
    {path:assets[51].path,destination:prefix+'新图/组二/角色 #0002.png'},
  ]);
  await get('asset-commit').click();
  assert.equal(get('asset-plan').hidden,true);
  assert.equal(get('batch-target').value,'新图');
  assert.equal(get('batch-preview').disabled,false);
  await get('batch-preview').click();
  assert.deepEqual(reports[1],reports[0]);
  await get('asset-cancel').click();
  get('batch-clear').click();
  assert.equal(get('batch-preview').disabled,true);
  f.assertSerialized();
});

test('folder view refuses descendants, preserves inputs and exports blocked locations without committing', async () => {
  const path = 'game/figure/内部', assets = [{ path:path+'/a.png', size:250 }, {path:path+'/另/b.png',size:300}];
  const f = await fixture({ asset(action,value) {
    if (action === 'asset-catalog') return { assets, workspaceId:'selected' };
    if (action === 'asset-preview') return { ...value, kind:'folder', current:{size:550,revision:'a'}, mappings:[], files:[],
      impacts:[{sourcePath:'style.css',reason:'模板',raw:'url(a.png)',certainty:'possible',kind:'template',line:5}],
      blockers:['待核对'],canCommit:false,planHash:'blocked' };
    if (action === 'asset-export' || action === 'asset-cancel') return {saved:true};
    throw new Error(action);
  } });
  const { get } = f;
  get('asset-category').value = 'figure'; await get('asset-category').onchange();
  get('asset-mode-folder').click();
  get('folder-source').value=path; get('folder-source').onchange();
  for (const target of ['内部','内部/子目录','../新目录','a;bad']) {
    get('folder-target').value=target; get('folder-target').oninput();
    assert(get('folder-preview').disabled);
  }
  get('folder-target').value='另一个'; get('folder-target').oninput();
  await get('folder-preview').click();
  assert.deepEqual(f.calls.at(-1).value,{gameName:'alpha',operation:'move-folder',expectedWorkspaceId:'selected',path,destination:'game/figure/另一个'});
  assert(get('asset-commit').disabled);
  assert.match(get('asset-impacts').textContent,/style.css/);
  await get('asset-export').click();
  assert.equal(f.calls.at(-1).action,'asset-export');
  assert.deepEqual(f.calls.at(-1).value,{planHash:'blocked'});
  await get('asset-cancel').click();
  assert.equal(get('folder-target').value,'另一个');
  f.assertSerialized();
});

test('a failed catalog scan still permits recovery from the same category without offering file edits', async () => {
  const record = { id:'move', state:'pending', kind:'folder', path:'game/figure/old', destination:'game/figure/new', count:2 };
  const f = await fixture({ asset: (action,value) => {
    if (action !== 'asset-catalog') return null;
    if (!value.scope) throw Object.assign(new Error('目录过大'),{code:'CATALOG_TOO_LARGE'});
    assert.deepEqual({ ...value },{ gameName:'alpha', category:'figure', scope:'moves' });
    return { coverage:'move-history', moves:[record], workspaceId:'workspace' };
  } });
  f.get('asset-category').value='figure';
  await f.get('asset-category').onchange();
  assert.match(f.get('asset-state').textContent,/目录超出扫描限制，仅显示移动记录/);
  assert.equal(f.get('asset-inputs').dataset.historyOnly,'true');
  assert.equal(f.get('asset-undo').disabled,false);
  assert.equal(f.get('asset-record').value,'move');
  for (const id of ['asset-replace','asset-delete','asset-move','folder-preview','batch-preview']) assert(f.get(id).disabled);
  await f.get('asset-undo').click();
  assert.deepEqual(f.calls.at(-1).value, { gameName:'alpha', path:record.path, operation:'undo-move', moveId:'move', expectedWorkspaceId:'workspace' });
  f.assertSerialized();
});

test('recovery can be reached even before a media path has been re-published', async () => {
  const record = { id: 'abc', state: 'pending', path: 'game/background/old.png', destination: 'game/background/new.png' };
  const f = await fixture({ asset: action => action === 'asset-catalog' ? { assets: [], moves: [record], workspaceId: 'workspace' } : null });
  f.get('asset-category').value = 'background'; await f.get('asset-category').onchange();
  assert.equal(f.get('asset-undo').disabled, false);
  assert.equal(f.get('asset-undo').textContent, '预览恢复');
  assert.equal(f.get('asset-inputs').dataset.historyOnly, 'true');
  assert.equal(f.get('asset-record').value, record.id);
  assert.equal(f.get('asset-replace').disabled, true);
  await f.get('asset-undo').click();
  assert.equal(f.calls.at(-1).value.moveId, record.id);
});

test('a selected catalog file can be previewed independently of its scene use; blocked template references show the line and preserve the draft', async () => {
  const f = await fixture(); await f.propose(); await f.get('validate').click();
  const path = 'game/background/未被引用.png';
  f.get('tab-references').click();
  f.get('asset-category').value = 'background'; await f.get('asset-category').onchange();
  assert.equal(f.get('asset-file').value, path);
  const pending = f.defer('asset-preview'), preview = f.get('asset-delete').click(); await pending.entered.promise;
  assert.deepEqual(f.calls.at(-1).value, { gameName: 'alpha', path, expectedWorkspaceId: 'f'.repeat(64), operation: 'delete' });
  pending.result.resolve({ path, operation: 'delete', current: { revision: 'd'.repeat(64), size: 120 }, replacement: null,
    planHash: 'e'.repeat(64), canCommit: false, impacts: [{ kind: 'template', certainty: 'direct', sourcePath: 'styles/title.scss',
      line: 7, raw: 'background: url(未被引用.png);', reason: '标题背景' }], blockers: ['请先解除引用。'] });
  await preview;
  assert.equal(f.get('asset-plan').hidden, false); assert.equal(f.get('asset-commit').disabled, true);
  assert.match(f.get('asset-impacts').textContent, /styles\/title\.scss · 第 7 行/);
  assert.match(f.get('asset-impacts').textContent, /background: url/); assert.match(f.get('asset-blockers').textContent, /解除引用/);
  await f.get('asset-cancel').click(); assert.equal(f.get('asset-plan').hidden, true);
  assert.equal(f.get('commit').disabled, false); assert.equal(f.get('text').value, '修改后的对白');
  assert.equal(f.calls.some(call => call.action === 'asset-commit'), false);
});

test('changing scenes discards a late source result and waits for its IPC before requesting the new source', async () => {
  const f = await fixture(), hold = f.defer('source', value => value.path === firstPath);
  const old = f.get('read').click(); await hold.entered.promise;
  const next = f.sceneButtons().find(button => button.dataset.scenePath === nestedPath).click(); await settle();
  assert.equal(f.get('edit-content').hidden, true);
  assert.equal(f.calls.filter(call => call.action === 'source' && call.value.path === nestedPath).length, 0);
  hold.result.resolve(source('OLD_RESULT', firstPath)); await Promise.all([old, next]);
  assert.doesNotMatch(f.get('source').textContent, /OLD_RESULT/); assert.match(f.get('source').textContent, /章节\/回忆/);
  f.assertSerialized();
});

test('switching projects prevents a late proposal from reopening the review or targeting the old project', async () => {
  const f = await fixture(), hold = f.defer('propose');
  const preparing = f.propose(); await hold.entered.promise;
  f.get('game').value = 'beta'; const changing = f.get('game').onchange(); await settle();
  hold.result.resolve(review()); await Promise.all([preparing, changing]);
  assert.equal(f.get('review-content').hidden, true); assert.equal(f.get('commit').disabled, true);
  assert.match(f.get('source').textContent, /beta/); assert.equal(f.get('review').textContent, ''); f.assertSerialized();
});

test('switching scenes invalidates a late successful validation and never enables commit for old content', async () => {
  const f = await fixture(); await f.propose();
  const hold = f.defer('validate'), validating = f.get('validate').click(); await hold.entered.promise;
  const changing = f.sceneButtons().find(button => button.dataset.scenePath === nestedPath).click();
  hold.result.resolve({ valid: true, proposalHash: 'b'.repeat(64), diagnostics: [] }); await Promise.all([validating, changing]);
  assert.equal(f.get('review-content').hidden, true); assert.equal(f.get('commit').disabled, true);
  assert.match(f.get('context-path').textContent, /章节\/回忆/); f.assertSerialized();
});

test('discard acknowledgement gates fresh proposal actions and immediately removes the prior commit permission', async () => {
  const f = await fixture(); await f.propose(); await f.get('validate').click();
  assert.equal(f.get('commit').disabled, false);
  const hold = f.defer('discard'), discarding = f.get('discard').click(); await hold.entered.promise;
  assert.equal(f.get('review-content').hidden, true); assert.equal(f.get('commit').disabled, true);
  assert.equal(f.get('patch').disabled, true); const before = f.calls.length; f.get('patch').click();
  assert.equal(f.calls.length, before);
  hold.result.resolve({ discarded: true }); await discarding;
  assert.equal(f.get('patch').disabled, false); await f.get('patch').click();
  assert.equal(f.get('review-content').hidden, false); assert.equal(f.get('commit').disabled, true); f.assertSerialized();
});

test('importing a proposal for another project loads its exact source before enabling review and validation', async () => {
  const f = await fixture(); f.imports.push(review('beta', otherPath)); await f.get('import').click();
  assert.equal(f.get('game').value, 'beta'); assert.equal(f.get('context-path').textContent, '另章/结尾.txt');
  assert.match(f.get('source').textContent, /beta.*另章\/结尾/);
  assert.equal(f.get('review-content').hidden, false); assert.equal(f.get('validate').disabled, false); assert.equal(f.get('commit').disabled, true);
  assert.deepEqual(f.calls.filter(call => call.action === 'source').at(-1).value, { gameName: 'beta', path: otherPath });
  await f.get('validate').click(); assert.equal(f.get('commit').disabled, false); f.assertSerialized();
});

test('missing imported project or scene is refused and the main-process proposal is explicitly discarded', async () => {
  for (const imported of [review('missing-project', firstPath), review('beta', 'game/scene/missing.txt')]) {
    const f = await fixture(), before = f.calls.length; f.imports.push(imported); await f.get('import').click();
    assert.equal(f.get('review-content').hidden, true); assert.equal(f.get('commit').disabled, true); assert.equal(f.get('validate').disabled, true);
    assert.equal(f.calls.at(-1).action, 'discard'); assert.ok(f.calls.slice(before).filter(call => call.action === 'discard').length >= 2);
    assert.match(f.get('status').textContent, /不在当前/);
    assert.equal(f.calls.slice(before).some(call => call.action === 'source'), false);
  }
});

test('changing projects while a native import is pending discards its late review instead of switching back', async () => {
  const f = await fixture(), hold = f.defer('import'), importing = f.get('import').click(); await hold.entered.promise;
  f.get('game').value = 'beta'; const changing = f.get('game').onchange();
  hold.result.resolve(review('alpha', nestedPath)); await Promise.all([importing, changing]);
  assert.equal(f.get('game').value, 'beta'); assert.match(f.get('source').textContent, /beta/);
  assert.equal(f.get('review-content').hidden, true); assert.equal(f.get('commit').disabled, true); f.assertSerialized();
});

test('a late inspection from the previous project cannot replace the current report or scene cards', async () => {
  const f = await fixture(), hold = f.defer('inspect'), checking = f.get('inspect').click(); await hold.entered.promise;
  f.get('game').value = 'beta'; const changing = f.get('game').onchange();
  hold.result.resolve(report('alpha')); await Promise.all([checking, changing]);
  assert.equal(f.get('inspection-detail').hidden, true); assert.equal(f.get('issues').children.length, 0);
  assert.deepEqual(f.get('scene-cards').children.map(button => button.dataset.scenePath), catalogs.beta.map(item => item.path));
  assert.match(f.get('check-state').textContent, /仅检查已保存的剧本/); f.assertSerialized();
});

test('commit blocks context changes until completion, sends no renderer proposal bytes and clears stale snapshots', async () => {
  const f = await fixture(); await f.propose(); await f.get('validate').click();
  const hold = f.defer('commit'), committing = f.get('commit').click(); await hold.entered.promise;
  for (const id of ['game', 'refresh', 'read', 'discard', 'import']) assert.equal(f.get(id).disabled, true, `${id} must be locked during commit`);
  assert.ok(f.document.querySelectorAll('[data-scene-path]').every(button => button.disabled));
  const before = f.calls.length;
  // Even a queued change event, which bypasses the disabled select, must restore the current target.
  f.get('game').value = 'beta'; f.get('game').onchange(); f.get('refresh').onclick();
  assert.equal(f.get('game').value, 'alpha'); assert.equal(f.calls.length, before);
  assert.equal(f.calls.find(call => call.action === 'commit').value, undefined);
  hold.result.resolve({ committed: true }); await committing;
  assert.equal(f.get('review-content').hidden, true); assert.equal(f.get('edit-content').hidden, true);
  assert.equal(f.get('commit').disabled, true); assert.equal(f.get('game').disabled, false); assert.equal(f.get('read').disabled, false);
  assert.match(f.get('status').textContent, /已提交/); f.assertSerialized();
});

test('draft inputs survive node and scene changes, refresh and reopening; a deliberate empty input is restored', async () => {
  const f = await fixture();
  f.get('text').value = '第一句草稿'; f.get('text').oninput();
  f.get('node').value = 'alpha:last'; f.get('node').onchange(); assert.equal(f.get('text').value, '');
  f.get('text').value = '第三句草稿'; f.get('text').oninput();
  f.get('statement').value = 'say:新增;'; f.get('statement').oninput();
  await f.sceneButtons()[1].click(); assert.equal(f.get('text').value, '');
  f.get('text').value = '子场景草稿'; f.get('text').oninput();
  await f.sceneButtons()[0].click(); assert.equal(f.get('node').value, 'alpha:last'); assert.equal(f.get('text').value, '第三句草稿');
  await f.get('refresh').click(); assert.equal(f.get('statement').value, 'say:新增;');
  f.get('text').value = ''; f.get('text').oninput();
  const reopened = await fixture({ storage: f.storage }); assert.equal(reopened.get('text').value, '第一句草稿');
  reopened.get('node').value = 'alpha:last'; reopened.get('node').onchange();
  assert.equal(reopened.get('text').value, ''); assert.match(reopened.get('draft-text-state').textContent, /空白输入/);
  assert.equal(reopened.get('statement').value, 'say:新增;');
  await reopened.sceneButtons()[1].click(); assert.equal(reopened.get('text').value, '子场景草稿');
  assert.equal(f.calls.some(call => ['propose', 'commit'].includes(call.action)), false);
});

test('a changed source revision offers a separate old draft and requires explicit restoration', async () => {
  let revision = 'a'.repeat(64);
  const f = await fixture({ source: (game, path) => ({ ...source(game, path), revision }) });
  f.get('text').value = '旧版本输入'; f.get('text').oninput(); revision = 'e'.repeat(64);
  await f.get('read').click();
  assert.equal(f.get('text').value, ''); assert.equal(f.get('draft-text-conflict').hidden, false);
  assert.equal(f.get('draft-text-old').textContent, '旧版本输入'); assert.match(f.get('draft-text-current').textContent, /say:alpha/);
  assert.equal(f.get('patch').disabled, true);
  f.get('draft-text-restore').click(); assert.equal(f.get('text').value, '旧版本输入'); assert.equal(f.get('draft-text-conflict').hidden, true);
  const entries = persistedDrafts(f.storage);
  assert.equal(entries.length, 2); assert.deepEqual(entries.map(item => item.revision).sort(), ['a'.repeat(64), 'e'.repeat(64)]);
});

test('workspace or project identity changes cannot recover input from the prior scope', async () => {
  const f = await fixture(); f.get('text').value = '仅限旧工作区'; f.get('text').oninput();
  await f.change('beta'); assert.equal(f.get('text').value, '');
  const reopened = await fixture({ storage: f.storage, source: (game, path) => ({ ...source(game, path), workspaceId: 'e'.repeat(64) }) });
  assert.equal(reopened.get('text').value, ''); assert.equal(reopened.get('draft-text-conflict').hidden, true);
});

test('committing a proposal consumes only the captured input token and preserves edits made after generation', async () => {
  for (const editAfterProposal of [false, true]) {
    const f = await fixture();
    f.get('statement').value = 'say:另一个输入稿;'; f.get('statement').oninput();
    await f.propose();
    if (editAfterProposal) { f.get('text').value = '生成提案后的新输入'; f.get('text').oninput(); }
    await f.get('validate').click(); await f.get('commit').click();
    const reopened = await fixture({ storage: f.storage });
    assert.equal(reopened.get('text').value, editAfterProposal ? '生成提案后的新输入' : '');
    assert.equal(reopened.get('statement').value, 'say:另一个输入稿;');
    assert.equal(persistedDrafts(f.storage).some(item => item.text === '修改后的对白'), false);
  }
});

test('imported proposal commit does not consume unrelated local inputs', async () => {
  const f = await fixture(); f.get('text').value = '本机输入'; f.get('text').oninput();
  f.imports.push(review()); await f.get('import').click(); await f.get('validate').click(); await f.get('commit').click();
  const reopened = await fixture({ storage: f.storage }); assert.equal(reopened.get('text').value, '本机输入');
});

test('corrupt persistent drafts are preserved while UI exposes the storage failure and retains session input', async () => {
  const storage = storageFixture(); storage.setItem(draftKey, '{broken');
  const f = await fixture({ storage }); assert.equal(f.get('draft-warning').hidden, false);
  f.get('text').value = '暂留输入'; f.get('text').oninput(); assert.match(f.get('draft-text-state').textContent, /仅暂留/);
  await f.get('read').click(); assert.equal(f.get('text').value, '暂留输入'); assert.match(f.get('draft-warning').textContent, /原记录未覆盖/);
  assert.equal(storage.getItem(draftKey), '{broken');
});

function highlighted(node) {
  return node.tagName === 'MARK' ? [node.textContent] : node.children.flatMap(highlighted);
}

test('proposal keeps speaker settings without inferring a name from a comment or a partial name', async () => {
  for (const raw of ['say:原文; 备注 -speaker=丙', 'say:原文 -speaker=甲 乙;']) {
    const f = await fixture({ source: (game, file) => {
      const doc = source(game, file);
      doc.analysis.blocks[0].raw = raw;
      return doc;
    } });
    await f.propose();
    assert.match(f.get('review-summary').textContent, /保留原说话人设置/);
    assert.doesNotMatch(f.get('review-summary').textContent, /丙|甲/);
  }
});

test('invisible edits have a visible code point label but do not alter copied source', async () => {
  const f = await fixture();
  for (const [space, label] of [['\u200b', 'U+200B'], ['\u3000', 'U+3000'], [' ', 'U+0020'], ['\t', 'U+0009']]) {
    const line = 'say:中' + space + '文;';
    f.imports.push({ ...review(), diff: { firstLine: 1, removed: [line], added: ['say:中文;'] } });
    await f.get('import').click();
    assert.equal(f.get('removed').textContent, '− ' + line);
    const marker = f.get('removed').children.find(el => el.tagName === 'MARK');
    assert.ok(marker?.dataset.invisible?.includes(label));
    assert.equal(marker.getAttribute('aria-label'), marker.dataset.invisible);
    await f.get('discard').click();
  }
});

test('review pinpoints changed text, keeping literal markup, unchanged lines, graphemes and raw proposal intact', async () => {
  const f = await fixture();
  const before = '测量👩‍🚀<img>e\u0301', after = '测量👩‍🔬<img>e\u0301';
  const lines = text => [`say:${text} -speaker=甲; @makenovel-node first\r`, 'wait:10;\r', 'say:后续;'];
  const item = { ...review(), changes: [{ type: 'patchDialogue', changes: [{ before, after }] }],
    diff: { firstLine: 8, removed: lines(before), added: lines(after) } };
  f.imports.push(item);
  await f.get('import').click();
  const summary = f.get('review-summary').textContent;
  assert.match(summary, /修改对白/);
  assert.doesNotMatch(summary, /@makenovel-node|say:|说话人以语句/);
  assert.deepEqual(highlighted(f.get('removed')), ['👩‍🚀']);
  assert.deepEqual(highlighted(f.get('added')), ['👩‍🔬']);
  assert.equal(f.get('removed').textContent, lines(before).map(line => '− ' + line).join('\n'));
  assert.equal(f.get('added').textContent, lines(after).map(line => '+ ' + line).join('\n'));
  assert.deepEqual(JSON.parse(f.get('review').textContent), item);
  assert.equal(f.get('commit').disabled, true);
  await f.get('discard').click();
  assert.deepEqual(highlighted(f.get('added')), []);
  assert.equal(f.get('review-summary').textContent, '');
});

test('review highlights only paired lines and does not invent a dialogue from inserted code', async () => {
  const f = await fixture();
  const check = async (removed, added) => {
    f.imports.push({ ...review(), changes: [{ type: 'insertBefore' }], diff: { firstLine: 1, removed, added } });
    await f.get('import').click();
    assert.match(f.get('review-summary').textContent, /插入/);
    assert.doesNotMatch(f.get('review-summary').textContent, /say:/);
    assert.deepEqual(highlighted(f.get('added')), []);
    assert.equal(f.get('added').textContent, added.map(line => '+ ' + line).join('\n'));
    await f.get('discard').click();
  };
  await check(['say:B;'], ['say:A;', 'say:C;']);
  await check([], ['say:A;']);
});

test('proposal summary shows dialogue and location while retaining raw diff and explicit commit requirements', async () => {
  const f = await fixture(); await f.propose();
  assert.match(f.get('review-summary').textContent, /第 1 行.*修改后的对白/);
  assert.match(f.get('review-summary').textContent, /说话人/); assert.match(f.get('added').textContent, /say:新文;/);
  assert.equal(f.get('commit').disabled, true);
  await f.get('discard').click();
  f.get('statement').value = 'say:雨停了。 -speaker=林;'; f.get('statement').oninput(); await f.get('insert').click();
  assert.match(f.get('review-summary').textContent, /之前插入.*对白：雨停了。.*说话人参数：林/);
});

test('return-to-check preserves inspection and condition reminders show their options with duplicate counts', async () => {
  const f = await fixture(), hold = f.defer('inspect'), checking = f.get('inspect').click(); await hold.entered.promise;
  const custom = report(); custom.diagnostics.push({ ...custom.diagnostics[1] });
  custom.routes = [{ sourcePath: firstPath, line: 1, condition: '[trust>=5]', label: '同行' }, { sourcePath: firstPath, line: 1, condition: '(trust>=9)', label: '回忆' }];
  hold.result.resolve(custom); await checking;
  assert.equal(f.get('issues').children.length, 2); assert.match(f.get('issues').textContent, /同行.*trust>=5.*回忆.*trust>=9.*2 条/);
  await f.get('issues').children[0].children[0].click(); assert.equal(f.get('return-check').hidden, false);
  f.get('return-check').click(); assert.equal(f.get('panel-check').hidden, false); assert.equal(f.document.activeElement, f.get('tab-check'));
  assert.equal(f.get('inspection-detail').hidden, false);
});

test('route execution uses explicit initial state and default stop without modifying or invalidating a reviewed proposal', async () => {
  const f = await fixture(); await f.propose(); await f.get('validate').click();
  f.get('route-variables').value = '{"trust":7}'; f.get('route-globals').value = '{"seen":true}'; f.get('route-sequence').value = '1，2';
  await f.get('run-story').click();
  const call = f.calls.filter(item => item.action === 'run-story').at(-1);
  assert.deepEqual(call.value, { gameName: 'alpha', entryPath: firstPath, initialVariables: { trust: 7 }, initialGlobals: { seen: true }, choices: [1, 2], maxSteps: 256, seed: 0, presentation: 'stop' });
  assert.match(f.get('route-dialogues').textContent, /林：你终于来了/); assert.match(f.get('route-state').textContent, /等待选择/);
  assert.equal(f.get('commit').disabled, false); assert.equal(f.get('review-content').hidden, false);
  assert.equal(f.calls.some(item => item.action === 'commit'), false);
});

test('route preview sends the original report input, key and visit only, and retains draft validation', async () => {
  const previewKey = '2'.repeat(64);
  const f = await fixture({ runStory: input => routeResult(input, { previewKey }) });
  await f.propose(); await f.get('validate').click();
  f.get('route-variables').value = '{"count":5}';
  await f.get('run-story').click();
  const input = f.calls.find(item => item.action === 'run-story').value;
  const row = f.get('route-dialogues').children[0];
  const preview = row.children.find(item => item.textContent === '带前文预览');
  f.get('route-variables').value = '{"count":99}';
  await preview.click();
  assert.deepEqual(f.calls.at(-1), { action: 'preview-route', value: { gameName: 'alpha', input, previewKey, step: 1 } });
  assert.equal(f.get('commit').disabled, false);
  assert.equal(f.get('route-dialogues').children[0], row);
  await f.get('run-story').click();
  const count = f.calls.length;
  await preview.click();
  assert.equal(f.calls.length, count, 'stale result ignored');
  f.assertSerialized();
});

test('pending route choice rejects disabled options and replays with the previous exact initial state', async () => {
  const f = await fixture(); f.get('route-variables').value = '{"trust":8}'; f.get('route-skip').checked = true; await f.get('run-story').click();
  const [enabled, disabled] = f.get('route-choices').children, before = f.calls.length;
  assert.equal(disabled.disabled, true); disabled.click(); assert.equal(f.calls.length, before);
  f.get('route-variables').value = '{"trust":0}'; f.get('route-sequence').value = '9';
  await enabled.click();
  const input = f.calls.filter(item => item.action === 'run-story').at(-1).value;
  assert.deepEqual(input.choices, [1]); assert.deepEqual(input.initialVariables, { trust: 8 }); assert.equal(input.presentation, 'record-and-skip');
  assert.equal(f.get('route-sequence').value, '1'); assert.equal(f.get('route-variables').value, '{"trust":8}');
});

test('a branch without an available option is shown as blocked instead of awaiting a choice', async () => {
  const f = await fixture();
  for (const [reason, message] of [
    ['no-visible-choice', /当前条件下没有可见选项/],
    ['all-choices-disabled', /当前可见选项全部被禁用/],
  ]) {
    const hold = f.defer('run-story'), running = f.get('run-story').click(); await hold.entered.promise;
    const input = f.calls.filter(item => item.action === 'run-story').at(-1).value;
    hold.result.resolve(routeResult(input, { status: 'blocked', reason, pendingChoice: null }));
    await running;
    assert.match(f.get('route-state').textContent, /本次路线在此停下/);
    assert.match(f.get('route-state').textContent, message);
    assert.equal(f.get('route-pending').hidden, true);
    assert.equal(f.get('route-choices').children.length, 0);
    assert.equal(f.get('case-save').disabled, true);
  }
});

test('invalid route inputs do not reach IPC and changing project ignores a late route result', async () => {
  const f = await fixture();
  for (const value of ['{"nested":{}}', '{"empty":null}', '{"infinite":1e400}']) {
    f.get('route-variables').value = value; await f.get('run-story').click();
    assert.equal(f.calls.some(item => item.action === 'run-story'), false); assert.match(f.get('status').textContent, /必须是/);
  }
  f.get('route-variables').value = '{}'; const hold = f.defer('run-story'), running = f.get('run-story').click(); await hold.entered.promise;
  f.get('game').value = 'beta'; const changing = f.get('game').onchange();
  hold.result.resolve(routeResult(f.calls.find(item => item.action === 'run-story').value)); await Promise.all([running, changing]);
  assert.equal(f.get('route-result').hidden, true); assert.equal(f.get('route-json').textContent, ''); assert.match(f.get('source').textContent, /beta/); f.assertSerialized();
});

test('route stop and completion with omitted presentation remain visibly limited to control flow', async () => {
  const f = await fixture();
  for (const result of [
    { status: 'blocked', reason: 'unsupported-presentation', pendingChoice: null },
    { status: 'completed-with-omissions', reason: 'end', pendingChoice: null, omissions: [{ path: firstPath, line: 4, command: 'bgm', reason: 'presentation-skipped' }] },
  ]) {
    const hold = f.defer('run-story'), running = f.get('run-story').click(); await hold.entered.promise;
    const input = f.calls.filter(item => item.action === 'run-story').at(-1).value;
    hold.result.resolve(routeResult(input, result)); await running;
    assert.match(f.get('route-summary').textContent, /仅核对剧情路径/);
    assert.equal(f.get('route-pending').hidden, true);
    if (result.omissions) { assert.match(f.get('route-state').textContent, /省略了演出/); assert.equal(f.get('route-omissions').hidden, false); assert.match(f.get('route-omission-list').textContent, /第 4 行.*bgm/); }
    else assert.match(f.get('route-state').textContent, /遇到画面或音频演出指令/);
  }
});

test('returning to the editor preserves input and an approved proposal without cancelling a pending route', async () => {
  const f = await fixture(); await f.propose(); await f.get('validate').click();
  f.get('text').value = '提案生成后的新输入'; f.get('text').oninput();
  const hold = f.defer('run-story'), running = f.get('run-story').click(); await hold.entered.promise;
  const input = f.calls.filter(item => item.action === 'run-story').at(-1).value;
  const before = f.calls.length, saved = f.storage.getItem(draftKey);
  assert.equal(f.get('return-editor').disabled, false);
  await f.get('return-editor').click();
  assert.deepEqual(f.calls.slice(before).map(item => item.action), ['return-editor']);
  assert.equal(f.get('text').value, '提案生成后的新输入');
  assert.equal(f.storage.getItem(draftKey), saved);
  assert.match(f.get('status').textContent, /正在.*路线/);
  hold.result.resolve(routeResult(input)); await running;
  assert.equal(f.get('review-content').hidden, false); assert.equal(f.get('commit').disabled, false);
  assert.equal(f.get('route-result').hidden, false); f.assertSerialized();
});

test('return-to-editor button stays disabled during commit and re-enables without cancelling the submission', async () => {
  const f = await fixture(); await f.propose(); await f.get('validate').click();
  const hold = f.defer('commit'), committing = f.get('commit').click(); await hold.entered.promise;
  const count = f.calls.length;
  assert.equal(f.get('return-editor').disabled, true);
  await f.get('return-editor').click(); assert.equal(f.calls.length, count);
  hold.result.resolve({ committed: false }); await committing;
  assert.equal(f.get('return-editor').disabled, false);
  assert.equal(f.get('review-content').hidden, false); assert.match(f.get('status').textContent, /取消提交/);
});

test('route context comes from the executed snapshot and keeps every dialogue in the keyboard-reading region', async () => {
  const f = await fixture(); await f.sceneButtons().find(button => button.dataset.scenePath === nestedPath).click();
  f.get('route-entry').value = firstPath; f.get('route-sequence').value = '1,2';
  const hold = f.defer('run-story'), running = f.get('run-story').click(); await hold.entered.promise;
  const input = f.calls.filter(item => item.action === 'run-story').at(-1).value;
  f.get('route-entry').value = nestedPath; f.get('route-sequence').value = '9';
  const dialogues = Array.from({ length: 300 }, (_, index) => ({ path: firstPath, line: index + 1, text: `第${index + 1}句完整内容`, speaker: '林' }));
  f.get('route-dialogue-scroll').scrollTop = 2000;
  hold.result.resolve(routeResult(input, { dialogues })); await running;
  assert.match(f.get('context-path').textContent, /章节\/回忆/);
  assert.match(f.get('route-context').textContent, /本次入口：start\.txt.*选择序列：1, 2/);
  assert.doesNotMatch(f.get('route-context').textContent, /回忆|序列：9/);
  assert.equal(f.get('route-dialogues').children.length, 300);
  assert.match(f.get('route-dialogues').children.at(-1).textContent, /第300句完整内容/);
  assert.equal(f.get('route-dialogue-scroll').scrollTop, 0);
  assert.equal(f.get('route-pending').hidden, false);
  await f.change('beta'); assert.equal(f.get('route-context').textContent, '');
});

test('visible error summary opens and focuses details, then clears them after a successful request', async () => {
  const f = await fixture(); f.get('route-variables').value = '{"value":null}';
  await f.get('run-story').click();
  assert.match(f.get('status').textContent, /必须是/);
  assert.equal(f.get('status-error-link').hidden, false); assert.equal(f.get('status-footer').hidden, false);
  f.get('status-error-link').click();
  assert.equal(f.get('status-details').open, true);
  assert.equal(f.document.activeElement, f.get('status-details-summary'));
  assert.equal(f.get('status-details').scrollOptions.block, 'center');
  assert.match(f.get('error-details').textContent, /必须是/);
  f.get('route-variables').value = '{}'; await f.get('run-story').click();
  assert.equal(f.get('status-error-link').hidden, true); assert.equal(f.get('status-footer').hidden, true);
});

function branchMapReport(gameName) {
  const snapshot = report(gameName);
  return { ...snapshot, workspaceId: 'f'.repeat(64), entryPath: firstPath,
    routes: [{ sourcePath: firstPath, line: 3, kind: 'choose', label: '打开回忆', condition: '[trust]',
      resolution: 'resolved', targetPath: nestedPath, rawTarget: '章节/回忆.txt' }] };
}
function mapAction(root, action) {
  if (root.dataset.mapAction === action) return root;
  return root.children.map(child => mapAction(child, action)).find(Boolean);
}
test('branch map opens the checked target line and keeps the reviewed proposal', async () => {
  const f = await fixture({ inspect: branchMapReport });
  await f.propose(); await f.get('validate').click();
  f.get('tab-check').click(); await f.get('inspect').click();
  assert.equal(f.get('story-route-map').hidden, false);
  assert.match(f.get('map-outgoing').textContent, /打开回忆/);
  const before = f.calls.length;
  await mapAction(f.get('map-outgoing'), 'target').click();
  await settle();
  assert.deepEqual(f.calls.slice(before).map(x => x.value.path), [firstPath, nestedPath]);
  assert.equal(f.get('panel-edit').hidden, false);
  assert.equal(f.get('source').children[0].dataset.line, '1');
  assert.match(f.get('source').children[0].className, /selected/);
  assert.equal(f.get('commit').disabled, false);
  f.assertSerialized();
});
test('branch map invalidates the report when the origin of a cross-scene link changed', async () => {
  let revised = false;
  const f = await fixture({ inspect: branchMapReport, source(gameName, path) {
    const saved = source(gameName, path);
    if (revised && path === firstPath) saved.revision = '9'.repeat(64);
    return saved;
  } });
  await f.get('inspect').click(); revised = true;
  const before = f.calls.length;
  await mapAction(f.get('map-outgoing'), 'target').click();
  await settle();
  assert.deepEqual(f.calls.slice(before).map(x => x.value.path), [firstPath]);
  assert.equal(f.get('story-route-map').hidden, true);
  assert.match(f.get('check-state').textContent, /重新检查/);
  assert.equal(f.get('panel-edit').hidden, true);
});

function caseReport(input, ending = '天亮了') {
  return routeResult(input, { gameName: input.gameName, status: 'completed', reason: 'end', pendingChoice: null,
    sources: report(input.gameName).scenes.map(({ path, revision }) => ({ path, revision })),
    dialogues: [{ path: input.entryPath, line: 1, speaker: '我', text: ending, nodeId: 'final' }],
    finalState: { path: input.entryPath, variables: { trust: 1 }, globals: {}, locals: {}, callerFrames: [] } });
}
async function saveRouteCase(f, name) {
  await f.get('run-story').click();
  f.get('case-name').value = name;
  f.get('case-name').oninput();
  assert.equal(f.get('case-save').disabled, false);
  await f.get('case-save').click();
}
function caseAction(f, action, index = 0) {
  const row = f.get('case-list').children[index];
  return row.children.flatMap(child => child.children).find(node => node.dataset.caseAction === action);
}
function checkpointReport(input, clue = '钥匙在船上', ending = '天亮了') {
  const result = caseReport(input, ending);
  const anchor = 'id:clue';
  const first = { path: input.entryPath, line: 1, step: 1, visit: 1, context: '', depth: 0, state: 0 };
  result.dialogues.unshift({ path: input.entryPath, step: 1, line: 1, speaker: '林', text: clue, nodeId: 'clue' });
  result.checkpointTrace = { version: 1, anchors: { [input.entryPath]: { [anchor]: 1 } },
    states: [{ variables: { trust: 5 }, globals: {}, locals: {} }],
    events: [{ ...first, kind: 'scene', anchor: null }, { ...first, kind: 'dialogue', anchor }] };
  return result;
}
const routeKey = f => [...f.storage.data.keys()].find(key => key.startsWith('makenovel.route-cases.'));
const savedExpectations = f => JSON.parse(f.storage.getItem(routeKey(f))).item.expected;

async function checkpointFixture(makeReport) {
  const f = await fixture({ runStory: makeReport });
  f.get('tab-routes').click();
  await f.get('run-story').click();
  await f.get('route-dialogues').children[0].children.at(-1).click();
  f.get('case-name').value = '复核'; f.get('case-name').oninput();
  await f.get('case-save').click();
  return f;
}

test('a blocked replay locates the stop line, never a later checkpoint or an unverified file', async () => {
  let stop;
  const f = await checkpointFixture(input => {
    const result = checkpointReport(input);
    if (stop) {
      result.status = 'blocked'; result.reason = 'missing-label'; result.stop = stop;
      result.checkpointTrace.events.pop();
    }
    return result;
  });
  stop = { path: firstPath, line: 2 };
  await f.get('case-run-all').click();
  assert.match(f.get('case-first').textContent, /标签缺失.*第 2 行/);
  assert.doesNotMatch(f.get('status').textContent, /复跑已结束/);
  await caseAction(f, 'locate').click();
  assert.equal(f.document.activeElement.dataset.line, '2');
  f.get('return-check').click();
  for (const invalid of [{ path: otherPath, line: 3 }, { path: firstPath, line: 0 }, {}]) {
    stop = invalid;
    await f.get('case-run-all').click();
    assert.equal(caseAction(f, 'locate'), undefined);
    assert.doesNotMatch(f.get('case-first').textContent, /定位/);
  }
});

test('a long checkpoint comparison keeps the changed grapheme in view and full expectation on disk', async () => {
  const shared = '原文'.repeat(4800);
  let value = shared + '👩‍🚀';
  const f = await checkpointFixture(input => checkpointReport(input, value));
  const saved = savedExpectations(f);
  value = shared + '👩‍🔬';
  await f.get('case-run-all').click();
  assert.deepEqual(highlighted(f.get('case-first')), ['👩‍🚀', '👩‍🔬']);
  assert.ok(f.get('case-first').textContent.length < 400);
  assert.deepEqual(savedExpectations(f), saved);
});

test('an author can mark a line and prior scene, select a variable, jump to the first change and approve only changed checkpoints', async () => {
  let clue = '钥匙在船上', ending = '天亮了';
  const f = await fixture({ runStory: input => checkpointReport(input, clue, ending) });
  f.get('tab-routes').click();
  await f.get('run-story').click();
  const mark = f.get('route-dialogues').children[0].children.at(-1);
  assert.equal(mark.textContent, '在此检查');
  await mark.click();
  const line = f.get('point-list').children[0];
  const fields = line.children.find(child => child.tagName === 'DETAILS').children[1];
  const trust = fields.children[0].children[0]; trust.checked = true; trust.onchange();
  const note = line.children.at(-1).children[0]; note.value = '林在渡口左侧'; note.oninput();
  f.get('point-event').value = '0'; await f.get('point-add').click();
  assert.equal(f.get('point-list').children.length, 2);
  f.get('case-name').value = '渡口线索'; f.get('case-name').oninput();
  await f.get('case-save').click();
  assert.deepEqual(savedExpectations(f).checkpoints.map(point => point.kind), ['scene', 'dialogue']);
  assert.deepEqual(savedExpectations(f).checkpoints[1].variables, [{ scope: 'variables', name: 'trust', value: 5 }]);
  assert.match(f.get('case-list').textContent, /需画面复核.*林在渡口左侧/);
  await caseAction(f, 'run').click();
  assert.match(f.get('case-list').textContent, /控制流符合预期 · 需画面复核/);
  clue = '钥匙在岸上'; ending = '雨停了';
  await f.get('case-run-all').click();
  assert.match(f.get('case-first').textContent, /渡口线索.*检查点 2.*钥匙在船上.*钥匙在岸上/);
  assert.deepEqual(highlighted(f.get('case-first')), ['船', '岸']);
  assert.match(f.get('case-revisions').textContent, /start\.txt  a{64}/);
  assert.equal(caseAction(f, 'update').hidden, true);
  await caseAction(f, 'locate').click();
  assert.equal(f.get('panel-edit').hidden, false);
  assert.equal(f.document.activeElement.dataset.line, '1');
  assert.equal(f.get('return-check').textContent, '返回路线测试');
  await f.get('return-check').click();
  assert.equal(f.get('panel-routes').hidden, false);
  await caseAction(f, 'edit-points').click();
  assert.equal(f.document.activeElement, f.get('point-title'));
  assert.match(f.get('point-review').textContent, /钥匙在船上.*钥匙在岸上/);
  assert.equal(f.get('point-apply').disabled, true);
  assert.equal(savedExpectations(f).checkpoints[1].text, '钥匙在船上');
  f.get('point-confirm').checked = true; f.get('point-confirm').onchange();
  await f.get('point-apply').click();
  assert.equal(savedExpectations(f).checkpoints[1].text, clue);
  assert.equal(savedExpectations(f).lastDialogue.text, '天亮了');
  await caseAction(f, 'run').click();
  assert.equal(caseAction(f, 'update').hidden, false);
  await caseAction(f, 'update').click();
  assert.equal(savedExpectations(f).lastDialogue.text, ending);
  assert.equal(savedExpectations(f).checkpoints[1].text, clue);
  assert.equal(f.calls.some(call => call.action === 'commit'), false);
  f.assertSerialized();
});

test('a mixed catalog or a revised scene invalidates the entire batch before any passing result is shown', async () => {
  let runs = 0, changed = false, mixed = false;
  const f = await fixture({ runStory(input) {
    const result = caseReport(input);
    if (mixed && ++runs === 2) result.sources[1].revision = 'c'.repeat(64);
    return result;
  }, inspect(game) {
    const result = report(game);
    if (changed) result.scenes.pop();
    return result;
  } });
  await saveRouteCase(f, '甲'); await saveRouteCase(f, '乙');
  mixed = true;
  await f.get('case-run-all').click();
  assert.match(f.get('case-progress').textContent, /已过期/);
  assert.doesNotMatch(f.get('case-list').textContent, /符合预期/);
  mixed = false;
  const hold = f.defer('inspect'), operation = f.get('case-run-all').click(); await hold.entered.promise;
  assert.match(f.get('case-list').textContent, /待复核版本/);
  assert.doesNotMatch(f.get('case-list').textContent, /符合预期/);
  changed = true; hold.result.resolve(f.normal('inspect', { gameName: 'alpha' }));
  await operation;
  assert.match(f.get('case-progress').textContent, /已过期.*运行后源码版本已变化/);
  assert.equal(f.get('case-sources').hidden, true);
  changed = false; await f.get('case-run-all').click();
  assert.match(f.get('case-progress').textContent, /2 条符合预期/);
  f.assertSerialized();
});

test('a late scene change blocks saving, explicit baseline updates and navigation to stale lines', async () => {
  let staleCatalog = false, staleLine = false, clue = '原线索', ending = '旧终点';
  const f = await fixture({ runStory: input => checkpointReport(input, clue, ending),
    source(game, path) { return { ...source(game, path), revision: (staleLine ? 'b' : 'a').repeat(64) }; },
    inspect(game) {
      const result = report(game);
      if (staleCatalog) result.scenes[1].revision = 'd'.repeat(64);
      return result;
    } });
  staleCatalog = true; await saveRouteCase(f, '过期版本');
  assert.equal(routeKey(f), undefined); assert.match(f.get('case-progress').textContent, /已过期/);
  staleCatalog = false; await saveRouteCase(f, '原稿');
  await caseAction(f, 'edit-points').click();
  f.get('point-event').value = '1'; await f.get('point-add').click();
  await f.get('point-apply').click();
  ending = '新终点'; await caseAction(f, 'run').click();
  staleCatalog = true; await caseAction(f, 'update').click();
  assert.equal(savedExpectations(f).lastDialogue.text, '旧终点');
  assert.equal(caseAction(f, 'update').hidden, true);
  staleCatalog = false; clue = '改后的线索'; await caseAction(f, 'run').click();
  staleLine = true; await caseAction(f, 'locate').click();
  assert.equal(f.get('panel-edit').hidden, true);
  assert.match(f.get('status').textContent, /请重新运行后定位/);
  assert.equal(caseAction(f, 'locate'), undefined);
  f.assertSerialized();
});

test('a simultaneous edit to a local route invalidates delayed results without overwriting either expectation', async () => {
  const f = await fixture({ runStory: caseReport });
  await saveRouteCase(f, '保留旧例');
  const hold = f.defer('inspect'), replay = f.get('case-run-all').click(); await hold.entered.promise;
  const key = routeKey(f), current = JSON.parse(f.storage.getItem(key));
  current.item.expected.lastDialogue.text = '另一窗口核对的版本';
  f.storage.setItem(key, JSON.stringify(current));
  hold.result.resolve(report('alpha')); await replay;
  assert.match(f.get('case-progress').textContent, /已过期.*刷新用例库/);
  assert.equal(savedExpectations(f).lastDialogue.text, '另一窗口核对的版本');
});
test('route case survives reopening, loads the executed inputs and adopts a changed ending explicitly', async () => {
  const storage = storageFixture();
  const first = await fixture({ storage, runStory: caseReport });
  first.get('route-seed').value = '42'; first.get('route-globals').value = '{"seen":true}';
  await saveRouteCase(first, '灯塔结局');
  const f = await fixture({ storage, runStory: input => caseReport(input, '灯灭了') });
  await f.propose(); await f.get('validate').click();
  await caseAction(f, 'load').click();
  assert.equal(f.get('route-seed').value, '42'); assert.equal(f.get('route-globals').value, '{"seen":true}');
  await f.get('case-run-all').click();
  assert.match(f.get('case-progress').textContent, /1 条有差异/);
  assert.match(f.get('case-list').textContent, /预期.*天亮了.*实际.*灯灭了/);
  await caseAction(f, 'run').click();
  assert.match(f.get('case-progress').textContent, /1 条有差异/);
  await caseAction(f, 'update').click(); await caseAction(f, 'run').click();
  assert.match(f.get('case-progress').textContent, /1 条符合预期/);
  assert.equal(f.get('commit').disabled, false); f.assertSerialized();
});
test('an old route case is readable and adopts local expectations only after the author updates it', async () => {
  const storage = storageFixture();
  const original = await fixture({ storage, runStory: caseReport });
  await saveRouteCase(original, '旧路线');
  const key = [...storage.data.keys()].find(key => key.startsWith('makenovel.route-cases.'));
  const legacy = JSON.parse(storage.getItem(key));
  delete legacy.item.expected.locals;
  storage.setItem(key, JSON.stringify(legacy));
  let ticket = 1;
  const f = await fixture({ storage, runStory(input) {
    const report = caseReport(input);
    report.finalState.locals = { ticket };
    return report;
  } });
  await caseAction(f, 'run').click();
  assert.match(f.get('case-list').textContent, /旧用例没有记录局部变量/);
  assert.equal(storage.getItem(key), JSON.stringify(legacy));
  await caseAction(f, 'update').click();
  assert.deepEqual(JSON.parse(storage.getItem(key)).item.expected.locals, { ticket: 1 });
  ticket = 99;
  await caseAction(f, 'run').click();
  assert.match(f.get('case-list').textContent, /局部变量 ticket.*1.*99/);
});

test('route cases from before caller frames can explicitly adopt the stack after a matching replay', async () => {
  const storage = storageFixture();
  const caller = { path: firstPath, writeReturnTo: null, locals: { ticket: 1 } };
  const runStory = input => {
    const result = caseReport(input);
    result.finalState.callerFrames = [structuredClone(caller)];
    return result;
  };
  const original = await fixture({ storage, runStory });
  await saveRouteCase(original, '子场景');
  const key = [...storage.data.keys()].find(key => key.startsWith('makenovel.route-cases.'));
  const legacy = JSON.parse(storage.getItem(key));
  delete legacy.item.expected.callerFrames;
  storage.setItem(key, JSON.stringify(legacy));
  const reopened = await fixture({ storage, runStory });
  await caseAction(reopened, 'run').click();
  assert.match(reopened.get('case-list').textContent, /没有记录调用场景/);
  assert.equal(storage.getItem(key), JSON.stringify(legacy));
  await caseAction(reopened, 'update').click();
  caller.locals.ticket = 99;
  await caseAction(reopened, 'run').click();
  assert.match(reopened.get('case-list').textContent, /start\.txt.*ticket.*1.*99/);
});

test('route case batch continues after a failed request and can stop queued cases', async () => {
  let failures = 0;
  const f = await fixture({ runStory(input) {
    if (failures > 0) { failures--; throw new Error('场景读取失败'); }
    return caseReport(input);
  } });
  await saveRouteCase(f, 'A'); await saveRouteCase(f, 'B');
  failures = 1; await f.get('case-run-all').click();
  assert.match(f.get('case-progress').textContent, /1 条符合预期，0 条有差异，1 条失败/);
  assert.match(f.get('case-list').textContent, /场景读取失败/);
  const hold = f.defer('run-story'), running = f.get('case-run-all').click(); await hold.entered.promise;
  const count = f.calls.length;
  await f.get('case-stop').click(); hold.result.resolve(caseReport(f.calls.at(-1).value)); await running;
  assert.equal(f.calls.length, count); assert.match(f.get('case-progress').textContent, /1 条未运行/); f.assertSerialized();
});
test('route case batch drops a late result when changing works', async () => {
  const f = await fixture({ runStory: caseReport });
  await saveRouteCase(f, '私有路线');
  const hold = f.defer('run-story'), running = f.get('case-run-all').click(); await hold.entered.promise;
  const queued = f.calls.at(-1).value, changing = f.change('beta'); await settle();
  hold.result.resolve(caseReport(queued)); await Promise.all([running, changing]);
  assert.equal(f.get('case-list').children.length, 0); assert.equal(f.get('case-progress').textContent, '');
  await f.change('alpha'); assert.match(f.get('case-list').textContent, /私有路线/);
  await caseAction(f, 'remove').click(); assert.equal(f.get('case-list').children.length, 0);
});

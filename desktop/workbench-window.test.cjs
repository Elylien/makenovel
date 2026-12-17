'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { EventEmitter } = require('node:events');
const { createRequire } = require('node:module');

function fixture(overrides = {}) {
  const windows = [];
  const handlers = new Map();
  class BrowserWindow extends EventEmitter {
    constructor(options) {
      super(); this.options = options; this.shows = 0; this.focuses = 0; this.restores = 0;
      this.destroyed = false; this.minimized = false;
      this.webContents = new EventEmitter();
      this.webContents.id = windows.length + 1;
      this.webContents.setWindowOpenHandler = handler => { this.popupHandler = handler; };
      this.webContents.send = () => {};
      windows.push(this);
    }
    setMenu(menu) { this.menu = menu; }
    async loadURL(url) { this.url = url; }
    isDestroyed() { return this.destroyed; }
    isMinimized() { return this.minimized; }
    show() { this.shows++; }
    focus() { this.focuses++; }
    restore() { this.restores++; this.minimized = false; }
    close() {
      let prevented = false;
      this.emit('close', { preventDefault() { prevented = true; } });
      if (!prevented) { this.destroyed = true; this.emit('closed'); }
    }
  }
  const electron = {
    BrowserWindow, Menu: { buildFromTemplate: template => template },
    ipcMain: Object.assign(new EventEmitter(), { handle: (name, fn) => handlers.set(name, fn), removeHandler: name => handlers.delete(name) }),
    dialog: { showMessageBox: async () => ({ response: 0 }) },
  };
  const filename = path.join(__dirname, 'workbench.cjs');
  const localRequire = createRequire(filename);
  const sandbox = { module: { exports: {} }, __dirname: overrides.root ?? __dirname, Buffer, TextDecoder, setTimeout, clearTimeout,
    require: name => name === 'electron' ? electron : (overrides.modules?.[name] || localRequire(name)) };
  Object.assign(electron.dialog, overrides.dialog || {});
  vm.runInNewContext(fs.readFileSync(filename, 'utf8'), sandbox, { filename });
  const parent = new BrowserWindow({ title: 'editor' });
  windows.length = 0;
  const options = { parent, origin: 'http://127.0.0.1:3011', authorToolsRoot: '/tools', nodeExecutable: process.execPath, currentGame: 'original' };
  return { openWorkbench: sandbox.module.exports.openWorkbench, hasWorkbenchWrite: sandbox.module.exports.hasWorkbenchWrite, windows, handlers, parent, options, ipc: electron.ipcMain };
}

test('workbench is a top-level taskbar window and explicitly focuses when ready', () => {
  const { openWorkbench, windows, options } = fixture();
  const win = openWorkbench(options);
  assert.equal(windows.length, 1);
  assert.equal(Object.hasOwn(win.options, 'parent'), false);
  assert.equal(win.options.skipTaskbar, false);
  assert.equal(win.options.show, false);
  assert.equal(win.options.webPreferences.sandbox, true);
  win.emit('ready-to-show');
  assert.equal(win.shows, 1); assert.equal(win.focuses, 1);
});

test('the workbench loads exactly its allowed URL under a relocated directory with literal escapes', async () => {
  const root = path.join(__dirname, '作品 #100% %20');
  const { openWorkbench, handlers, options } = fixture({ root });
  const win = openWorkbench(options);
  assert.equal(require('node:url').fileURLToPath(win.url), path.join(root, 'workbench.html'));
  const { event, invoke } = invocation(win, handlers);
  assert.equal((await invoke(event, { action: 'init' })).ok, true);
  for (const altered of [win.url.replace('%25', '%'), win.url + '#fragment', win.url + '?from=other']) {
    event.senderFrame.url = altered;
    await assert.rejects(invoke(event, { action: 'init' }), /不允许/);
  }
});

test('reopening restores the same workbench without creating another proposal session', () => {
  const { openWorkbench, windows, handlers, options } = fixture();
  const first = openWorkbench(options);
  first.minimized = true;
  const second = openWorkbench({ ...options, currentGame: 'another-game' });
  assert.equal(second, first);
  assert.equal(windows.length, 1); assert.equal(handlers.size, 1);
  assert.equal(first.restores, 1); assert.equal(first.shows, 1); assert.equal(first.focuses, 1);
});

test('closing removes its IPC handler and allows a fresh tool window next time', () => {
  const { openWorkbench, windows, handlers, options } = fixture();
  const first = openWorkbench(options);
  first.close();
  assert.equal(handlers.size, 0);
  const second = openWorkbench(options);
  assert.notEqual(second, first);
  assert.equal(windows.length, 2); assert.equal(handlers.size, 1);
});

test('story find opens at startup and focuses the existing workbench on subsequent requests', async () => {
  const { openWorkbench, handlers, options, windows } = fixture();
  const win = openWorkbench({ ...options, assetTarget: 'game/figure/old.png' });
  openWorkbench({ ...options, openSearch: true });
  const { invoke, event } = invocation(win, handlers);
  const initial = (await invoke(event, { action: 'init' })).result;
  assert.equal(initial.openSearch, true);
  assert.equal(initial.assetTarget, undefined);
  const sent = [];
  win.webContents.send = channel => sent.push(channel);
  openWorkbench({ ...options, openSearch: true });
  win.menu.flatMap(group => group.submenu).find(item => item.accelerator === 'CmdOrCtrl+Shift+F').click();
  assert.deepEqual(sent, ['makenovel-workbench-search', 'makenovel-workbench-search']);
  assert.equal(windows.length, 1);
});

test('tool editing roles target its own menu and returning to the editor is explicit', () => {
  const { openWorkbench, parent, options } = fixture();
  const win = openWorkbench(options);
  const roles = win.menu.flatMap(group => group.submenu).map(item => item.role).filter(Boolean);
  assert.ok(roles.includes('selectAll')); assert.ok(roles.includes('paste')); assert.ok(roles.includes('close')); assert.ok(roles.includes('quit'));
  parent.minimized = true;
  const returnItem = win.menu.find(group => group.label === '窗口').submenu[0];
  assert.equal(returnItem.accelerator, 'F7'); returnItem.click();
  assert.equal(parent.restores, 1); assert.equal(parent.shows, 1); assert.equal(parent.focuses, 1);
  assert.equal(win.destroyed, false);
});

test('context discard is accepted during a native import dialog and rejects its late selection', async () => {
  let choose; let reads = 0;
  const { openWorkbench, handlers, options } = fixture({
    dialog: { showOpenDialog: () => new Promise(resolve => { choose = resolve; }) },
    modules: { 'node:fs/promises': { stat: async () => { reads++; throw new Error('should not read'); } } },
  });
  const win = openWorkbench(options);
  const frame = { url: win.url };
  win.webContents.mainFrame = frame;
  const event = { sender: win.webContents, senderFrame: frame };
  const invoke = [...handlers.values()][0];
  const importing = invoke(event, { action: 'import' });
  const discard = await invoke(event, { action: 'discard' });
  assert.equal(discard.ok, true); assert.equal(discard.result.discarded, true);
  choose({ canceled: false, filePaths: ['unused.json'] });
  const result = await importing;
  assert.equal(result.ok, false); assert.equal(result.error.code, 'WORKBENCH_DISCARDED');
  assert.equal(reads, 0);
});

test('discard cannot bypass workbench IPC sender and frame restrictions', async () => {
  const { openWorkbench, handlers, options } = fixture();
  const win = openWorkbench(options);
  const frame = { url: win.url };
  win.webContents.mainFrame = frame;
  const invoke = [...handlers.values()][0];
  await assert.rejects(invoke({ sender: {}, senderFrame: frame }, { action: 'discard' }), /不允许/);
  await assert.rejects(invoke({ sender: win.webContents, senderFrame: { ...frame } }, { action: 'discard' }), /不允许/);
});

function invocation(win, handlers) {
  const frame = { url: win.url };
  win.webContents.mainFrame = frame;
  return { event: { sender: win.webContents, senderFrame: frame }, invoke: [...handlers.values()].at(-1) };
}

test('focus-only IPC restores the editor and rejects foreign frames and a closed workbench', async () => {
  const { openWorkbench, handlers, parent, options } = fixture();
  const win = openWorkbench(options), { event, invoke } = invocation(win, handlers);
  parent.minimized = true;
  const result = await invoke(event, { action: 'return-editor' });
  assert.equal(result.ok, true); assert.equal(result.result.focused, true);
  assert.equal(parent.restores, 1); assert.equal(parent.focuses, 1); assert.equal(win.destroyed, false);
  await assert.rejects(invoke({ ...event, sender: {} }, { action: 'return-editor' }), /不允许/);
  await assert.rejects(invoke({ ...event, senderFrame: { ...event.senderFrame } }, { action: 'return-editor' }), /不允许/);
  win.close(); openWorkbench(options);
  await assert.rejects(invoke(event, { action: 'return-editor' }), /不允许/);
  assert.equal(parent.focuses, 1);
});

test('return-to-editor fails explicitly if the editor has closed without closing the workbench', async () => {
  const { openWorkbench, handlers, parent, options } = fixture();
  const win = openWorkbench(options), { event, invoke } = invocation(win, handlers);
  parent.destroyed = true;
  const result = await invoke(event, { action: 'return-editor' });
  assert.equal(result.ok, false); assert.equal(result.error.code, 'EDITOR_UNAVAILABLE');
  assert.equal(win.destroyed, false); assert.equal(parent.focuses, 0);
});

test('return button and F7 cannot interrupt an unresolved commit confirmation', async () => {
  let decide;
  const { openWorkbench, handlers, parent, options } = fixture({ dialog: { showMessageBox: () => new Promise(resolve => { decide = resolve; }) } });
  const win = openWorkbench(options), { event, invoke } = invocation(win, handlers);
  const committing = invoke(event, { action: 'commit' });
  const navigation = await invoke(event, { action: 'return-editor' });
  assert.equal(navigation.ok, false); assert.equal(navigation.error.code, 'WORKBENCH_BUSY');
  win.menu.find(group => group.label === '窗口').submenu[0].click();
  win.close();
  assert.equal(parent.focuses, 0); assert.equal(win.destroyed, false);
  decide({ response: 0 });
  assert.equal((await committing).result, null);
  assert.equal((await invoke(event, { action: 'return-editor' })).result.focused, true);
});

test('different editor owners have independent workbenches and pinned project contexts', async () => {
  const { openWorkbench, parent, handlers, options } = fixture();
  const other = Object.assign(Object.create(Object.getPrototypeOf(parent)), { destroyed: false, minimized: false, focuses: 0, shows: 0, restores: 0 });
  const a = openWorkbench(options), b = openWorkbench({ ...options, parent: other, currentGame: 'second' });
  assert.notEqual(a, b); assert.equal(handlers.size, 2);
  const ia = invocation(a, new Map([...handlers].slice(0, 1))), ib = invocation(b, handlers);
  assert.equal((await ia.invoke(ia.event, { action: 'init' })).result.pinnedGame, 'original');
  assert.equal((await ib.invoke(ib.event, { action: 'init' })).result.pinnedGame, 'second');
  await ia.invoke(ia.event, { action: 'return-editor' });
  assert.equal(parent.focuses, 1); assert.equal(other.focuses, 0);
  a.close(); assert.equal(b.destroyed, false); assert.equal(handlers.size, 1);
});

test('host rejects cross-project reads and imported proposals before dispatching to author tools', async () => {
  const bytes = Buffer.from(JSON.stringify({ gameName: 'foreign', kind: 'makenovel-author-proposal' }));
  const { openWorkbench, handlers, options } = fixture({
    dialog: { showOpenDialog: async () => ({ canceled: false, filePaths: ['proposal.json'] }) },
    modules: { 'node:fs/promises': { stat: async () => ({ isFile: () => true, size: bytes.length }), readFile: async () => bytes } },
  });
  const win = openWorkbench(options), { invoke, event } = invocation(win, handlers);
  for (const action of ['source', 'scenes', 'inspect', 'search-story', 'asset-references', 'asset-catalog', 'asset-preview', 'run-story', 'propose', 'import', 'replace-preview', 'replace-history', 'replace-apply', 'replace-undo']) {
    const result = await invoke(event, { action, value: { gameName: 'foreign' } });
    assert.equal(result.ok, false); assert.equal(result.error.code, 'WORKBENCH_PROJECT_MISMATCH', action);
  }
  for (const action of ['replace-prepare', 'replace-write']) {
    const result = await invoke(event, { action, value: { gameName: options.currentGame, text: 'unreviewed' } });
    assert.equal(result.ok, false); assert.match(result.error.message, /未知创作工具操作/);
  }
});

test('asset reports export the reviewed blockers with a native path and exclusive create, and expire on cancel', async () => {
  const { WorkbenchSession } = require('./workbench-session.cjs');
  const report = { planHash: 'chosen', canCommit: false, blockers: ['引用已更改'], diffs: [{ before: '原', after: '新' }] };
  class Session extends WorkbenchSession {
    constructor() { super(async () => report); }
  }
  let dialogs = 0;
  const writes = [];
  const host = fixture({
    dialog: { showSaveDialog: async () => ({ canceled: ++dialogs === 1, filePath: 'review.json' }) },
    modules: { './workbench-session.cjs': { WorkbenchSession: Session },
      'node:fs/promises': { writeFile: async (file, content, options) => {
        writes.push({ file, content, flag: options.flag });
        if (writes.length > 1) throw Object.assign(new Error('exists'), { code:'EEXIST' });
      } } },
  });
  const win = host.openWorkbench(host.options), { event, invoke } = invocation(win, host.handlers);
  const save = (planHash = report.planHash) => invoke(event, { action:'asset-export', value: { planHash, path:'ignore.json', blockers:[] } });
  assert.equal((await save()).ok, false);
  await invoke(event, { action:'asset-preview', value: { gameName:'original', operation:'move-folder', path:'game/figure/old', destination:'game/figure/new' } });
  assert.equal((await save('stale')).ok, false);
  assert.equal((await save()).result, null);
  assert.equal(writes.length, 0);
  assert.equal((await save()).result.saved, true);
  assert.deepEqual(writes, [{ file:'review.json', content:JSON.stringify(report, null, 2)+'\n', flag:'wx' }]);
  assert.match((await save()).error.message, /文件已存在/);
  await invoke(event, { action:'asset-cancel' });
  assert.equal((await save()).ok, false);
  assert.equal(dialogs, 3);
});

test('replacement uses the file chosen by the native dialog and retains its previewed bytes for confirmation', async () => {
  const { WorkbenchSession } = require('./workbench-session.cjs');
  const seen = [];
  class Session extends WorkbenchSession {
    constructor() {
      super(async (action, input) => {
        seen.push({ action, input });
        return { canCommit: true, planHash: 'chosen', committed: action === 'asset-commit', path: input.path, operation: input.operation };
      });
    }
  }
  let bytes = Buffer.from('first version');
  const host = fixture({
    dialog: { showOpenDialog: async () => ({ canceled: false, filePaths: ['chosen.png'] }), showMessageBox: async () => ({ response: 1 }) },
    modules: { './workbench-session.cjs': { WorkbenchSession: Session },
      'node:fs/promises': { open: async () => ({ stat: async () => ({ isFile: () => true, size: bytes.length }), readFile: async () => bytes, close: async () => {} }) } },
  });
  const win = host.openWorkbench(host.options), { event, invoke } = invocation(win, host.handlers);
  const selected = { gameName: 'original', path: 'game/background/bg.png', operation: 'replace', expectedWorkspaceId: 'w' };
  const preview = await invoke(event, { action: 'asset-preview', value: { ...selected, contentBase64: 'renderer-data' } });
  assert.equal(preview.result.replacementName, 'chosen.png');
  const first = bytes.toString('base64'); bytes = Buffer.from('rewritten after preview');
  const result = await invoke(event, { action: 'asset-commit', value: { planHash: 'chosen', ...selected, path: 'other.png', contentBase64: 'new-data' } });
  assert.equal(result.result.committed, true);
  assert.equal(seen[0].input.contentBase64, first); assert.equal(seen[1].input.contentBase64, first);
  assert.equal(seen[1].input.path, selected.path); assert.equal(seen[1].input.expectedPlanHash, 'chosen');
});

test('asset moves verify the owning editor twice and never accept new paths from the commit message', async () => {
  const { WorkbenchSession } = require('./workbench-session.cjs');
  const seen = [], prompts = [], changes = [], states = [false, true, false, true, true];
  const path = 'game/figure/old.png', destination = 'game/figure/new.png';
  class Session extends WorkbenchSession {
    constructor() {
      super(async (action, input) => {
        seen.push(input);
        return { canCommit: true, planHash: 'chosen', committed: action === 'asset-commit', path, operation: input.operation,
          destination, files: [{ path: 'game/scene/start.txt' }] };
      });
    }
  }
  const host = fixture({
    dialog: { showMessageBox: async (_, prompt) => { prompts.push(prompt); return { response: 1 }; } },
    modules: { './workbench-session.cjs': { WorkbenchSession: Session } },
  });
  const win = host.openWorkbench(host.options), { event, invoke } = invocation(win, host.handlers);
  const editor = host.parent.webContents;
  editor.mainFrame = {};
  editor.send = (channel, payload) => {
    if (channel === 'makenovel-asset-changed') return changes.push(payload);
    const response = 'makenovel-asset-write-state', own = { sender: editor, senderFrame: editor.mainFrame };
    host.ipc.emit(response, event, payload, true);
    host.ipc.emit(response, { ...own, senderFrame: {} }, payload, true);
    host.ipc.emit(response, own, 'stale', true);
    host.ipc.emit(response, own, payload, states.shift());
  };
  await invoke(event, { action: 'asset-preview', value: { gameName: 'original', path, destination, operation: 'move' } });
  const submit = () => invoke(event, { action: 'asset-commit', value: { planHash: 'chosen', destination: 'game/figure/other.png' } });
  assert.equal((await submit()).error.code, 'EDITOR_PENDING');
  assert.equal(prompts.length, 0);
  assert.equal((await submit()).error.code, 'EDITOR_PENDING');
  assert.equal(prompts[0].defaultId, 0);
  assert.ok(prompts[0].detail.includes(destination));
  assert.equal(seen.length, 1);
  assert.equal((await submit()).result.committed, true);
  assert.equal(seen[1].destination, destination);
  assert.equal(changes[0].destination, destination);
  assert.equal(changes[0].files[0], 'game/scene/start.txt');
  assert.equal(host.ipc.listenerCount('makenovel-asset-write-state'), 0);
});

test('return-to-editor never cancels an active write and becomes available after it resolves', async () => {
  let finish, entered;
  const started = new Promise(resolve => { entered = resolve; });
  class Session {
    constructor() { this.epoch = 0; }
    assertCurrent() {}
    perform(action) {
      assert.equal(action, 'commit'); entered();
      return new Promise(resolve => { finish = resolve; });
    }
  }
  const { openWorkbench, handlers, parent, options, hasWorkbenchWrite } = fixture({
    dialog: { showMessageBox: async () => ({ response: 1 }) },
    modules: { './workbench-session.cjs': { WorkbenchSession: Session } },
  });
  const win = openWorkbench(options), { event, invoke } = invocation(win, handlers);
  const committing = invoke(event, { action: 'commit' }); await started;
  assert.equal(hasWorkbenchWrite(), true);
  const navigation = await invoke(event, { action: 'return-editor' });
  assert.equal(navigation.ok, false); assert.equal(navigation.error.code, 'WORKBENCH_BUSY');
  win.menu.find(group => group.label === '窗口').submenu[0].click();
  win.close(); assert.equal(win.destroyed, false); assert.equal(parent.focuses, 0);
  finish({ committed: true }); assert.equal((await committing).result.committed, true);
  assert.equal(hasWorkbenchWrite(), false);
  assert.equal((await invoke(event, { action: 'return-editor' })).result.focused, true);
});

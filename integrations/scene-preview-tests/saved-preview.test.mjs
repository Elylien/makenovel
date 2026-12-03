import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const load = name => import(pathToFileURL(path.join(process.env.SCENE_PREVIEW_TEST_BUNDLE, `${name}.mjs`)));
const { SceneDocument } = await load('document');
const { createSavedPreviewController, savedPreviewTarget } = await load('preview');
const original = '\uFEFF; 原注释\r\nsay:原文; @makenovel-node sample\r\nsay:下一句; @makenovel-node next\r\n';
const revision = text => createHash('sha256').update(text).digest('hex');
const snapshot = text => ({ text, revision: revision(text) });
const flush = async () => { await Promise.resolve(); await Promise.resolve(); };
async function harness({ live = false, load = true } = {}) {
  let disk = original;
  const writes = [], sent = [];
  const control = { live, active: true, gate: true, line: 2, paths: [], connected: true };
  const transport = { read: async () => snapshot(disk), save: async text => { writes.push(text); disk = text; return snapshot(text); } };
  const document = new SceneDocument(transport, { read: () => null, write() {}, clear() {} }, '甲');
  if (load) await document.load();
  const controller = createSavedPreviewController({ document, getLine: () => control.line, isActive: () => control.active,
    isLiveEnabled: () => control.live, canPreview: () => control.gate && document.canPreview(), pendingPaths: () => control.paths,
    send: target => { if (!control.connected) return false; sent.push(target); return true; } });
  return { document, controller, transport, control, writes, sent, disk: () => disk };
}

test('manual preview saves actual source once and sends only the acknowledged physical line', async () => {
  const h = await harness({ live: true });
  const text = original.replace('原文', '中文改稿'); h.document.edit(text);
  assert.equal(await h.controller.saveAndPreview(), true); await flush();
  assert.deepEqual(h.writes, [text]); assert.equal(h.sent.length, 1);
  assert.equal(h.sent[0].lineNumber, 2); assert.match(h.sent[0].lineCommandString, /中文改稿/);
  assert.equal(h.document.getSnapshot().status, 'saved'); assert.equal(h.disk(), text); h.controller.dispose();
});

test('already saved content can be previewed without rewriting the file', async () => {
  const h = await harness(); assert.equal(await h.controller.saveAndPreview(), true);
  assert.equal(h.writes.length, 0); assert.equal(h.sent.length, 1); h.controller.dispose();
});

test('IME composition, loading, invalid script and conflict never save or preview', async () => {
  const h = await harness(); h.document.setComposing(true);
  assert.equal(await h.controller.saveAndPreview(), false); h.document.setComposing(false);
  h.document.edit('choose:;'); assert.equal(await h.controller.saveAndPreview(), false);
  assert.equal(h.writes.length, 0); assert.equal(h.sent.length, 0); h.controller.dispose();
  const loading = await harness({ load: false }); assert.equal(await loading.controller.saveAndPreview(), false); loading.controller.dispose();
  const conflict = await harness(); conflict.document.edit(original.replace('原文', '本地稿'));
  conflict.transport.read = async () => snapshot(original.replace('原文', '外部稿')); await conflict.document.load();
  assert.equal(conflict.document.getSnapshot().status, 'conflict');
  assert.equal(await conflict.controller.saveAndPreview(), false); assert.equal(conflict.sent.length, 0); conflict.controller.dispose();
});

test('save transport failure preserves dirty text and never sends a preview', async () => {
  const h = await harness(); const text = original.replace('原文', '保留草稿'); h.document.edit(text);
  h.transport.save = async () => { throw new Error('disk unavailable'); };
  assert.equal(await h.controller.saveAndPreview(), false); assert.equal(h.sent.length, 0);
  assert.equal(h.document.getSnapshot().text, text); assert.equal(h.disk(), original); h.controller.dispose();
});

test('typing while save awaits acknowledgement remains dirty and is never previewed', async () => {
  const h = await harness({ live: true }); const submitted = original.replace('原文', '已提交'); h.document.edit(submitted);
  let finish; h.transport.save = () => new Promise(resolve => { finish = resolve; });
  const pending = h.controller.saveAndPreview(); h.document.edit(original.replace('原文', '更晚输入'));
  finish(snapshot(submitted)); assert.equal(await pending, false); await flush();
  assert.equal(h.document.getSnapshot().status, 'dirty'); assert.equal(h.sent.length, 0); h.controller.dispose();
});

test('disposing or switching active work during a save cancels the later preview', async () => {
  for (const dispose of [true, false]) {
    const h = await harness(); const text = original.replace('原文', '保存'); h.document.edit(text);
    let finish; h.transport.save = () => new Promise(resolve => { finish = resolve; });
    const pending = h.controller.saveAndPreview();
    if (dispose) h.controller.dispose(); else h.control.active = false;
    finish(snapshot(text)); assert.equal(await pending, false); assert.equal(h.sent.length, 0); h.controller.dispose();
  }
});

test('another dirty scene or open local panel blocks preview after a successful save', async () => {
  const h = await harness(); h.document.edit(original.replace('原文', '仅保存')); h.control.gate = false;
  h.control.paths = ['games/甲/game/scene/另一幕.txt'];
  assert.equal(await h.controller.saveAndPreview(), false); assert.equal(h.document.getSnapshot().status, 'saved');
  assert.equal(h.sent.length, 0); assert.match(h.document.getSnapshot().message, /另一幕/); h.controller.dispose();
});

test('disconnected preview reports saved source without claiming the preview was sent', async () => {
  const h = await harness(); h.control.connected = false; h.document.edit(original.replace('原文', '已保存'));
  assert.equal(await h.controller.saveAndPreview(), false); assert.equal(h.document.getSnapshot().status, 'saved');
  assert.match(h.document.getSnapshot().message, /未发送/); assert.equal(h.sent.length, 0); h.controller.dispose();
});

test('live mode synchronizes once after successful save, never initial load or focus reload', async () => {
  const h = await harness({ live: true, load: false }); await h.document.load(); await flush(); assert.equal(h.sent.length, 0);
  h.document.edit(original.replace('原文', '自动预览')); await h.document.save(); await flush(); assert.equal(h.sent.length, 1);
  await h.document.load(); h.document.reportMessage('UI render'); await h.document.save(); await flush(); assert.equal(h.sent.length, 1);
  h.controller.dispose();
});

test('live mode off keeps normal saves silent but explicit save-and-preview remains available', async () => {
  const h = await harness(); h.document.edit(original.replace('原文', '普通保存')); await h.document.save(); await flush();
  assert.equal(h.sent.length, 0); assert.equal(await h.controller.saveAndPreview(), true); assert.equal(h.sent.length, 1); h.controller.dispose();
});

test('live preview uses the same project barrier and never sends after disposal', async () => {
  const h = await harness({ live: true }); h.control.gate = false; h.control.paths = ['其他草稿'];
  h.document.edit(original.replace('原文', '屏障')); await h.document.save(); await flush(); assert.equal(h.sent.length, 0);
  h.controller.dispose(); h.control.gate = true; h.document.edit(original.replace('原文', '退出后')); await h.document.save(); await flush();
  assert.equal(h.sent.length, 0);
});

test('duplicate manual requests do not race a pending save or double-send', async () => {
  const h = await harness(); const text = original.replace('原文', '一次'); h.document.edit(text);
  let finish; h.transport.save = () => new Promise(resolve => { finish = resolve; });
  const first = h.controller.saveAndPreview(); assert.equal(await h.controller.saveAndPreview(), false);
  finish(snapshot(text)); assert.equal(await first, true); assert.equal(h.sent.length, 1); h.controller.dispose();
});

test('physical target resolves multiline sentences and retains BOM/CRLF source bytes', () => {
  const text = '\uFEFF; 标头\r\nsay:第一行\\\r\n第二行; @makenovel-node long\r\nsay:末句;\r\n';
  assert.deepEqual(savedPreviewTarget(text, 2), { lineNumber: 3, lineCommandString: 'say:第一行\\\r\n第二行; @makenovel-node long\r' });
  assert.equal(savedPreviewTarget(text, 3).lineNumber, 3);
  assert.equal(savedPreviewTarget(text, -1).lineNumber, 1);
  assert.equal(text.charCodeAt(0), 0xfeff);
});

const { useSavedScenePreview } = await load('hook');
class PreviewHooks {
  slots=[]; index=0; pending=[];
  ref(value) { const i=this.index++; return this.slots[i]??(this.slots[i]={current:value}); }
  same(a,b) { return a&&b&&a.length===b.length&&a.every((value,i)=>value===b[i]); }
  memo(fn,deps) { const i=this.index++; if(!this.same(this.slots[i]?.deps,deps))this.slots[i]={deps,value:fn}; return this.slots[i].value; }
  effect(fn,deps) { const i=this.index++; if(!this.same(this.slots[i]?.deps,deps)){ const old=this.slots[i],next={deps};this.slots[i]=next;this.pending.push(()=>{old?.cleanup?.();next.cleanup=fn();}); } }
  render(document,path,getLine=()=>2) { this.index=0;globalThis.__previewHooks=this;return useSavedScenePreview(document,path,getLine); }
  commit() { for(const fn of this.pending.splice(0))fn(); }
  unmount() { for(const slot of this.slots)slot?.cleanup?.(); }
}

test('production preview hook keeps one subscription across rerenders and uses the latest cursor', async () => {
  const h=await harness();h.controller.dispose();const hooks=new PreviewHooks(),sent=[];
  globalThis.__previewState={subPage:h.document.gameName,isEnableLivePreview:true};globalThis.__previewSend=x=>{sent.push(x);return true;};
  hooks.render(h.document,'games/甲/game/scene/start.txt',()=>1);hooks.commit();
  const save=hooks.render(h.document,'games/甲/game/scene/start.txt',()=>2);hooks.commit();
  h.document.edit(original.replace('原文','钩子'));await save();await flush();
  assert.equal(sent.length,1);assert.equal(sent[0].lineNumber,2);assert.equal(sent[0].scenePath,'games/甲/game/scene/start.txt');
  hooks.unmount();h.document.edit(original.replace('原文','离开后'));await h.document.save();await flush();assert.equal(sent.length,1);
});

test('production preview hook cancels a pending old-scene save before its effect cleanup runs', async () => {
  const h=await harness();h.controller.dispose();const hooks=new PreviewHooks(),sent=[];
  globalThis.__previewState={subPage:h.document.gameName,isEnableLivePreview:false};globalThis.__previewSend=x=>{sent.push(x);return true;};
  const save=hooks.render(h.document,'games/甲/game/scene/start.txt');hooks.commit();
  const text=original.replace('原文','旧场景保存');h.document.edit(text);
  let finish;h.transport.save=()=>new Promise(resolve=>{finish=resolve;});const pending=save();
  hooks.render(h.document,'games/甲/game/scene/other.txt');
  finish(snapshot(text));assert.equal(await pending,false);assert.equal(sent.length,0);
  hooks.commit();hooks.unmount();
});

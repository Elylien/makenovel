import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const same=(a,b)=>a&&b&&a.length===b.length&&a.every((v,i)=>Object.is(v,b[i]));
class Hooks {
  slots=[];index=0;pending=[];
  state(initial){const i=this.index++;if(!(i in this.slots))this.slots[i]=typeof initial==='function'?initial():initial;
    return[this.slots[i],v=>{this.slots[i]=typeof v==='function'?v(this.slots[i]):v;}];}
  ref(value){const i=this.index++;return this.slots[i]??(this.slots[i]={current:value});}
  memo(callback,deps){const i=this.index++;if(!same(this.slots[i]?.deps,deps))this.slots[i]={deps,value:callback()};return this.slots[i].value;}
  effect(callback,deps){const i=this.index++;if(same(this.slots[i]?.deps,deps))return;const previous=this.slots[i];
    const slot=this.slots[i]={deps,effect:true};this.pending.push(()=>{previous?.cleanup?.();slot.cleanup=callback();});}
  render(fn){this.index=0;globalThis.__favoriteHooks=this;const value=fn();for(const f of this.pending.splice(0))f();return value;}
  unmount(){for(const slot of this.slots)if(slot?.effect)slot.cleanup?.();}
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return{promise,resolve,reject};};
function find(node,predicate){if(Array.isArray(node)){for(const child of node){const n=find(child,predicate);if(n)return n;}return;}
  if(!node||typeof node!=='object')return;if(predicate(node))return node;return find(node.props?.children,predicate);}
function all(node,predicate,result=[]){if(Array.isArray(node)){node.forEach(n=>all(n,predicate,result));return result;}
  if(!node||typeof node!=='object')return result;if(predicate(node))result.push(node);all(node.props?.children,predicate,result);return result;}
const text=node=>Array.isArray(node)?node.map(text).join(''):node&&typeof node==='object'?text(node.props?.children):node==null||typeof node==='boolean'?'':String(node);
const button=(tree,label)=>find(tree,n=>n.type==='button'&&text(n)===label);
const entry=(id,extra={})=>({id,speaker:'林',text:'雨后的街角',voice:'',sceneName:'start.txt',createdAt:'2026-10-27T00:00:00.000Z',...extra});
const state={GUI:{showBacklog:true,showTitle:false,showMenuPanel:false,showFlowchart:false,showGlobalDialog:false},userData:{optionData:{volumeMain:80,vocalVolume:50,language:0}}};
function setup(initial=[]){const listeners=new Set(),statusListeners=new Set(),visualListeners=new Set();let stored=initial;
  const s={state:structuredClone(state),epoch:1,preview:false,writes:0,jumps:0,errors:[],actions:[],dialog:null,
    WebGAL:{gameKey:'namespace',backlogManager:{getBacklog:()=>[]},sceneManager:{sceneData:{currentScene:{}},session:1,getSessionEpoch(){return this.session;},lockSceneWrite:false},gameplay:{performController:{unmountPerform(){}}},flowchartManager:{clearProgress:async()=>{s.writes++;}}},
    dispatch(action){s.actions.push(action);},load:async()=>stored,add:async item=>{stored=[...stored,entry(item.id)];listeners.forEach(f=>f());return stored;},
    remove:async id=>{stored=stored.filter(e=>e.id!==id);listeners.forEach(f=>f());return stored;},clear:async()=>{stored=[];listeners.forEach(f=>f());return stored;},
    verifyVoice:async entry=>`blob:${entry.id}`,
    subscribeFavorites(f){listeners.add(f);return()=>listeners.delete(f);},subscribeStatus(f){statusListeners.add(f);return()=>statusListeners.delete(f);},
    subscribeVisual(f){visualListeners.add(f);return()=>visualListeners.delete(f);},
    publish(){statusListeners.forEach(f=>f());},publishVisual(){visualListeners.forEach(f=>f());},listeners,statusListeners,visualListeners};
  globalThis.__favoriteUI=s;return s;
}
setup();
const load=name=>import(pathToFileURL(path.join(process.env.FAVORITES_UI_BUNDLE,`${name}.mjs`)));
const {FavoriteVoicePlayer}=await load('voice');
const {useFavorites}=await load('hook');
const {Favorites,selectFavorites}=await load('panel');
const {Backlog,historyResults}=await load('backlog');
const {System}=await load('system');

// Bundles retain WebGAL's singleton reference, exactly like a live page. New
// fixtures refresh its fields rather than replacing that identity.
const bundledWebGAL=globalThis.__favoriteUI.WebGAL;
function fixture(initial=[]){const s=setup(initial);Object.assign(bundledWebGAL,s.WebGAL);s.WebGAL=bundledWebGAL;return s;}

class Audio {
  constructor(src=''){this.src=src;this.paused=true;this.muted=false;this.playCalls=0;this.pauseCalls=0;this.onended=null;this.onerror=null;this.currentTime=2;this.volume=1;}
  play(){this.playCalls++;this.paused=false;return this.promise??Promise.resolve();}
  pause(){this.pauseCalls++;this.paused=true;}
  removeAttribute(){this.src='';}
  load(){}
}
function voiceFixture(){const voice=new Audio('game/vocal/current.wav');voice.paused=false;const audios=[],events=[],released=[];let context='one',current=voice;
  const player=new FavoriteVoicePlayer({createAudio:url=>{const a=new Audio(url);audios.push(a);return a;},currentVoice:()=>current,
    releaseAudioUrl:url=>released.push(url),volume:()=>.4,context:()=>context,onState:(...args)=>events.push(args)});
  return{player,voice,audios,events,released,setContext:value=>{context=value;},setCurrent:value=>{current=value;}};}

test('audition only mutes original voice, preserving its play state and clock',async()=>{const h=voiceFixture();await h.player.play('one','game/vocal/one.wav');
  assert.equal(h.voice.muted,true);assert.equal(h.voice.paused,false);assert.equal(h.voice.currentTime,2);assert.equal(h.audios[0].volume,.4);
  h.player.stop();await tick();assert.equal(h.audios[0].paused,true);assert.equal(h.voice.muted,false);assert.equal(h.voice.playCalls,0);assert.equal(h.voice.pauseCalls,0);assert.deepEqual(h.released,['game/vocal/one.wav']);});
test('switching favorites keeps original voice muted until explicit stop',async()=>{const h=voiceFixture();await h.player.play('one','one');await h.player.play('two','two');
  assert.equal(h.audios[0].paused,true);assert.equal(h.voice.muted,true);h.player.stop();assert.equal(h.voice.muted,false);assert.equal(h.voice.playCalls,0);});
test('late rejection from cancelled audio cannot stop a newer favorite',async()=>{const h=voiceFixture();const d=deferred();
  h.player.env.createAudio=url=>{const a=new Audio(url);if(!h.audios.length)a.promise=d.promise;h.audios.push(a);return a;};
  const first=h.player.play('one','one');await h.player.play('two','two');d.reject(Error('late'));await first;
  assert.equal(h.audios[1].paused,false);assert.deepEqual(h.events.at(-1),['two','']);h.player.dispose();});
test('decode failure stops audition, restores mute, and reports the audio failure',async()=>{const h=voiceFixture();await h.player.play('one','bad');h.audios[0].onerror();
  assert.equal(h.audios[0].paused,true);assert.equal(h.voice.muted,false);assert.equal(h.voice.playCalls,0);assert.match(h.events.at(-1)[1],/语音无法播放/);});
test('normal audio end releases element and restores original mute value',async()=>{const h=voiceFixture();h.voice.muted=true;await h.player.play('one','one');h.audios[0].onended();
  assert.equal(h.audios[0].src,'');assert.equal(h.voice.muted,true);assert.equal(h.voice.playCalls,0);assert.deepEqual(h.events.at(-1),['','']);});
test('session change and disposal releases only owned media and mute',async()=>{const h=voiceFixture();await h.player.play('one','one');h.setContext('two');h.player.dispose();
  assert.equal(h.audios[0].paused,true);assert.equal(h.voice.muted,false);assert.equal(h.voice.playCalls,0);h.player.stop();assert.equal(h.released.length,1);});
test('same DOM element with changed src never gets a play or pause call',async()=>{const h=voiceFixture();await h.player.play('one','one');h.voice.src='new.wav';h.player.stop();assert.equal(h.voice.playCalls,0);assert.equal(h.voice.pauseCalls,0);assert.equal(h.voice.muted,false);});
test('replaced current vocal element is untouched during cleanup',async()=>{const h=voiceFixture();await h.player.play('one','one');const current=new Audio('new.wav');h.setCurrent(current);h.player.stop();assert.equal(h.voice.muted,false);assert.equal(current.muted,false);assert.equal(current.playCalls,0);});

test('collection filter and ordering preserve source array',()=>{const items=[entry('b',{createdAt:'2026-10-27T02:00:00.000Z'}),entry('a',{voice:'a.wav',createdAt:'2026-10-27T01:00:00.000Z'})];
  assert.deepEqual(selectFavorites(items,' 林 ',true,false).map(e=>e.id),['a']);assert.deepEqual(selectFavorites(items,'',false,true).map(e=>e.id),['a','b']);assert.equal(items[0].id,'b');});
test('collection hook updates only after durable acknowledgement and locks double click',async()=>{const s=fixture();const d=deferred();let calls=0;s.add=()=>{calls++;return d.promise;};
  const h=new Hooks();const render=()=>h.render(()=>useFavorites(true));render();await tick();const c=render();
  const pending=c.toggle({id:'x'});void c.toggle({id:'x'});assert.equal(calls,1);assert.equal(render().entries.length,0);
  d.resolve([entry('x')]);await pending;assert.equal(render().entries.length,1);assert.match(render().notice,/已收藏/);h.unmount();});
test('a peer notification during a local edit refreshes the open panel after the edit returns', async()=>{
  const s=fixture(), pending=deferred(), h=new Hooks();
  const render=()=>h.render(()=>useFavorites(true));
  render();await tick();
  s.add=()=>pending.promise;
  const edit=render().toggle({id:'mine'});
  s.load=async()=>[entry('mine'),entry('other')];
  s.listeners.forEach(listener=>listener(true));
  pending.resolve([entry('mine')]);
  await edit;await tick();
  assert.deepEqual(render().entries.map(row=>row.id),['mine','other']);
  h.unmount();
});
test('failed writes retain existing favorites with visible error',async()=>{const s=fixture([entry('old')]);s.remove=async()=>{throw Error('quota');};const h=new Hooks();
  const render=()=>h.render(()=>useFavorites(true));render();await tick();await render().remove('old');const next=render();assert.equal(next.entries[0].id,'old');assert.equal(next.error,'quota');h.unmount();});
test('corrupt load is unavailable rather than a successful empty list',async()=>{const s=fixture();s.load=async()=>{throw Error('损坏数据');};const h=new Hooks();const render=()=>h.render(()=>useFavorites(true));
  render();await tick();assert.equal(render().available,false);assert.equal(render().error,'损坏数据');h.unmount();});
test('late load after closing and reopening cannot replace the new collection',async()=>{const s=fixture();const d=deferred();s.load=()=>d.promise;const h=new Hooks();
  h.render(()=>useFavorites(true));h.render(()=>useFavorites(false));s.load=async()=>[entry('new')];h.render(()=>useFavorites(true));await tick();d.resolve([entry('old')]);await tick();
  assert.equal(h.render(()=>useFavorites(true)).entries[0].id,'new');h.unmount();});
test('preview/session invalidation clears displayed entries and suppresses pending add result',async()=>{const s=fixture([entry('old')]);const d=deferred();s.add=()=>d.promise;
  const h=new Hooks(),render=()=>h.render(()=>useFavorites(true));render();await tick();const adding=render().toggle({id:'x'});
  s.preview=true;s.epoch++;s.load=async()=>{throw Error('作者预览隔离');};s.publish();await tick();d.resolve([entry('x')]);await adding;
  const result=render();assert.equal(result.available,false);assert.equal(result.entries.length,0);assert.match(result.error,/预览/);h.unmount();assert.equal(s.listeners.size,0);});

for (const outcome of ['saved', 'at capacity', 'reopened during save']) {
  test(`history does not stay locked after a write across close and reopen (${outcome})`, async () => {
    const s = fixture([entry('old')]);
    const pending = deferred();
    const add = s.add;
    s.add = async item => { await pending.promise; return add(item); };
    const h = new Hooks();
    const render = (open = true) => h.render(() => useFavorites(open));
    render();
    await tick();
    const writing = render().toggle({ id: 'new' });
    assert.equal(render().busy, true);
    render(false);
    if (outcome === 'reopened during save') {
      render();
      await tick();
      assert.equal(render().busy, true);
      assert.equal(await render().remove('old'), false);
    }
    if (outcome === 'at capacity') pending.reject(Object.assign(Error('收藏已满'), { name: 'FavoriteLimitError' }));
    else pending.resolve();
    await writing;
    render();
    await tick();
    const current = render();
    assert.equal(current.busy, false);
    assert.equal(current.loading, false);
    assert.equal(current.available, true);
    assert.deepEqual(current.entries.map(e => e.id), outcome === 'at capacity' ? ['old'] : ['old', 'new']);
    assert.equal(await current.remove('old'), true);
    assert.deepEqual(render().entries.map(e => e.id), outcome === 'at capacity' ? [] : ['new']);
    h.unmount();
  });
}

function historyRows(s, count) {
  const rows = Array.from({ length: count }, (_, id) => ({
    id, currentStageState: { showText: 'line ' + id, showName: '', vocal: '' }, saveScene: { currentSentenceId: id },
  }));
  s.WebGAL.backlogManager.getBacklog = () => rows;
  return rows;
}

test('history search preserves the original index and refuses to jump to a changed row', async () => {
  const s = fixture(), rows = historyRows(s, 58);
  rows[3].currentStageState.showName = '甲';
  rows[15].saveScene.sceneName = 'ChapterA.txt';
  assert.deepEqual(historyResults(rows, ' 甲 ').map(r => r.index), [3]);
  assert.deepEqual(historyResults(rows, 'CHAPTERa').map(r => r.index), [15]);
  assert.deepEqual(historyResults(rows, 'line 5').map(r => r.index), [57,56,55,54,53,52,51,50,5]);
  globalThis.IntersectionObserver = undefined;
  globalThis.document = {};
  const h = new Hooks(), render = () => h.render(Backlog);
  const filter = value => find(render(), n => n.type === 'input').props.onChange({target:{value}});
  render(); await tick();
  assert.equal(all(render(), n => n.type === 'article').length, 20);
  button(render(), '加载更早记录').props.onClick();
  assert.equal(all(render(), n => n.type === 'article').length, 40);
  filter('不存在');
  assert.match(text(render()), /无匹配台词/);
  filter('甲');
  button(render(), '回到此句').props.onClick(); await tick();
  assert.equal(s.jumpIndex, 3);
  const stale = button(render(), '回到此句');
  rows[3] = structuredClone(rows[3]);
  stale.props.onClick(); await tick();
  assert.equal(s.jumps, 1);
  filter('');
  assert.equal(all(render(), n => n.type === 'article').length, 20);
  h.unmount();
});

test('returning from favorites attaches the next page observer to the new history rows', async () => {
  const s = fixture();
  historyRows(s, 45);
  const targets = new Map();
  let generation = 1;
  globalThis.IntersectionObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { targets.set(target.generation, this.callback); this.generation = target.generation; }
    disconnect() { targets.delete(this.generation); }
  };
  globalThis.document = { querySelector: () => ({ generation }) };
  const h = new Hooks(), render = () => h.render(Backlog);
  const count = () => all(render(), row => /^backlog_item_\d+$/.test(row.props.id)).length;
  render(); await tick();
  assert.equal(count(), 20);
  assert.ok(targets.has(1));
  const stale = targets.get(1);
  button(render(), '收藏列表').props.onClick();
  render();
  assert.equal(targets.size, 0);
  generation = 2;
  button(render(), '历史记录').props.onClick();
  render();
  stale([{ intersectionRatio: 1, isIntersecting: true }]);
  assert.equal(count(), 20);
  targets.get(2)([{ intersectionRatio: 0.25, isIntersecting: true }]);
  assert.equal(count(), 40);
  targets.get(2)([{ intersectionRatio: 1, isIntersecting: true }]);
  assert.equal(count(), 45);
  h.unmount();
  assert.equal(targets.size, 0);
});

test('writing a favorite keeps the eventual capacity action reachable while still allowing close', async () => {
  const s = fixture();
  historyRows(s, 1);
  const pending = deferred();
  s.add = () => pending.promise;
  globalThis.IntersectionObserver = class { observe() {} disconnect() {} };
  globalThis.document = { querySelector: () => null };
  const h = new Hooks(), render = () => h.render(Backlog);
  render(); await tick();
  button(render(), '收藏').props.onClick({ stopPropagation() {} });
  assert.equal(button(render(), '收藏列表').props.disabled, true);
  assert.equal(find(render(), item => item.props['aria-label'] === '关闭回想').props.disabled, false);
  pending.reject(Object.assign(Error('收藏已满'), { name: 'FavoriteLimitError' }));
  await tick();
  assert.equal(button(render(), '收藏列表').props.disabled, false);
  assert.ok(button(render(), '整理收藏'));
  h.unmount();
});

function panelFixture(controller){const s=fixture();const handlers=new Map(),windowHandlers=new Map(),audios=[],released=[];const vocal=new Audio('current.wav');vocal.paused=false;
  globalThis.Audio=class extends Audio {constructor(url){super(url);audios.push(this);}};
  globalThis.URL.revokeObjectURL=url=>released.push(url);
  globalThis.window={addEventListener:(name,fn)=>windowHandlers.set(name,fn),removeEventListener:name=>windowHandlers.delete(name)};
  globalThis.document={hidden:false,getElementById:()=>vocal,querySelectorAll:()=>[],addEventListener:(name,fn)=>handlers.set(name,fn),removeEventListener:name=>handlers.delete(name)};
  const h=new Hooks();const render=(active=true)=>h.render(()=>Favorites({controller,active}));return{s,h,render,handlers,windowHandlers,audios,released,vocal};}
const controller=(entries=[])=>({entries,loading:false,busy:false,error:'',notice:'',available:true,refresh:async()=>{},remove:async()=>{}});
test('a slow write cannot disable the stop button for a voice already playing', async () => {
  const c = controller([entry('a', { voice: 'v.wav' }), entry('b', { voice: 'w.wav' })]);
  const h = panelFixture(c);
  button(h.render(), '试听语音').props.onClick();
  await tick();
  c.busy = true;
  assert.equal(button(h.render(), '试听语音').props.disabled, true);
  const stop = button(h.render(), '停止试听');
  assert.equal(stop.props.disabled, false);
  stop.props.onClick();
  assert.equal(h.vocal.muted, false);
  assert.equal(h.released.length, 1);
  h.h.unmount();
});

for (const reason of ['reverse order', 'clear filter', 'storage unavailable']) {
  for (const loading of [false, true]) {
    test(`a voice leaving the rendered page is cancelled during ${loading ? 'load' : 'playback'} (${reason})`, async () => {
      const rows = Array.from({ length: 41 }, (_, i) => entry(String(i), {
        voice: (i === (reason === 'clear filter' ? 0 : 40)) ? 'probe.wav' : '',
        createdAt: new Date(1700000000000 + i).toISOString(),
      }));
      const c = controller(rows);
      const h = panelFixture(c);
      const pending = deferred();
      if (loading) h.s.verifyVoice = () => pending.promise;
      if (reason === 'clear filter') {
        find(h.render(), n => n.type === 'input' && n.props.type === 'checkbox').props.onChange({target:{checked:true}});
      }
      button(h.render(), '试听语音').props.onClick();
      await tick();
      assert.ok(button(h.render(), loading ? '取消载入' : '停止试听'));
      if (reason === 'reverse order') find(h.render(), n => n.type === 'select').props.onChange({target:{value:'oldest'}});
      else if (reason === 'clear filter') button(h.render(), '清除筛选').props.onClick();
      else c.available = false;
      h.render();
      pending.resolve('blob:late');
      await tick();
      assert.equal(h.audios.length, loading ? 0 : 1);
      assert.equal(h.released.length, 1);
      assert.equal(h.vocal.muted, false);
      assert.equal(button(h.render(), '停止试听'), undefined);
      h.h.unmount();
    });
  }
}
test('a full collection can be managed directly from history without a reload prompt', async () => {
  const s = fixture([entry('kept')]);
  s.WebGAL.backlogManager.getBacklog = () => [{id:'new',currentStageState:{showText:'台词',showName:'林',vocal:''},saveScene:{currentSentenceId:2}}];
  s.add = async () => { throw Object.assign(new Error('收藏已满（2000 条）。'), {name:'FavoriteLimitError'}); };
  globalThis.IntersectionObserver = class {observe(){}disconnect(){}};
  globalThis.document = {querySelector:()=>null};
  const h = new Hooks();
  const render = () => h.render(Backlog);
  render(); await tick();
  button(render(), '收藏').props.onClick({ stopPropagation() {} });
  await tick();
  const tree = render();
  assert.match(text(tree), /2000/);
  assert.equal(button(tree, '重新读取'), undefined);
  button(tree, '整理收藏').props.onClick();
  const panel = find(render(), n => n.props.controller?.entries);
  assert.equal(panel.props.controller.entries[0].id, 'kept');
  const ui = panelFixture(panel.props.controller);
  assert.ok(button(ui.render(), '退出管理'));
  assert.equal(s.jumps, 0);
  ui.h.unmount(); h.unmount();
});

test('clearing filters restores all rows, counts remain visible after a notification', () => {
  const c = { ...controller([entry('a'), entry('b', {speaker: '另一人', text: '不同内容'})]), notice:'已收藏。' };
  const ui = panelFixture(c);
  find(ui.render(), n => n.props.type === 'search').props.onChange({target: {value:'雨后'}});
  let tree = ui.render();
  assert.match(text(tree), /1 \/ 2 条/);
  assert.equal(all(tree, n => n.type === 'article').length, 1);
  button(tree, '清除筛选').props.onClick();
  tree = ui.render();
  assert.equal(all(tree, n => n.type === 'article').length, 2);
  assert.match(text(tree), /共 2 条/);
  ui.h.unmount();
});
test('batch management confirms all matching favorites including the next page', async () => {
  const matches = Array.from({length: 43}, (_, index) => entry('line-' + index));
  const c = controller([...matches, entry('other', {speaker: '岚', text: '其他台词'})]);
  const calls = [];
  c.removeSelected = async ids => { calls.push(ids); return true; };
  const panel = panelFixture(c);
  find(panel.render(), n => n.props.type === 'search').props.onChange({target: {value: '雨后'}});
  button(panel.render(), '批量管理').props.onClick();
  button(panel.render(), '选中全部匹配项（43）').props.onClick();
  button(panel.render(), '移除所选…').props.onClick();
  button(panel.render(), '返回选择').props.onClick();
  assert.deepEqual(calls, []);
  button(panel.render(), '移除所选…').props.onClick();
  button(panel.render(), '确认移除').props.onClick();
  await tick();
  assert.equal(calls.length, 1);
  assert.deepEqual(new Set(calls[0]), new Set(matches.map(item => item.id)));
  assert.ok(button(panel.render(), '批量管理'));
  panel.h.unmount();
});
test('favorites list has accessible search, filter, sort, voice controls and no story jump',()=>{const c=controller([entry('a',{voice:'a.wav'})]);const h=panelFixture(c);const tree=h.render();
  assert.ok(find(tree,n=>n.type==='input'&&n.props.type==='search'));assert.ok(find(tree,n=>n.type==='select'));assert.ok(button(tree,'试听语音'));assert.ok(button(tree,'取消收藏'));
  assert.equal(h.s.jumps,0);assert.equal(find(tree,n=>n.props.onDoubleClick&&n.type==='article'),undefined);h.h.unmount();});
test('search keydown and keyup never propagate to player shortcuts',()=>{const h=panelFixture(controller());const tree=h.render();for(const name of ['onKeyDown','onKeyUp']){
    let stopped=false;tree.props[name]({key:'Enter',isComposing:true,stopPropagation(){stopped=true;}});assert.equal(stopped,true);}h.h.unmount();});
test('corrupt collection has error and retry without misleading empty message',()=>{const c={...controller(),available:false,error:'损坏数据'};const h=panelFixture(c);const tree=h.render();
  assert.ok(find(tree,n=>n.props.role==='alert'));assert.ok(button(tree,'重新读取'));assert.doesNotMatch(text(tree),/还没有收藏/);h.h.unmount();});
test('missing voice reason is retained alongside text snapshot',()=>{const h=panelFixture(controller([entry('a',{voiceUnavailable:'语音路径不可用'})]));const tree=h.render();
  assert.match(text(tree),/语音路径不可用/);assert.equal(button(tree,'试听语音'),undefined);h.h.unmount();});
test('collection delete passes only favorite identity, never scene execution',async()=>{let removed='';const c=controller([entry('a')]);c.remove=async id=>{removed=id;};const h=panelFixture(c);
  button(h.render(),'取消收藏').props.onClick();assert.equal(removed,'a');assert.equal(h.s.jumps,0);h.h.unmount();});
test('position-only entry explains current-version boundary',()=>{const h=panelFixture(controller([entry('a',{identity:'revision-position'})]));assert.match(text(h.render()),/仅按当前版本位置保存/);h.h.unmount();});
test('audition waits for verified bytes and revokes a cancelled verification result',async()=>{const h=panelFixture(controller([entry('a',{voice:'a.wav'})]));const d=deferred();h.s.verifyVoice=()=>d.promise;
  button(h.render(),'试听语音').props.onClick();assert.equal(h.audios.length,0);h.h.unmount();d.resolve('blob:late');await tick();assert.equal(h.audios.length,0);assert.deepEqual(h.released,['blob:late']);});
test('resource validation failure leaves current voice unchanged and reports error',async()=>{const h=panelFixture(controller([entry('a',{voice:'a.wav'})]));h.s.verifyVoice=async()=>{throw Error('资源已变化');};
  button(h.render(),'试听语音').props.onClick();await tick();assert.equal(h.audios.length,0);assert.equal(h.vocal.muted,false);assert.match(text(h.render()),/资源已变化/);h.h.unmount();});
for (const stage of ['verification', 'decode']) {
  test(`a ${stage} error belongs only to its visible favorite and clears on retry`, async () => {
    const h = panelFixture(controller([entry('a', { speaker: '甲', voice: 'a.wav' }), entry('b', { speaker: '乙', voice: 'b.wav' })]));
    const verify = h.s.verifyVoice;
    if (stage === 'verification') h.s.verifyVoice = async () => { throw Error('资源已变化'); };
    const cards = () => all(h.render(), node => node.type === 'article');
    const alerts = tree => all(tree, node => node.props?.role === 'alert');
    const filter = value => find(h.render(), node => node.props?.type === 'search').props.onChange({ target: { value } });
    const play = async () => {
      await button(cards()[0], '试听语音').props.onClick();
      await tick();
    };
    const fail = async () => {
      await play();
      if (stage === 'decode') h.audios.at(-1).onerror();
      assert.equal(alerts(h.render()).length, 1);
      assert.equal(alerts(cards()[0]).length, 1);
      assert.equal(alerts(cards()[1]).length, 0);
      assert.ok(button(cards()[0], '试听语音'));
    };
    await fail();
    filter('乙');
    assert.equal(alerts(h.render()).length, 0);
    filter('');
    assert.equal(alerts(h.render()).length, 0);
    await fail();
    h.s.verifyVoice = verify;
    await play();
    assert.ok(button(cards()[0], '停止试听'));
    assert.equal(alerts(h.render()).length, 0);
    h.h.unmount();
  });
}
for(const boundary of ['session','scene','scene-lock','blur','hidden','inactive','new-native-voice'])test(`${boundary} boundary stops audition and restores only mute`,async()=>{
  const h=panelFixture(controller([entry('a',{voice:'a.wav'})]));button(h.render(),'试听语音').props.onClick();await tick();h.render();assert.equal(h.vocal.muted,true);
  if(boundary==='session'){h.s.WebGAL.sceneManager.session++;h.s.publishVisual();}
  if(boundary==='scene'){h.s.WebGAL.sceneManager.sceneData.currentScene={};h.s.publishVisual();}
  if(boundary==='scene-lock'){h.s.WebGAL.sceneManager.lockSceneWrite=true;h.s.publishVisual();}
  if(boundary==='blur')h.windowHandlers.get('blur')();
  if(boundary==='hidden'){document.hidden=true;h.handlers.get('visibilitychange')();}
  if(boundary==='inactive')h.render(false);
  if(boundary==='new-native-voice')h.handlers.get('play')({target:{id:'currentVocal'}});
  assert.equal(h.audios[0].paused,true);assert.equal(h.vocal.muted,false);assert.equal(h.vocal.playCalls,0);assert.equal(h.vocal.pauseCalls,0);assert.deepEqual(h.released,['blob:a']);h.h.unmount();assert.equal(h.s.visualListeners.size,0);
});
test('history revokes superseded previews on filtering, blur and tab switches', async () => {
  const h = panelFixture(controller()), rows = historyRows(h.s, 2);
  for (const item of rows) item.currentStageState.vocal = 'local.wav';
  const render = () => h.h.render(Backlog);
  const filter = value => find(render(), n => n.type === 'input').props.onChange({target:{value}});
  const pending = deferred();
  h.s.verifyVoice = item => item === rows[1] ? pending.promise : Promise.resolve('blob:earlier');
  render(); await tick();
  button(render(), '试听语音').props.onClick();
  assert.ok(button(render(), '取消载入'));
  button(render(), '试听语音').props.onClick(); await tick();
  pending.resolve('blob:later'); await tick();
  assert.equal(h.vocal.muted, true);
  assert.deepEqual(h.released, ['blob:later']);
  assert.equal(h.audios.length, 1);
  filter('line 1'); render();
  assert.equal(h.vocal.muted, false);
  assert.equal(h.audios[0].paused, true);
  assert.deepEqual(h.released, ['blob:later', 'blob:earlier']);
  h.s.verifyVoice = async () => 'blob:active';
  button(render(), '试听语音').props.onClick(); await tick();
  assert.equal(h.vocal.muted, true);
  h.windowHandlers.get('blur')();
  assert.equal(h.vocal.muted, false);
  const delayed = deferred();
  h.s.verifyVoice = () => delayed.promise;
  button(render(), '试听语音').props.onClick();
  button(render(), '收藏列表').props.onClick(); render();
  delayed.resolve('blob:cancelled'); await tick();
  assert.deepEqual(h.released, ['blob:later', 'blob:earlier', 'blob:active', 'blob:cancelled']);
  assert.equal(h.audios.length, 2);
  assert.equal(h.handlers.size, 0);
  h.h.unmount();
});

test('native history exposes collection toggles while preserving original return action',async()=>{const s=fixture();s.WebGAL.backlogManager.getBacklog=()=>[{id:'a',currentStageState:{showText:'台词',showName:'林',vocal:''},saveScene:{currentSentenceId:2}}];
  globalThis.IntersectionObserver=class{observe(){}disconnect(){}};globalThis.document={querySelector:()=>null};const h=new Hooks();const render=()=>h.render(Backlog);render();await tick();
  const tree=render();assert.ok(button(tree,'收藏'));assert.ok(button(tree,'收藏列表'));assert.ok(find(tree,n=>n.type==='Return'));button(tree,'收藏').props.onClick({stopPropagation(){}});await tick();
  assert.ok(button(render(),'已收藏'));assert.equal(s.jumps,0);h.unmount();});
test('history collection and tab keyboard path blocks game shortcuts but permits non-input Escape close',()=>{const s=fixture();
  globalThis.IntersectionObserver=class{observe(){}disconnect(){}};globalThis.document={querySelector:()=>null};const h=new Hooks();const tree=h.render(Backlog);
  const root=find(tree,n=>n.type==='div'&&n.props.onKeyUp&&n.props.onKeyDown);
  for(const key of ['Enter',' ','Control'])for(const name of ['onKeyDown','onKeyUp']){let stopped=false;
    root.props[name]({key,nativeEvent:{},target:{closest:()=>null},stopPropagation(){stopped=true;},preventDefault(){}});assert.equal(stopped,true);}
  assert.equal(s.actions.length,0);
  for(const input of [true,false]){root.props.onKeyDown({key:'Escape',nativeEvent:{isComposing:input},target:{closest:()=>input?{}:null},stopPropagation(){},preventDefault(){}});}
  assert.deepEqual(s.actions,[{component:'showBacklog',visibility:false},{component:'showTextBox',visibility:true}]);h.unmount();});
test('reset settings is separate from clearing slots or all player data', () => {
  const s = fixture();
  const h = new Hooks();
  const tree = h.render(System);
  const controls = find(tree, n => n.type === 'SaveDataTools').props.controls;
  assert.equal(controls.all, 'resetData.options.clearAll');
  assert.equal(controls.saves, 'resetData.options.clearGameSave');
  controls.resetSettings();
  assert.equal(s.actions.length, 0);
  s.dialog.leftFunc();
  assert.equal(s.actions[0].type, 'resetOptions');
  assert.equal(s.userResetScope, 'reset-options');
  assert.equal(s.writes, 1);
  h.unmount();
});
test('the menu never starts individual collection, flowchart or slot deletes', () => {
  const s = fixture();
  const h = new Hooks();
  const tree = h.render(System);
  assert.equal(find(tree, n => n.type === 'NormalButton' && n.props.textList.includes('resetData.options.clearAll')), undefined);
  const controls = find(tree, n => n.type === 'SaveDataTools').props.controls;
  assert.deepEqual(Object.keys(controls).filter(k => typeof controls[k] === 'function'), ['resetSettings']);
  assert.equal(s.writes, 0);
  assert.equal(s.actions.length, 0);
  h.unmount();
});

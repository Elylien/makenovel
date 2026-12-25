import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
const { SaveImportPanel } = await import(pathToFileURL(process.env.SAVE_IMPORT_UI_BUNDLE));
const tick = async () => { for(let i=0;i<8;i++) await Promise.resolve(); };
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
const plan=Object.freeze({id:'reviewed',createdAt:'now',projectId:'test',manifestHash:'hash',recordCount:4,saveSlotCount:2,ignoredRecordCount:1,replacedRecordCount:3,removedRecordCount:1});
function nodes(tree) {
  if (!tree || typeof tree !== 'object') return [];
  if(Array.isArray(tree)) return tree.flatMap(nodes);
  return [tree,...nodes(tree.props?.children)];
}
const text=tree=>typeof tree==='string'||typeof tree==='number'?String(tree):Array.isArray(tree)?tree.map(text).join(''):tree&&typeof tree==='object'?text(tree.props?.children):'';
function harness(initial={}) {
  const slots=[]; let cursor=0; const pending=[];
  const h={status:{ready:true,preview:false,scope:{projectId:'test',legacyGameKey:'test'}},restart:false,downloads:[],commits:[],busy:[],
    prepare:async()=>plan,commit:async value=>{h.commits.push(value);h.restart=true;return {recordCount:4,beforeBackupKey:'before',restartRequired:true};},
    read:async key=>({key}),verify:async value=>value,
    useState(initial){const index=cursor++;if(!(index in slots))slots[index]=typeof initial==='function'?initial():initial;return [slots[index],value=>{slots[index]=typeof value==='function'?value(slots[index]):value;}];},
    useRef(initial){const index=cursor++;return slots[index]??(slots[index]={current:initial});},
    useEffect(effect,deps){const index=cursor++;const old=slots[index];if(!old||deps.some((v,i)=>v!==old.deps[i])){pending.push(()=>{old?.cleanup?.();slots[index]={deps,cleanup:effect()};});}},
    render(disabled=false){globalThis.__importUi=h;cursor=0;h.tree=SaveImportPanel({controls:h.controls,status:h.status,disabled,onBusyChange:v=>h.busy.push(v)});
      for(const node of nodes(h.tree)){if(node.props?.ref && !node.props.ref.current) node.props.ref.current=node.type==='dialog'?{open:false,showModal(){this.open=true;},close(){this.open=false;}}:{value:'',click(){}};}
      pending.splice(0).forEach(fn=>fn());return h.tree;},
    button(label){return nodes(h.tree).find(n=>n.type==='button'&&text(n)===label);},
    choose(file={name:'player.json',size:10,text:async()=>'{"source":true}'}){nodes(h.tree).find(n=>n.type==='input').props.onChange({target:{files:[file]}});},
    unmount(){for(const slot of slots) slot?.cleanup?.();},
  };
  Object.assign(h,initial);h.render();return h;
}

const controls = { title: '清除或还原数据', settings: '还原默认设置', saves: '清除所有存档', all: '重置本版数据' };
for (const [kind, confirm] of [['saves', '保留副本并清除'], ['all', '保留副本并重置']]) {
  test(kind + ' reset is reviewed, cancellable and can commit only the chosen scope', async () => {
    const prepared = Object.freeze({ ...plan, reset: kind });
    const h = harness({
      controls,
      reset: async scope => { assert.equal(scope, kind); return prepared; },
    });
    const review = async () => {
      h.button(controls[kind]).props.onClick();
      await tick();
      h.render();
      assert.equal(h.button('保留副本并恢复'), undefined);
      assert.match(text(h.tree), /2 个存档/);
      assert.match(text(h.tree), kind === 'saves' ? /保留收藏/ : /同时重置收藏/);
    };
    await review();
    h.button('取消').props.onClick();
    h.render();
    assert.equal(h.button(confirm), undefined);
    assert.deepEqual(h.commits, []);
    await review();
    h.commit = async value => {
      h.commits.push(value);
      return { reset: kind, beforeBackupKey: 'undo', restartRequired: true, recordCount: 0 };
    };
    const accept = h.button(confirm).props.onClick;
    accept();
    accept();
    await tick();
    h.render();
    assert.equal(h.commits.length, 1);
    assert.strictEqual(h.commits[0], prepared);
    h.button('下载操作前备份').props.onClick();
    await tick();
    assert.equal(h.downloads[0][1], 'makenovel-before-reset');
    assert.ok(h.button('重新启动游戏'));
  });
}
test('reset is blocked in previews, read-only and unverified games and after a failed check', async () => {
  for (const state of [{ readOnly: true }, { status: { preview: true } }, { status: { ready: false } }]) {
    const h = harness({ ...state, controls });
    assert.equal(h.button(controls.all).props.disabled, true);
    assert.equal(h.button(controls.saves).props.disabled, true);
  }
  const h = harness({ controls, reset: async () => { throw Error('无可用副本'); } });
  h.button(controls.saves).props.onClick();
  await tick();
  h.render();
  assert.match(text(h.tree), /无可用副本/);
  assert.equal(h.button('保留副本并清除'), undefined);
  assert.deepEqual(h.commits, []);
});

test('file preflight does not write; confirmation displays replacement and ignored scope',async()=>{
  const h=harness();h.choose();await tick();h.render();
  assert.equal(h.commits.length,0);assert.ok(h.button('保留副本并恢复'));
  assert.match(text(h.tree),/4 项记录/);assert.match(text(h.tree),/其他版本记录/);assert.match(text(h.tree),/1 项当前记录/);
  const modal=nodes(h.tree).find(n=>n.type==='dialog');
  for(const name of ['onKeyDown','onKeyUp','onPointerDown','onClick','onContextMenu']){
    let stopped=false;let prevented=false;
    modal.props[name]({stopPropagation(){stopped=true;},preventDefault(){prevented=true;}});
    assert.equal(stopped,true);if(name==='onContextMenu')assert.equal(prevented,true);
  }
});
test('cancel discards the reviewed plan without committing',async()=>{
  const h=harness();h.choose();await tick();h.render();h.button('取消').props.onClick();h.render();
  assert.equal(h.commits.length,0);assert.equal(h.button('保留副本并恢复'),undefined);assert.match(text(h.tree),/已取消恢复/);
});
test('double click starts exactly one commit with the original reviewed reference',async()=>{
  const h=harness(),wait=deferred();h.commit=value=>{h.commits.push(value);return wait.promise;};
  h.choose();await tick();h.render();const action=h.button('保留副本并恢复').props.onClick;
  action();action();assert.deepEqual(h.commits,[plan]);h.render();assert.equal(h.button('正在恢复…').props.disabled,true);
  wait.resolve({recordCount:4,beforeBackupKey:'before',restartRequired:true});h.restart=true;await tick();h.render();
  assert.ok(h.button('重新启动游戏'));assert.ok(h.button('下载恢复前备份'));
});
test('malformed, oversized and incompatible files never expose a commit action',async()=>{
  for(const file of [{name:'bad.json',size:2,text:async()=>'{x'}, {name:'large.json',size:256*1024*1024+1,text:async()=>'{"x":1}'}]){
    const h=harness();h.choose(file);await tick();h.render();assert.equal(h.commits.length,0);assert.equal(h.button('保留副本并恢复'),undefined);assert.ok(nodes(h.tree).some(n=>n.props?.role==='alert'));
  }
  const h=harness();h.prepare=async()=>{throw new Error('作品版本不匹配');};h.choose();await tick();h.render();assert.match(text(h.tree),/作品版本不匹配/);assert.equal(h.commits.length,0);
});
test('preview and unready states disable file selection',()=>{
  const h=harness();h.status.preview=true;h.render();assert.equal(h.button('从备份恢复此版本').props.disabled,true);
  assert.equal(h.button('本机副本').props.disabled,true);
  h.status.preview=false;h.status.ready=false;h.render();assert.equal(h.button('从备份恢复此版本').props.disabled,true);
  assert.equal(h.button('本机副本').props.disabled,true);
});

test('local history pages, downloads and cancels review without replacing any player records',async()=>{
  const items=Array.from({length:6},(_,i)=>({key:String(i),createdAt:'2026-01-01T00:00:00Z',records:3,saves:i}));
  const h=harness({list:async()=>({items,unreadable:1}),copy:async(_s,_scope,_hash,item)=>({copy:item.key})});
  h.button('本机副本').props.onClick(); await tick(); h.render();
  assert.match(text(h.tree),/1 份副本无法核对/);
  h.button('下一页').props.onClick(); h.render();
  assert.equal(h.button('下一页').props.disabled,true);
  h.button('导出').props.onClick(); await tick(); h.render();
  assert.deepEqual(h.downloads,[[{copy:'3'},'makenovel-local-copy']]);
  assert.match(text(h.tree),/请求下载/);
  h.button('查看并恢复').props.onClick(); await tick(); h.render();
  assert.ok(h.button('保留副本并恢复'));
  h.button('取消').props.onClick(); h.render();
  assert.ok(h.button('查看并恢复')); assert.equal(h.button('下一页').props.disabled,true);
  h.copy=async()=>{throw new Error('副本已变化');};
  h.button('查看并恢复').props.onClick(); await tick(); h.render();
  assert.match(text(h.tree),/副本已变化/); assert.equal(h.button('保留副本并恢复'),undefined);
  h.button('关闭').props.onClick(); h.render();
  assert.equal(h.button('关闭'),undefined); assert.deepEqual(h.commits,[]);
});

test('closing a slow local scan cannot replace a later review',async()=>{
  const a=deferred(); let aborted;
  const h=harness({list:(_s,_scope,_hash,signal)=>{aborted=signal;return a.promise;}});
  h.button('本机副本').props.onClick();h.render();
  h.button('关闭').props.onClick();h.render();
  assert.equal(aborted.aborted,true);
  h.choose(); await tick(); h.render();
  a.resolve({items:[],unreadable:0});await tick(); h.render();
  assert.ok(h.button('保留副本并恢复')); assert.deepEqual(h.commits,[]);
});

test('a checked version with paused writes can still export local copies', async()=>{
  const items=[{key:'1',createdAt:'2026-01-01T00:00:00Z',records:3,saves:1}];
  const h=harness({readOnly:true,list:async()=>({items,unreadable:0}),copy:async()=>({copy:'safe'})});
  assert.equal(h.button('从备份恢复此版本').props.disabled,true);
  assert.equal(h.button('本机副本').props.disabled,false);
  h.button('本机副本').props.onClick(); await tick(); h.render();
  assert.equal(h.button('查看并恢复').props.disabled,true);
  assert.match(text(h.tree),/暂停写入/);
  h.button('导出').props.onClick(); await tick();
  assert.deepEqual(h.downloads,[[{copy:'safe'},'makenovel-local-copy']]);
  assert.deepEqual(h.commits,[]);
});
test('unmounted preflight cannot publish or commit a late result',async()=>{
  const h=harness(),wait=deferred();h.prepare=()=>wait.promise;h.choose();h.unmount();wait.resolve(plan);await tick();
  assert.equal(h.commits.length,0);assert.deepEqual(h.busy,[true]);
});
test('commit failure consumes the review and presents restart instead of blind retry',async()=>{
  const h=harness();h.commit=async()=>{h.restart=true;h.status={...h.status,restartRequired:true,importCompleted:false,importInProgress:false};throw new Error('请关闭另一个游戏窗口；事务已回滚');};
  h.choose();await tick();h.render();h.button('保留副本并恢复').props.onClick();await tick();h.render();
  h.render();assert.match(text(h.tree),/请关闭另一个游戏窗口/);assert.match(text(h.tree),/事务已回滚/);assert.equal(h.button('保留副本并恢复'),undefined);assert.ok(h.button('重新启动游戏'));
});
test('successful restore can download verified before-image for later undo',async()=>{
  const h=harness();h.choose();await tick();h.render();h.button('保留副本并恢复').props.onClick();await tick();h.render();
  h.button('下载恢复前备份').props.onClick();await tick();h.render();
  assert.deepEqual(h.downloads,[[{key:'before'},'makenovel-before-restore']]);assert.match(text(h.tree),/撤销本次恢复/);
});
test('remount after completion recovers the before-image receipt and restart action',async()=>{
  const h=harness({restart:true,completed:{recordCount:4,beforeBackupKey:'retained',restartRequired:true},status:{ready:false,restartRequired:true,importCompleted:true,importInProgress:false,scope:{projectId:'test',legacyGameKey:'test'}}});
  h.render();assert.ok(h.button('重新启动游戏'));assert.ok(h.button('下载恢复前备份'));
  h.button('下载恢复前备份').props.onClick();await tick();
  assert.deepEqual(h.downloads,[[{key:'retained'},'makenovel-before-restore']]);
});
test('remount during commit waits without exposing restart or confirmation',()=>{
  const h=harness({restart:true,status:{restartRequired:true,importInProgress:true}});h.render();
  assert.ok(h.button('正在恢复…'));assert.equal(h.button('重新启动游戏'),undefined);assert.equal(h.button('保留副本并恢复'),undefined);
  h.status={restartRequired:true,importInProgress:false,importCompleted:false};h.render();h.render();
  assert.ok(h.button('重新启动游戏'));assert.match(text(h.tree),/恢复已停止/);
});

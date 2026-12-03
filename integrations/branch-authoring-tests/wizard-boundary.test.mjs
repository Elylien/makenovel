import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const load=name=>import(pathToFileURL(path.join(process.env.BRANCH_AUTHORING_BUNDLE,`${name}.mjs`)));
const {BranchWizard}=await load('wizard');
const {createBranchSession}=await load('branch');
const {SceneDocument}=await load('document');
const same=(a,b)=>a&&b&&a.length===b.length&&a.every((x,i)=>x===b[i]);
class Hooks {
  slots=[];index=0;pending=[];
  ref(value){const i=this.index++;return this.slots[i]??(this.slots[i]={current:value});}
  state(value){const i=this.index++;if(!(i in this.slots))this.slots[i]=typeof value==='function'?value():value;return[this.slots[i],next=>{this.slots[i]=typeof next==='function'?next(this.slots[i]):next;}];}
  effect(fn,deps){const i=this.index++;if(!same(this.slots[i]?.deps,deps)){const old=this.slots[i];const next={deps};this.slots[i]=next;this.pending.push(()=>{old?.cleanup?.();next.cleanup=fn();});}}
  render(fn,props){this.index=0;globalThis.__branchHooks=this;return fn(props);}
  commit(){for(const fn of this.pending.splice(0))fn();}
  unmount(){for(const slot of this.slots)slot?.cleanup?.();}
}
function find(node,predicate){
  if(!node||typeof node!=='object')return;
  if(Array.isArray(node)){for(const child of node){const match=find(child,predicate);if(match)return match;}return;}
  if(predicate(node))return node;
  return find(node.props?.children,predicate);
}
const flush=async()=>{await Promise.resolve();await Promise.resolve();await Promise.resolve();};
async function harness(readCatalog=async()=>['start.txt','ending.txt','extra.txt']){
  let writes=0,closes=0,holds=0;const focused=[];const selections=[];
  const catalogReads=[];
  globalThis.__branchReadSceneCatalog=targetPath=>{catalogReads.push(targetPath);return readCatalog(targetPath,catalogReads.length);};
  const original='end;';
  const document=new SceneDocument({read:async()=>({text:original,revision:'a'.repeat(64)}),save:async text=>{writes++;return{text,revision:'b'.repeat(64)};}},{read:()=>null,write:()=>{},clear:()=>{}});
  await document.load();
  globalThis.document={activeElement:null};globalThis.HTMLInputElement=class{};globalThis.HTMLTextAreaElement=class{};
  globalThis.__branchPreviewHold=()=>{holds++;let released=false;return()=>{if(!released){holds--;released=true;}};};
  const hooks=new Hooks();const props={initialSession:createBranchSession(original,document.getSnapshot().historyVersion),document,targetPath:'games/test/game/scene/start.txt',onClose:()=>closes++};
  let tree;
  const render=()=>{tree=hooks.render(BranchWizard,props);
    find(tree,node=>node.type==='surface').props.ref.current={querySelector(selector){
      if(selector==='[data-branch-add="merge"]')return{focus:()=>focused.push({add:'merge'})};
      const match=selector.match(/data-branch-line="([^"]+)"\]\[data-branch-field="([^"]+)"/);
      if(!match||!find(tree,node=>node.props?.['data-branch-line']===match[1]&&node.props?.['data-branch-field']===match[2]))return null;
      return{focus:()=>focused.push({id:match[1],field:match[2]}),setSelectionRange:(start,end)=>selections.push({id:match[1],field:match[2],start,end})};
    }};
    hooks.commit();return tree;};render();
  const field=(name,value)=>{find(tree,node=>node.props?.['aria-label']===name).props.onChange({target:{value}});render();};
  const button=name=>find(tree,node=>node.type==='button'&&node.props.children===name);
  const control=name=>find(tree,node=>node.type==='button'&&node.props['aria-label']===name);
  const fill=()=>{field('选项 1 文字','窗边');field('选项 1 对白','窗边对白');field('选项 2 文字','桌旁');field('选项 2 对白','桌旁对白');};
  return{document,hooks,props,render,field,button,control,fill,focused,selections,catalogReads,get tree(){return tree;},get writes(){return writes;},get closes(){return closes;},get holds(){return holds;},surface:()=>find(tree,node=>node.type==='surface')};
}

test('wizard fields and cancellation never write shared draft or disk and release their preview hold',async()=>{
  const h=await harness();h.fill();assert.equal(h.holds,1);assert.equal(h.document.getSnapshot().text,'end;');
  h.button('取消').props.onClick();assert.equal(h.closes,1);assert.equal(h.holds,0);assert.equal(h.writes,0);assert.equal(h.document.getSnapshot().canUndo,false);
});

test('applying complete fields makes one undoable draft transaction and no save request',async()=>{
  const h=await harness();h.fill();h.button('创建并加入草稿').props.onClick();await flush();
  assert.equal(h.closes,1);assert.equal(h.holds,0);assert.equal(h.writes,0);assert.match(h.document.getSnapshot().text,/choose:窗边:/);
  h.document.undo();assert.equal(h.document.getSnapshot().text,'end;');assert.equal(h.document.getSnapshot().canUndo,false);
});

test('composition blocks apply, cancel, Escape and save shortcut until composition finishes',async()=>{
  const h=await harness();h.fill();h.surface().props.onCompositionStartCapture();h.render();
  let prevented=0;h.tree.props.onOpenChange({preventDefault(){prevented++;}},{open:false,type:'escapeKeyDown',event:{nativeEvent:{isComposing:true},keyCode:229}});
  h.button('创建并加入草稿').props.onClick();h.button('取消').props.onClick();
  h.surface().props.onKeyDownCapture({ctrlKey:true,metaKey:false,altKey:false,key:'s',nativeEvent:{isComposing:true},keyCode:229,preventDefault(){prevented++;},stopPropagation(){}});
  await flush();assert.equal(h.document.getSnapshot().text,'end;');assert.equal(h.closes,0);assert.equal(h.writes,0);assert.equal(prevented,2);
  h.surface().props.onCompositionEndCapture();await flush();h.render();h.button('创建并加入草稿').props.onClick();await flush();assert.equal(h.closes,1);
});

test('Ctrl S applies only the wizard draft and Ctrl Z stays local to input text undo',async()=>{
  const h=await harness();h.fill();let stopped=0,prevented=0;
  const event=key=>({key,ctrlKey:true,altKey:false,metaKey:false,nativeEvent:{isComposing:false},keyCode:0,preventDefault(){prevented++;},stopPropagation(){stopped++;}});
  h.surface().props.onKeyDownCapture(event('z'));assert.equal(stopped,1);assert.equal(prevented,0);assert.equal(h.document.getSnapshot().text,'end;');
  h.surface().props.onKeyDownCapture(event('s'));await flush();assert.equal(h.closes,1);assert.equal(h.writes,0);assert.equal(prevented,1);
});

test('invalid field input and changed document leave local form available without overwriting shared content',async()=>{
  const h=await harness();h.fill();h.field('选项 1 文字','unsafe|option');h.button('创建并加入草稿').props.onClick();await flush();h.render();
  assert.match(find(h.tree,node=>node.props?.role==='alert').props.children,/不能含/);assert.equal(h.closes,0);assert.equal(h.document.getSnapshot().text,'end;');
  h.field('选项 1 文字','窗边');h.document.edit('say:别的修改;');h.button('创建并加入草稿').props.onClick();await flush();h.render();
  assert.match(find(h.tree,node=>node.props?.role==='alert').props.children,/改变/);assert.equal(h.document.getSnapshot().text,'say:别的修改;');assert.equal(h.closes,0);
});

test('queued apply cannot write after modal unmount and repeated apply commits at most once',async()=>{
  const h=await harness();h.fill();h.button('创建并加入草稿').props.onClick();h.hooks.unmount();await flush();
  assert.equal(h.document.getSnapshot().text,'end;');assert.equal(h.holds,0);assert.equal(h.closes,0);
  const next=await harness();next.fill();const apply=next.button('创建并加入草稿').props.onClick;apply();apply();await flush();apply();
  assert.equal(next.closes,1);next.document.undo();assert.equal(next.document.getSnapshot().canUndo,false);
});

test('backdrop click cannot discard typed fields and option limits apply to event handlers',async()=>{
  const h=await harness();h.fill();let prevented=0;
  h.tree.props.onOpenChange({preventDefault(){prevented++;}},{open:false,type:'backdropClick'});assert.equal(prevented,1);assert.equal(h.closes,0);
  for(let i=0;i<5;i++){h.button('增加选项').props.onClick();h.render();}
  assert.ok(find(h.tree,node=>node.props?.['aria-label']==='选项 4 文字'));assert.equal(find(h.tree,node=>node.props?.['aria-label']==='选项 5 文字'),undefined);
  for(let i=0;i<5;i++){h.button('移除最后一个选项').props.onClick();h.render();}
  assert.ok(find(h.tree,node=>node.props?.['aria-label']==='选项 2 文字'));assert.equal(find(h.tree,node=>node.props?.['aria-label']==='选项 3 文字'),undefined);
});

test('selecting end of a non-empty scene explicitly warns about unreachable placement',async()=>{
  const h=await harness();h.field('分支插入位置','end');
  assert.ok(find(h.tree,node=>typeof node.props?.children==='string'&&node.props.children.includes('新分支可能不会出现')));
});

test('adding, reordering and removing route lines keeps stable field identity and restores the same field selection',async()=>{
  const h=await harness();h.fill();h.field('选项 1 说话人','甲');
  const first=find(h.tree,node=>node.props?.['aria-label']==='选项 1 对白').props['data-branch-line'];
  h.control('选项 1增加对白').props.onClick();h.render();
  h.field('选项 1 第 2 句 对白','第二句');h.field('选项 1 第 2 句 说话人','乙');
  const secondField=find(h.tree,node=>node.props?.['aria-label']==='选项 1 第 2 句 对白');const second=secondField.props['data-branch-line'];
  assert.notEqual(first,second);assert.deepEqual(h.focused.at(-1),{id:second,field:'speaker'});
  secondField.props.onSelect({currentTarget:{dataset:{branchLine:second,branchField:'dialogue'},selectionStart:1,selectionEnd:3}});
  h.control('选项 1 第 2 句上移').props.onClick();h.render();
  const moved=find(h.tree,node=>node.props?.['aria-label']==='选项 1 对白');
  assert.equal(moved.props['data-branch-line'],second);assert.equal(moved.props.value,'第二句');
  assert.deepEqual(h.focused.at(-1),{id:second,field:'dialogue'});assert.deepEqual(h.selections.at(-1),{id:second,field:'dialogue',start:1,end:3});
  assert.equal(find(h.tree,node=>node.props?.['aria-label']==='选项 1 第 2 句 对白').props['data-branch-line'],first);
  h.control('选项 1 第 1 句下移').props.onClick();h.render();
  assert.equal(find(h.tree,node=>node.props?.['aria-label']==='选项 1 对白').props['data-branch-line'],first);
  h.control('选项 1 第 1 句移除').props.onClick();h.render();
  assert.equal(find(h.tree,node=>node.props?.['aria-label']==='选项 1 对白').props.value,'第二句');
  assert.deepEqual(h.focused.at(-1),{id:second,field:'dialogue'});
  h.button('创建并加入草稿').props.onClick();await flush();
  assert.match(h.document.getSnapshot().text,/say:第二句 -speaker=乙/);assert.doesNotMatch(h.document.getSnapshot().text,/窗边对白/);
  assert.equal(h.writes,0);h.document.undo();assert.equal(h.document.getSnapshot().text,'end;');assert.equal(h.document.getSnapshot().canUndo,false);
});

test('merge lines can be ordered or removed completely and deleting the last line returns focus to its add action',async()=>{
  const h=await harness();h.fill();assert.equal(find(h.tree,node=>node.props?.['aria-label']==='汇合对白'),undefined);
  h.control('汇合增加对白').props.onClick();h.render();h.field('汇合对白','汇合甲');h.field('汇合说话人','甲');
  h.control('汇合增加对白').props.onClick();h.render();h.field('汇合第 2 句对白','汇合乙');h.field('汇合第 2 句说话人','乙');
  h.control('汇合第 2 句上移').props.onClick();h.render();assert.equal(find(h.tree,node=>node.props?.['aria-label']==='汇合对白').props.value,'汇合乙');
  h.control('汇合第 1 句移除').props.onClick();h.render();assert.equal(find(h.tree,node=>node.props?.['aria-label']==='汇合对白').props.value,'汇合甲');
  h.control('汇合第 1 句移除').props.onClick();h.render();assert.equal(find(h.tree,node=>node.props?.['aria-label']==='汇合对白'),undefined);
  assert.deepEqual(h.focused.at(-1),{add:'merge'});
  h.button('创建并加入草稿').props.onClick();await flush();assert.doesNotMatch(h.document.getSnapshot().text,/汇合甲|汇合乙/);assert.equal(h.writes,0);
});

test('eight-line limits and route minimum are enforced in handlers as well as disabled controls',async()=>{
  const h=await harness();h.fill();
  for(let i=0;i<12;i++){h.control('选项 1增加对白').props.onClick();h.render();h.control('汇合增加对白').props.onClick();h.render();}
  assert.ok(find(h.tree,node=>node.props?.['aria-label']==='选项 1 第 8 句 对白'));
  assert.equal(find(h.tree,node=>node.props?.['aria-label']==='选项 1 第 9 句 对白'),undefined);
  assert.ok(find(h.tree,node=>node.props?.['aria-label']==='汇合第 8 句对白'));
  assert.equal(find(h.tree,node=>node.props?.['aria-label']==='汇合第 9 句对白'),undefined);
  assert.equal(h.control('选项 1增加对白').props.disabled,true);assert.equal(h.control('汇合增加对白').props.disabled,true);
  for(let i=0;i<12;i++){h.control('选项 1 第 1 句移除').props.onClick();h.render();}
  assert.ok(find(h.tree,node=>node.props?.['aria-label']==='选项 1 对白'));
  assert.equal(find(h.tree,node=>node.props?.['aria-label']==='选项 1 第 2 句 对白'),undefined);
  assert.equal(h.control('选项 1 第 1 句移除').props.disabled,true);
});

test('composition blocks route and merge structure changes without losing entered lines',async()=>{
  const h=await harness();h.fill();h.control('选项 1增加对白').props.onClick();h.render();h.field('选项 1 第 2 句 对白','第二句');
  h.control('汇合增加对白').props.onClick();h.render();h.field('汇合对白','共同一句');
  const beforeIds=['选项 1 对白','选项 1 第 2 句 对白','汇合对白'].map(name=>find(h.tree,node=>node.props?.['aria-label']===name).props['data-branch-line']);
  h.surface().props.onCompositionStartCapture();h.render();
  for(const name of ['选项 1增加对白','选项 1 第 1 句下移','选项 1 第 2 句上移','选项 1 第 2 句移除','汇合增加对白','汇合第 1 句移除']){
    assert.equal(h.control(name).props.disabled,true);h.control(name).props.onClick();h.render();
  }
  assert.deepEqual(['选项 1 对白','选项 1 第 2 句 对白','汇合对白'].map(name=>find(h.tree,node=>node.props?.['aria-label']===name).props['data-branch-line']),beforeIds);
  assert.equal(h.document.getSnapshot().text,'end;');assert.equal(h.writes,0);
  h.surface().props.onCompositionEndCapture();await flush();h.render();h.control('选项 1 第 2 句上移').props.onClick();h.render();
  assert.equal(find(h.tree,node=>node.props?.['aria-label']==='选项 1 对白').props.value,'第二句');
});

test('invalid later line keeps all local input and does not commit any partial branch',async()=>{
  const h=await harness();h.fill();h.control('选项 1增加对白').props.onClick();h.render();
  h.button('创建并加入草稿').props.onClick();await flush();h.render();
  assert.match(find(h.tree,node=>node.props?.role==='alert').props.children,/第 2 句/);assert.equal(h.document.getSnapshot().text,'end;');
  h.field('选项 1 第 2 句 对白','second;end');h.button('创建并加入草稿').props.onClick();await flush();h.render();
  assert.match(find(h.tree,node=>node.props?.role==='alert').props.children,/分隔符/);assert.equal(h.closes,0);assert.equal(h.writes,0);
  assert.equal(find(h.tree,node=>node.props?.['aria-label']==='选项 1 对白').props.value,'窗边对白');
  h.field('选项 1 第 2 句 对白','正确第二句');h.button('创建并加入草稿').props.onClick();await flush();
  assert.match(h.document.getSnapshot().text,/正确第二句/);assert.equal(h.closes,1);h.document.undo();assert.equal(h.document.getSnapshot().text,'end;');
});

test('new option and replacement lines never reuse removed local identities',async()=>{
  const h=await harness();h.fill();
  h.control('选项 1增加对白').props.onClick();h.render();
  const removed=find(h.tree,node=>node.props?.['aria-label']==='选项 1 第 2 句 对白').props['data-branch-line'];
  h.control('选项 1 第 2 句移除').props.onClick();h.render();h.control('选项 1增加对白').props.onClick();h.render();
  assert.notEqual(find(h.tree,node=>node.props?.['aria-label']==='选项 1 第 2 句 对白').props['data-branch-line'],removed);
  h.button('增加选项').props.onClick();h.render();const third=find(h.tree,node=>node.props?.['aria-label']==='选项 3 对白').props['data-branch-line'];
  h.button('移除最后一个选项').props.onClick();h.render();h.button('增加选项').props.onClick();h.render();
  assert.notEqual(find(h.tree,node=>node.props?.['aria-label']==='选项 3 对白').props['data-branch-line'],third);
});

test('stale structure actions after unmount cannot mutate the local form or shared document',async()=>{
  const h=await harness();h.fill();const add=h.control('选项 1增加对白').props.onClick;
  h.hooks.unmount();add();h.render();assert.equal(find(h.tree,node=>node.props?.['aria-label']==='选项 1 第 2 句 对白'),undefined);
  assert.equal(h.document.getSnapshot().text,'end;');assert.equal(h.writes,0);assert.equal(h.holds,0);
});

test('structured hide and disable conditions generate original engine syntax in one undoable transaction',async()=>{
  const h=await harness();h.fill();h.button('增加选项').props.onClick();h.render();h.field('选项 3 文字','回家');h.field('选项 3 对白','回家对白');
  h.field('选项 1 条件模式','hide');h.field('选项 1 条件变量','affection');h.field('选项 1 条件比较','>=');h.field('选项 1 条件数值','5');
  h.field('选项 2 条件模式','disable');h.field('选项 2 条件变量','signal');h.field('选项 2 条件比较','==');h.field('选项 2 条件数值','1');
  h.button('创建并加入草稿').props.onClick();await flush();
  assert.equal(h.closes,1);assert.match(h.document.getSnapshot().text,/\(affection>=5\)->窗边:/);assert.match(h.document.getSnapshot().text,/\[signal==1\]->桌旁:/);
  assert.equal(h.writes,0);h.document.undo();assert.equal(h.document.getSnapshot().text,'end;');assert.equal(h.document.getSnapshot().canUndo,false);
});

test('empty condition numbers and all-conditional options preserve the form and original draft',async()=>{
  const h=await harness();h.fill();h.field('选项 1 条件模式','hide');h.field('选项 1 条件变量','score');h.field('选项 1 条件数值','');
  h.button('创建并加入草稿').props.onClick();await flush();h.render();assert.match(find(h.tree,node=>node.props?.role==='alert').props.children,/条件数值/);
  assert.equal(h.document.getSnapshot().text,'end;');assert.equal(h.closes,0);assert.equal(find(h.tree,node=>node.props?.['aria-label']==='选项 1 条件数值').props.value,'');
  h.field('选项 1 条件数值','5');h.field('选项 2 条件模式','disable');h.field('选项 2 条件变量','score');
  h.button('创建并加入草稿').props.onClick();await flush();h.render();assert.match(find(h.tree,node=>node.props?.role==='alert').props.children,/无条件|始终可选/);
  assert.equal(h.document.getSnapshot().text,'end;');assert.equal(h.writes,0);
});

test('scene destinations are re-read before application and keep call and change semantics separate',async()=>{
  const h=await harness();h.fill();await flush();h.render();
  h.field('选项 1 路线后续','callScene');h.field('选项 1 目标场景','extra.txt');h.field('选项 2 路线后续','changeScene');h.field('选项 2 目标场景','ending.txt');
  h.button('创建并加入草稿').props.onClick();await flush();h.render();
  assert.equal(h.catalogReads.length,2);assert.equal(h.closes,1);assert.equal(h.writes,0);
  assert.match(h.document.getSnapshot().text,/callScene:extra\.txt;/);assert.match(h.document.getSnapshot().text,/changeScene:ending\.txt;/);
  h.document.undo();assert.equal(h.document.getSnapshot().text,'end;');
});

test('a target deleted since the list was loaded is rejected without losing any local field',async()=>{
  const h=await harness(async(_path,call)=>call===1?['start.txt','ending.txt']:['start.txt','replacement.txt']);h.fill();await flush();h.render();
  h.field('选项 1 路线后续','changeScene');h.field('选项 1 目标场景','ending.txt');h.button('创建并加入草稿').props.onClick();await flush();h.render();
  assert.equal(h.catalogReads.length,2);assert.equal(h.document.getSnapshot().text,'end;');assert.equal(h.closes,0);assert.equal(h.writes,0);
  assert.match(find(h.tree,node=>node.props?.role==='alert').props.children,/不存在|未找到|目标场景/);
  const select=find(h.tree,node=>node.props?.['aria-label']==='选项 1 目标场景');
  assert.equal(select.props.value,'ending.txt');
  assert.match(String(find(select,node=>node.type==='option'&&node.props.value==='ending.txt').props.children),/当前列表中不存在/);
  assert.ok(find(select,node=>node.type==='option'&&node.props.value==='replacement.txt'));
});

test('scene listing failure does not block local-only branch creation and cross-scene errors can be retried',async()=>{
  const local=await harness(async()=>{throw Error('目录暂时不可读');});local.fill();await flush();local.render();
  local.button('创建并加入草稿').props.onClick();await flush();assert.equal(local.closes,1);assert.equal(local.catalogReads.length,1);
  let available=false;const h=await harness(async()=>{if(!available)throw Error('目录暂时不可读');return['ending.txt'];});h.fill();await flush();h.render();
  h.field('选项 1 路线后续','changeScene');assert.ok(find(h.tree,node=>node.props?.role==='status'&&String(node.props.children).includes('目录暂时不可读')));
  available=true;h.button('刷新场景列表').props.onClick();await flush();h.render();h.field('选项 1 目标场景','ending.txt');
  h.button('创建并加入草稿').props.onClick();await flush();assert.equal(h.closes,1);assert.equal(h.writes,0);
});

const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return{promise,resolve,reject};};

test('cancel while target verification is pending prevents the late result from applying',async()=>{
  const pending=deferred();const h=await harness(async(_path,call)=>call===1?['ending.txt']:pending.promise);h.fill();await flush();h.render();
  h.field('选项 1 路线后续','changeScene');h.field('选项 1 目标场景','ending.txt');h.button('创建并加入草稿').props.onClick();await flush();h.render();
  assert.equal(h.button('创建并加入草稿').props.disabled,true);h.button('取消').props.onClick();pending.resolve(['ending.txt']);await flush();
  assert.equal(h.closes,1);assert.equal(h.holds,0);assert.equal(h.writes,0);assert.equal(h.document.getSnapshot().text,'end;');
});

test('unmount and target-path switches invalidate queued catalog verification',async()=>{
  for(const changePath of [false,true]){
    const pending=deferred();const h=await harness(async(_path,call)=>call===1?['ending.txt']:pending.promise);h.fill();await flush();h.render();
    h.field('选项 1 路线后续','changeScene');h.field('选项 1 目标场景','ending.txt');h.button('创建并加入草稿').props.onClick();await flush();
    if(changePath){h.props.targetPath='games/other/game/scene/start.txt';h.render();}else h.hooks.unmount();
    pending.resolve(['ending.txt']);await flush();assert.equal(h.document.getSnapshot().text,'end;');assert.equal(h.closes,0);assert.equal(h.holds,0);
  }
});

test('document edits or composition arriving during target verification block application',async()=>{
  for(const composing of [false,true]){
    const pending=deferred();const h=await harness(async(_path,call)=>call===1?['ending.txt']:pending.promise);h.fill();await flush();h.render();
    h.field('选项 1 路线后续','changeScene');h.field('选项 1 目标场景','ending.txt');h.button('创建并加入草稿').props.onClick();await flush();
    if(composing)h.surface().props.onCompositionStartCapture();else h.document.edit('say:外部新内容;');
    pending.resolve(['ending.txt']);await flush();h.render();
    assert.equal(h.closes,0);assert.equal(h.writes,0);assert.match(find(h.tree,node=>node.props?.role==='alert').props.children,composing?/候选/:/改变/);
    assert.equal(h.document.getSnapshot().text,composing?'end;':'say:外部新内容;');
  }
});

test('repeated apply during catalog verification triggers only one fresh lookup and one edit',async()=>{
  const pending=deferred();const h=await harness(async(_path,call)=>call===1?['ending.txt']:pending.promise);h.fill();await flush();h.render();
  h.field('选项 1 路线后续','changeScene');h.field('选项 1 目标场景','ending.txt');const apply=h.button('创建并加入草稿').props.onClick;apply();apply();await flush();apply();
  assert.equal(h.catalogReads.length,2);pending.resolve(['ending.txt']);await flush();apply();assert.equal(h.closes,1);
  h.document.undo();assert.equal(h.document.getSnapshot().canUndo,false);assert.equal(h.writes,0);
});

test('late initial catalog success cannot replace a newer manual refresh',async()=>{
  const initial=deferred();const h=await harness(async(_path,call)=>call===1?initial.promise:['ending.txt']);h.fill();h.field('选项 1 路线后续','changeScene');
  h.button('刷新场景列表').props.onClick();await flush();h.render();initial.resolve(['old.txt']);await flush();h.render();
  const select=find(h.tree,node=>node.props?.['aria-label']==='选项 1 目标场景');assert.ok(find(select,node=>node.type==='option'&&node.props.value==='ending.txt'));
  assert.equal(find(select,node=>node.type==='option'&&node.props.value==='old.txt'),undefined);h.button('取消').props.onClick();
});

test('composition blocks condition and route mode switches without clearing entered settings',async()=>{
  const h=await harness();h.fill();h.field('选项 1 条件模式','hide');h.field('选项 1 条件变量','score');h.surface().props.onCompositionStartCapture();h.render();
  h.field('选项 1 条件模式','always');h.field('选项 1 路线后续','changeScene');
  assert.equal(find(h.tree,node=>node.props?.['aria-label']==='选项 1 条件变量').props.value,'score');
  assert.equal(find(h.tree,node=>node.props?.['aria-label']==='选项 1 路线后续').props.value,'merge');assert.equal(h.document.getSnapshot().text,'end;');
});

test('local-only branches apply while the initial catalog is still pending and ignore its late failure',async()=>{
  const initial=deferred();const h=await harness(()=>initial.promise);h.fill();
  h.button('创建并加入草稿').props.onClick();await flush();
  assert.equal(h.closes,1);assert.equal(h.holds,0);assert.equal(h.catalogReads.length,1);assert.equal(h.writes,0);
  const applied=h.document.getSnapshot().text;assert.match(applied,/choose:窗边:/);
  initial.reject(Error('late directory failure'));await flush();h.render();
  assert.equal(h.document.getSnapshot().text,applied);assert.equal(find(h.tree,node=>node.props?.role==='alert'),undefined);
});

test('target verification freezes editable fields and structural controls but keeps cancellation available',async()=>{
  const pending=deferred();const h=await harness(async(_path,call)=>call===1?['ending.txt']:pending.promise);h.fill();await flush();h.render();
  h.field('选项 1 条件模式','hide');h.field('选项 1 条件变量','score');
  h.field('选项 1 路线后续','changeScene');h.field('选项 1 目标场景','ending.txt');
  h.control('汇合增加对白').props.onClick();h.render();h.field('汇合对白','共同对白');
  h.button('创建并加入草稿').props.onClick();await flush();h.render();
  // Native disabled fieldsets cover text, selects and nested Fluent buttons together.
  for(const label of ['选项 1 文字','选项 2 对白','选项 1 条件变量','选项 1 目标场景','汇合对白']){
    const owner=find(h.tree,node=>node.type==='fieldset'&&Boolean(find(node.props.children,child=>child.props?.['aria-label']===label)));
    assert.equal(owner.props.disabled,true,label);
  }
  assert.equal(find(h.tree,node=>node.props?.['aria-label']==='分支插入位置').props.disabled,true);
  for(const label of ['增加选项','移除最后一个选项','刷新场景列表','创建并加入草稿'])assert.equal(h.button(label).props.disabled,true,label);
  assert.equal(h.button('取消').props.disabled,false);
  // Previously captured handlers also cannot alter the in-flight payload.
  h.field('选项 1 文字','晚到的修改');h.field('选项 1 条件变量','changed');h.field('选项 1 目标场景','missing.txt');
  h.field('汇合对白','丢弃的修改');h.field('分支插入位置','end');h.control('选项 1增加对白').props.onClick();h.button('增加选项').props.onClick();h.render();
  assert.equal(find(h.tree,node=>node.props?.['aria-label']==='选项 1 文字').props.value,'窗边');
  assert.equal(find(h.tree,node=>node.props?.['aria-label']==='选项 1 第 2 句 对白'),undefined);
  assert.equal(find(h.tree,node=>node.props?.['aria-label']==='选项 3 文字'),undefined);
  pending.resolve(['ending.txt']);await flush();
  assert.equal(h.closes,1);assert.match(h.document.getSnapshot().text,/\(score>=1\)->窗边:/);assert.match(h.document.getSnapshot().text,/共同对白/);
  assert.doesNotMatch(h.document.getSnapshot().text,/晚到的修改|changed|missing|丢弃的修改/);assert.equal(h.writes,0);
});

test('same-text undo and disk reload still invalidate the source session during target verification',async()=>{
  for(const reload of [false,true]){
    const pending=deferred();const h=await harness(async(_path,call)=>call===1?['ending.txt']:pending.promise);h.fill();await flush();h.render();
    h.field('选项 1 路线后续','changeScene');h.field('选项 1 目标场景','ending.txt');h.button('创建并加入草稿').props.onClick();await flush();
    if(reload)await h.document.reloadDisk();else{h.document.edit('say:临时修改;');h.document.undo();}
    assert.equal(h.document.getSnapshot().text,'end;');pending.resolve(['ending.txt']);await flush();h.render();
    assert.match(find(h.tree,node=>node.props?.role==='alert').props.children,/改变/);assert.equal(h.closes,0);assert.equal(h.writes,0);
    assert.equal(h.document.getSnapshot().text,'end;');assert.equal(h.button('创建并加入草稿').props.disabled,false);
    h.button('取消').props.onClick();assert.equal(h.holds,0);
  }
});

test('failed target verification preserves all fields and supports a fresh successful retry',async()=>{
  const pending=deferred();const h=await harness(async(_path,call)=>call===2?pending.promise:['ending.txt']);h.fill();await flush();h.render();
  h.field('选项 1 路线后续','callScene');h.field('选项 1 目标场景','ending.txt');h.button('创建并加入草稿').props.onClick();await flush();
  pending.reject(Error('目录读取中断'));await flush();h.render();
  assert.match(find(h.tree,node=>node.props?.role==='alert').props.children,/目录读取中断/);assert.equal(h.closes,0);assert.equal(h.document.getSnapshot().text,'end;');
  assert.equal(h.button('创建并加入草稿').props.disabled,false);assert.equal(find(h.tree,node=>node.props?.['aria-label']==='选项 1 目标场景').props.value,'ending.txt');
  h.button('创建并加入草稿').props.onClick();await flush();assert.equal(h.catalogReads.length,3);assert.equal(h.closes,1);assert.equal(h.writes,0);
  assert.match(h.document.getSnapshot().text,/callScene:ending\.txt;/);
});

test('an older in-flight refresh cannot restore a target rejected by the latest verification',async()=>{
  const refresh=deferred();const h=await harness(async(_path,call)=>call===2?refresh.promise:call===1?['ending.txt']:['replacement.txt']);
  h.fill();await flush();h.render();h.field('选项 1 路线后续','changeScene');h.field('选项 1 目标场景','ending.txt');
  h.button('刷新场景列表').props.onClick();h.render();h.button('创建并加入草稿').props.onClick();await flush();h.render();
  refresh.resolve(['ending.txt']);await flush();h.render();
  const select=find(h.tree,node=>node.props?.['aria-label']==='选项 1 目标场景');
  assert.equal(select.props.disabled,false);assert.ok(find(select,node=>node.type==='option'&&node.props.value==='replacement.txt'));
  assert.match(String(find(select,node=>node.type==='option'&&node.props.value==='ending.txt').props.children),/当前列表中不存在/);
  assert.equal(h.closes,0);assert.equal(h.document.getSnapshot().text,'end;');h.button('取消').props.onClick();
});

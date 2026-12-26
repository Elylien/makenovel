import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const load=name=>import(pathToFileURL(path.join(process.env.BRANCH_AUTHORING_BUNDLE,`${name}.mjs`)));
const {default:Graph}=await load('graph');
const {SceneDocument}=await load('document');
const same=(a,b)=>a&&b&&a.length===b.length&&a.every((x,i)=>x===b[i]);
class Hooks {
  slots=[];index=0;pending=[];
  ref(value){const i=this.index++;return this.slots[i]??(this.slots[i]={current:value});}
  state(value){const i=this.index++;if(!(i in this.slots))this.slots[i]=typeof value==='function'?value():value;return[this.slots[i],next=>{this.slots[i]=typeof next==='function'?next(this.slots[i]):next;}];}
  memo(fn,deps){const i=this.index++;if(!same(this.slots[i]?.deps,deps))this.slots[i]={deps,value:fn()};return this.slots[i].value;}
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
async function harness(source='say:第一句 -clear;\nsay:第二句 -clear;\nend;'){
  let saves=0;
  const document=new SceneDocument({read:async()=>({text:source,revision:'a'.repeat(64)}),save:async text=>{saves++;return{text,revision:'b'.repeat(64)};}},{read:()=>null,write:()=>{},clear:()=>{}});
  await document.load();globalThis.__branchDocument=document;globalThis.__branchSelectedLine=0;
  const listeners=new Set();globalThis.window={addEventListener:(type,fn)=>type==='keydown'&&listeners.add(fn),removeEventListener:(_,fn)=>listeners.delete(fn)};
  const body={};let modal=null;globalThis.document={activeElement:null,body,querySelector:()=>modal};globalThis.HTMLElement=class{};globalThis.HTMLInputElement=class extends HTMLElement{};globalThis.HTMLTextAreaElement=class extends HTMLElement{};
  const hooks=new Hooks();let tree;const props={targetPath:'games/test/game/scene/start.txt',targetName:'start.txt'};
  const render=()=>{tree=hooks.render(Graph,props);hooks.commit();return tree;};render();
  const open=()=>find(tree,node=>node.type==='button'&&node.props.children==='创建选择分支').props.onClick();
  const wizard=()=>find(tree,node=>node.type==='branch-wizard');
  const press=(key,target=body,extra={})=>{const event={key,ctrlKey:true,target,defaultPrevented:false,preventDefault(){this.defaultPrevented=true;},stopPropagation(){},...extra};for(const fn of [...listeners])fn(event);return event.defaultPrevented;};
  return{document,hooks,props,render,open,wizard,press,listeners,body,setModal:value=>{modal=value;},get tree(){return tree;},get saves(){return saves;}};
}

test('graph entry opens comment-only scene without registering identity, changing draft or saving',async()=>{
  const source='\uFEFF; 新场景\r\n';const h=await harness(source);h.open();await flush();h.render();
  const session=h.wizard().props.initialSession;assert.equal(session.source,source);assert.equal(session.emptyScene,true);assert.equal(session.beforeLine,null);
  assert.equal(h.document.getSnapshot().text,source);assert.equal(h.document.getSnapshot().canUndo,false);assert.equal(h.saves,0);
});

test('a branch created after writing a line defaults to following that line',async()=>{
  const h=await harness();globalThis.__branchSelectedLine=3;
  const field=new HTMLElement();field.closest=()=>({dataset:{sourceStartLine:'0'}});
  h.tree.props.onFocusCapture({target:field});h.open();await flush();h.render();assert.equal(h.wizard().props.initialSession.beforeLine,1);
});

test('first preview line is continued from and no selection defaults before existing end',async()=>{
  const h=await harness();globalThis.__branchSelectedLine=1;h.open();await flush();h.render();assert.equal(h.wizard().props.initialSession.beforeLine,1);
  const next=await harness();next.open();await flush();next.render();assert.equal(next.wizard().props.initialSession.beforeLine,2);
});

test('opening flushes active native input before binding the source snapshot',async()=>{
  const h=await harness();const active=new HTMLInputElement();active.blur=()=>h.document.edit('say:最后输入 -clear;\nend;');globalThis.document.activeElement=active;
  h.open();await flush();h.render();assert.equal(h.wizard().props.initialSession.source,'say:最后输入 -clear;\nend;');assert.equal(h.saves,0);
});

test('composition and queued entry after unmount cannot open a wizard',async()=>{
  const h=await harness();h.document.setComposing(true);h.open();await flush();h.render();assert.equal(h.wizard(),undefined);
  h.document.setComposing(false);h.open();h.hooks.unmount();await flush();h.render();assert.equal(h.wizard(),undefined);
});

test('an old queued entry cannot target a new file and an open wizard is removed on path switch',async()=>{
  const h=await harness();h.open();h.props.targetPath='games/test/game/scene/other.txt';h.render();await flush();h.render();assert.equal(h.wizard(),undefined);
  h.open();await flush();h.render();assert.ok(h.wizard());h.props.targetPath='games/test/game/scene/third.txt';h.render();assert.equal(h.wizard(),undefined);
});

test('wizard composition and save shortcuts cannot reach the underlying graphical document',async()=>{
  const h=await harness();h.open();await flush();h.render();h.tree.props.onCompositionStartCapture();assert.equal(h.document.getSnapshot().isComposing,false);
  let prevented=false;h.tree.props.onKeyDownCapture({key:'s',ctrlKey:true,nativeEvent:{isComposing:false},preventDefault(){prevented=true;},stopPropagation(){}});
  assert.equal(prevented,false);assert.equal(h.saves,0);
});

test('closing the wizard returns the keyboard to the editor and Ctrl S works straight away',async()=>{
  const h=await harness();h.open();await flush();h.render();
  const root={focused:0,focus(){this.focused++;}};h.tree.props.ref.current=root;
  assert.equal(h.press('s'),false);assert.equal(h.saves,0);
  h.document.edit('say:加入分支 -clear;\nend;');h.wizard().props.onClose();h.render();
  globalThis.document.activeElement=h.body;await new Promise(resolve=>setTimeout(resolve,80));assert.equal(root.focused,1);
  assert.equal(h.press('s'),true);await flush();assert.equal(h.saves,1);assert.equal(h.document.getSnapshot().status,'saved');
});

test('body shortcuts leave fields, open dialogs, composition and unmounted editors alone',async()=>{
  const h=await harness();h.document.edit('say:草稿 -clear;\nend;');h.render();
  assert.equal(h.press('s',{}),false);h.setModal({});assert.equal(h.press('s'),false);h.setModal(null);
  h.press('s',h.body,{isComposing:true});assert.equal(h.press('s',h.body,{defaultPrevented:true}),true);
  await flush();assert.equal(h.saves,0);
  h.hooks.unmount();assert.equal(h.listeners.size,0);
});

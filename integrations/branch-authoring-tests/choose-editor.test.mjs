import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const load=name=>import(pathToFileURL(path.join(process.env.BRANCH_AUTHORING_BUNDLE,`${name}.mjs`)));
const {default:Choose}=await load('choose');
const {nativeRanges}=await load('native');
const {createBranchSession,commitBranchSession}=await load('branch');

// Render the production component and useValue hook; only React/Fluent host nodes are mocked.
class Hooks {
  slots=[];index=0;
  state(value){const i=this.index++;if(!(i in this.slots))this.slots[i]=typeof value==='function'?value():value;return[this.slots[i],next=>{this.slots[i]=typeof next==='function'?next(this.slots[i]):next;}];}
  render(component,props){this.index=0;globalThis.__branchHooks=this;return component(props);}
}
function all(node,predicate){
  if(!node||typeof node!=='object')return[];
  if(Array.isArray(node))return node.flatMap(child=>all(child,predicate));
  return[...(predicate(node)?[node]:[]),...all(node.props?.children,predicate)];
}
function harness(content,args=[],rawContent=false){
  const hooks=new Hooks();const submitted=[];
  const sentence=nativeRanges(`choose:${content};`)[0];sentence.args=args;
  // Feed legacy content directly when checking this component's preservation contract.
  if(rawContent)sentence.content=content;
  const props={sentence,sceneLabels:['old','new','fallback'],onSubmit:value=>submitted.push(value),extraOptions:null};
  let tree;
  const render=()=>tree=hooks.render(Choose,props);render();
  const field=index=>all(tree,node=>node.type==='input'&&node.props['aria-label']===`选项 ${index} 名称`)[0];
  const name=(index,value)=>{field(index).props.onChange({target:{value}});render();};
  const blur=index=>field(index).props.onBlur();
  const target=(index,value,scene=false)=>{
    const dialogs=all(tree,node=>typeof node.type==='function'&&typeof node.props.onSelect==='function');
    const dialog=dialogs[index-1];const dialogTree=new Hooks().render(dialog.type,dialog.props);
    if(scene)all(dialogTree,node=>node.type==='choose-file')[0].props.onChange({name:value});
    else all(dialogTree,node=>node.type==='button'&&node.props.children===value)[0].props.onClick();
    render();
  };
  return{render,field,name,blur,target,submitted,props,get tree(){return tree;},get content(){return nativeRanges(submitted.at(-1))[0].content;}};
}

test('production Choose renames generated conditional choices without dropping hide or disable prefixes',()=>{
  const generated=commitBranchSession('end;',0,createBranchSession('end;',0),{options:[
    {text:'月台',speaker:'',dialogue:'月台对白',condition:{variable:'trust',operator:'>=',value:5,mode:'hide'}},
    {text:'售票处',speaker:'',dialogue:'售票处对白',condition:{variable:'ticket',operator:'==',value:1,mode:'disable'}},
    {text:'留下',speaker:'',dialogue:'留下对白'},
  ]});
  const content=nativeRanges(generated.source).find(sentence=>sentence.commandRaw==='choose').content;
  const h=harness(content);
  assert.equal(h.field(1).props.value,'月台');assert.equal(h.field(2).props.value,'售票处');assert.equal(h.field(3).props.value,'留下');
  const notes=all(h.tree,node=>typeof node.props?.['aria-label']==='string'&&node.props['aria-label'].endsWith(' 条件'));
  assert.equal(notes.length,2);
  assert.equal(all(notes[0],node=>node.type==='code')[0].props.children,'(trust>=5)');
  assert.equal(all(notes[1],node=>node.type==='code')[0].props.children,'[ticket==1]');
  h.name(1,'走向月台');h.blur(1);h.name(2,'走到售票处');h.blur(2);
  assert.equal(h.content,content.replace('->月台:', '->走向月台:').replace('->售票处:', '->走到售票处:'));
});

test('label and scene picker changes preserve the exact existing compound condition and visible name',()=>{
  const prefix='( trust >= 5 )[ ticket == 1 ]->';
  const h=harness(`${prefix}月台:old|留下:fallback`,[{key:'defaultChoose',value:2},{key:'next',value:true}]);
  h.name(1,'另一月台');h.blur(1);assert.equal(h.content,`${prefix}另一月台:old|留下:fallback`);
  h.target(1,'new');assert.equal(h.content,`${prefix}另一月台:new|留下:fallback`);
  h.target(1,'章节/站台.txt',true);assert.equal(h.content,`${prefix}另一月台:章节/站台.txt|留下:fallback`);
  const sentence=nativeRanges(h.submitted.at(-1))[0];
  assert.ok(sentence.args.some(arg=>arg.key==='defaultChoose'&&arg.value===2));
  assert.ok(sentence.args.some(arg=>arg.key==='next'&&arg.value===true));
});

test('escaped native option delimiters and colon text inside a condition survive editing another option',()=>{
  const first=String.raw`(code=="a:b")->路\|口\:旁:old`;
  const h=harness(`${first}|留下:fallback`,[],true);
  assert.equal(all(h.tree,node=>node.type==='input').length,2);
  assert.equal(h.field(1).props.value,String.raw`路\|口\:旁`);
  h.name(2,'返回');h.blur(2);assert.equal(h.submitted.at(-1),`choose:${first}|返回:fallback;`);
  h.target(1,'new');assert.equal(h.submitted.at(-1),`choose:${first.slice(0,-3)}new|返回:fallback;`);
});

test('ambiguous multiple-arrow options stay read-only and byte-preserved when neighboring choices change',()=>{
  const first='(trust>=5)->旧名->历史尾段:old';const h=harness(`${first}|留下:fallback`);
  assert.equal(h.field(1),undefined);assert.equal(h.field(2).props.value,'留下');
  assert.equal(all(h.tree,node=>node.type==='code')[0].props.children,first);
  assert.ok(all(h.tree,node=>node.type==='span'&&String(node.props.children).includes('源码模式编辑')).length);
  h.name(2,'继续等待');h.blur(2);assert.equal(h.content,`${first}|继续等待:fallback`);
});

test('default selection, insertion and deletion retain conditional prefixes on the remaining choices',()=>{
  const h=harness('(trust>=5)->月台:old|留下:fallback');
  all(h.tree,node=>node.type==='checkbox')[1].props.onChange(null,{checked:true});h.render();
  assert.equal(h.content,'(trust>=5)->月台:old|留下:fallback');
  const creator=all(h.tree,node=>node.props?.creating)[0];
  const instance=new Hooks();
  const render=()=>instance.render(creator.type,creator.props);
  const edit=value=>all(render(),node=>node.props?.['aria-label']==='选项名称')[0].props.onChange(null,{value});
  const select=()=>all(render(),node=>node.type==='button'&&node.props.children==='new')[0].props.onClick();
  const writes=h.submitted.length;
  select();edit('不可|分隔');select();
  assert.equal(h.submitted.length,writes);
  edit('下一步');select();h.render();
  assert.equal(h.field(3).props.value,'下一步');assert.equal(h.content,'(trust>=5)->月台:old|留下:fallback|下一步:new');
  all(h.tree,node=>node.type==='button'&&node.props['aria-label']==='删除选项 2')[0].props.onClick();h.render();
  assert.equal(h.content,'(trust>=5)->月台:old|下一步:new');
  assert.equal(nativeRanges(h.submitted.at(-1))[0].args.some(arg=>arg.key==='defaultChoose'),false);
});

test('renaming a choice never changes a destination or leaks rejected text into another edit', () => {
  for (const value of ['新名称:补充','分隔|更多','前->后','{var}','文 -next','x;y','   ','', 'a\\b', '下一\n行']) {
    const h = harness('(flag==1)->原名:old|稍后:fallback');
    h.name(1, value); h.blur(1); h.render();
    assert.equal(h.submitted.length, 0, value);
    assert.ok(h.field(1).props['aria-invalid'], value);
    h.name(2, '返回'); h.blur(2);
    assert.equal(h.content, '(flag==1)->原名:old|返回:fallback');
    h.target(1,'new');
    assert.equal(h.content, '(flag==1)->原名:new|返回:fallback');
    h.name(1, '已修正'); h.blur(1);
    assert.equal(h.content, '(flag==1)->已修正:new|返回:fallback');
  }
});

test('dotted labels and unsafe scene paths are rejected, existing escaped choices are untouched on blur', () => {
  const h = harness('名称:old');
  const button = all(h.tree,node => node.props?.['aria-label']==='删除选项 1')[0];
  assert.equal(button.props.disabled, true);
  button.props.onClick();
  const dialog = all(h.tree, node => typeof node.type === 'function' && typeof node.props.onSelect === 'function')[0];
  const instance = new Hooks();
  const render = () => instance.render(dialog.type, dialog.props);
  const field = () => all(render(),node => node.props?.placeholder === '输入标签名')[0];
  for (const value of ['a.b', 'a|b', 'a->b', '../a', 'x:y']) {
    field().props.onChange(null,{value});
    field().props.onKeyDown({ key: 'Enter' });
    assert.equal(all(render(), el => el.props?.children === '使用此标签')[0].props.disabled, true);
  }
  for (const path of ['路径/未完;结.txt','a->b.txt','../a.txt']) h.target(1, path, true);
  assert.deepEqual(h.submitted, []);
  field().props.onChange(null,{value: '场景一'});
  field().props.onKeyDown({key: 'Enter'});
  assert.equal(h.content, '名称:场景一');
  const escaped = harness('路\\|口\\:旁:old|另一项:fallback', [], true);
  escaped.blur(1);
  assert.equal(escaped.submitted.length, 0);
  assert.ok(!escaped.field(1).props['aria-invalid']);
});

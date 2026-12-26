import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadRuntimeHarness } from '../integrated-story-demo/runtime-harness.mjs';
const load=name=>import(pathToFileURL(path.join(process.env.BRANCH_AUTHORING_BUNDLE,`${name}.mjs`)));
const {createBranchSession,commitBranchSession,validateBranchInput,describeSceneLabels}=await load('branch');
const {nativeRanges}=await load('native');
const {inspectSceneIdentity}=await load('identity');
const {SceneDocument}=await load('document');
const data=(count=2)=>({options:Array.from({length:count},(_,i)=>({text:`选择${i+1}`,speaker:i?'羽':'林',dialogue:`路线${i+1}的唯一对白。`})),mergeSpeaker:'',mergeDialogue:'各路线回到同一处。'});
const generator=()=>{let i=0;return()=>`branch_test_${++i}`;};
const commit=(source='',input=data(),overrides={})=>commitBranchSession(source,0,{...createBranchSession(source,0),...overrides},input,generator(),()=> 'branch_route');
const multiData=(count=2,lineCount=2,mergeCount=2)=>({
  options:Array.from({length:count},(_,route)=>({text:`路线${route+1}`,dialogues:Array.from({length:lineCount},(_,line)=>({speaker:line%2?'':'角色'+route,dialogue:`路线${route+1}第${line+1}句。`}))})),
  mergeDialogues:Array.from({length:mergeCount},(_,line)=>({speaker:line%2?'林':'',dialogue:`共同第${line+1}句。`}))
});

test('only unambiguous wizard targets get display names, always bound to original keys and current lines', () => {
  const prefix = 'mn_branch_' + 'a'.repeat(32);
  const first = prefix + '_1', merge = prefix + '_merge', literal = '分支 1 · 第 4 行';
  const labels = [first, merge, '自定义', prefix + '_15', '  '].map((content, index) => ({ content, startLine: index + 3 }));
  const { sceneLabels, labelNames } = describeSceneLabels(labels);
  assert.deepEqual(sceneLabels, [first, merge, '自定义', prefix + '_15']);
  assert.deepEqual([...labelNames], [[first, literal], [merge, '汇合点 · 第 5 行']]);
  for (const content of [first, literal]) {
    const ambiguous = describeSceneLabels([...labels, {content, startLine: 40}]);
    assert.equal(ambiguous.labelNames.has(first), false);
    assert.equal(ambiguous.labelNames.has(merge), true);
  }
  assert.equal(describeSceneLabels([{content:first, startLine:1}]).labelNames.get(first), '分支 1 · 第 2 行');
});

test('insertion menu uses readable branch targets without substituting the source or authored dialogue', () => {
  const original = 'end;';
  const created = commitBranchSession(original, 0, createBranchSession(original, 0), data(), generator());
  const source = created.source;
  assert.match(source, /mn_branch_[0-9a-f]{32}_merge/);
  const session = createBranchSession(source, 1);
  const titles = session.insertionPoints.map(p => p.title).join('\n');
  assert.doesNotMatch(titles, /mn_branch_|结束游戏 end/);
  assert.match(titles, /分支 1/);
  assert.match(titles, /汇合点/);
  assert.equal(session.source, source);
  const literal = 'mn_branch_' + 'a'.repeat(32) + '_1';
  assert.match(createBranchSession('say:' + literal + ';', 0).insertionPoints[0].title, /mn_branch_/);
});

test('empty scene creates all native statements with unique identities and a playable ending',()=>{
  const result=commit();
  assert.equal(result.nodeIds.length,10);
  const identity=inspectSceneIdentity(result.source,nativeRanges(result.source));
  assert.equal(identity.diagnostics.length,0);
  assert.equal(new Set(identity.nodes.map(node=>node.nodeId)).size,10);
  assert.deepEqual(result.labels,['branch_route_1','branch_route_2']);
  const sentences=nativeRanges(result.source);
  assert.equal(sentences.find(s=>s.commandRaw==='choose').content,'选择1:branch_route_1|选择2:branch_route_2');
  assert.equal(sentences.filter(s=>s.commandRaw==='end').length,1);
});

test('insertion before an existing end preserves BOM CRLF comments unknown commands and original identities byte for byte',()=>{
  const source='\uFEFF; 作者原注释\r\ncustomPlugin:opaque -unknown=value; do not rewrite\r\nsay:原对白 -speaker=甲; @makenovel-node original\r\n; @makenovel-node old-end\r\nend; 原结束注释\r\n';
  const result=commit(source);
  const head=source.slice(0,source.indexOf('; @makenovel-node old-end'));
  const tail=source.slice(head.length);
  assert.ok(result.source.startsWith(head));
  assert.ok(result.source.endsWith(tail));
  assert.doesNotMatch(result.source.replace(/\r\n/g,''),/\n/);
  const identity=inspectSceneIdentity(result.source,nativeRanges(result.source));
  assert.equal(identity.nodes.find(n=>n.nodeId==='old-end').markerKind,'standalone');
  assert.ok(identity.nodes.some(n=>n.nodeId==='original'));
});

test('continuing from a written line inserts after its whole statement but never past an ending',()=>{
  const at=(source,line)=>createBranchSession(source,0,line,'after').beforeLine;
  const source='say:第一句\n  -speaker=林;\nsay:第二句;\nend;';
  assert.equal(at(source,0),2);assert.equal(at(source,1),2);assert.equal(at(source,2),3);assert.equal(at(source,3),3);
  assert.equal(at('say:只有一句;',0),null);assert.equal(at('',undefined),null);
  assert.equal(at('say:甲;\nchoose:去:road;\nlabel:road;\nend;',1),1);
  const result=commitBranchSession(source,0,createBranchSession(source,0,0,'after'),data(),generator(),()=>'branch_route');
  assert.ok(result.source.indexOf('第一句')<result.source.indexOf('choose:'));
  assert.ok(result.source.indexOf('choose:')<result.source.indexOf('第二句'));
});

test('preferred native insertion point is explicit and mid-continuation points resolve to the complete statement',()=>{
  const source='say:第一句\n  -speaker=林;\nend;';
  const session=createBranchSession(source,2,1);
  assert.equal(session.beforeLine,0);
  assert.match(session.insertionPoints[0].title,/第 1 行之前/);
  assert.equal(createBranchSession(source,2).beforeLine,2);
  assert.match(session.insertionPoints.at(-1).title,/可能使此处不可达/);
});

test('comment-only scene preserves comments and receives an end, while existing scene end is never duplicated',()=>{
  const result=commit('; 保留注释\n');
  assert.ok(result.source.startsWith('; 保留注释\n'));
  assert.equal(result.statements.at(-1),'end;');
  assert.equal(commit('end;').statements.includes('end;'),false);
});

test('merge dialogue is optional and a blank speaker produces an explicit narrator line',()=>{
  const input=data();input.mergeDialogue='';input.options[1].speaker='';
  const result=commit('',input);
  assert.equal(result.statements.length,9);
  const narrator=nativeRanges(result.source).find(s=>s.content===input.options[1].dialogue);
  assert.deepEqual(narrator.args,[{key:'clear',value:true}]);
});

test('label collision retries the entire label group without altering an existing label',()=>{
  const source='label:taken_2;\nend;';let calls=0;
  const result=commitBranchSession(source,0,createBranchSession(source,0),data(),generator(),()=>++calls===1?'taken':'free');
  assert.equal(calls,2);assert.deepEqual(result.labels,['free_1','free_2']);
  assert.equal(nativeRanges(result.source).filter(s=>s.commandRaw==='label'&&s.content==='taken_2').length,1);
});

test('duplicate node factory, exhausted label collisions and invalid label generators reject the whole result',()=>{
  assert.throws(()=>commitBranchSession('',0,createBranchSession('',0),data(),()=> 'same',()=> 'new'),/重复/);
  const source='label:occupied_merge;';
  assert.throws(()=>commitBranchSession(source,0,createBranchSession(source,0),data(),generator(),()=> 'occupied'),/冲突/);
  assert.throws(()=>commitBranchSession('',0,createBranchSession('',0),data(),generator(),()=> 'bad:target'),/合法/);
});

test('stale source or history cannot apply even if later content looks equivalent',()=>{
  const session=createBranchSession('end;',5);
  assert.throws(()=>commitBranchSession('say:changed;',5,session,data()),/改变/);
  assert.throws(()=>commitBranchSession('end;',6,session,data()),/改变/);
  assert.throws(()=>commitBranchSession('end;',5,{...session,beforeLine:999},data()),/失效/);
});

test('invalid existing identities and malformed source cannot be a wizard baseline',()=>{
  assert.throws(()=>createBranchSession('say:a; @makenovel-node same\nsay:b; @makenovel-node same',0),/错误|身份/);
  assert.throws(()=>createBranchSession('say:bad\rbroken;',0),/错误/);
});

test('visible option and dialogue text cannot inject native commands arguments or labels',()=>{
  for(const bad of ['甲|乙','甲:别处','甲; comment','甲\\乙','甲 -when=false','<span>甲</span>']){
    const input=data();input.options[0].text=bad;assert.throws(()=>validateBranchInput(input),/不能含/);
  }
  for(const bad of ['你好;end','你好 -next','你好\nend;','none']){
    const input=data();input.options[0].dialogue=bad;assert.throws(()=>validateBranchInput(input),/脚本分隔符|单行/);
  }
  for(const bad of ['林 -next','林;comment','林\n羽']){
    const input=data();input.options[0].speaker=bad;assert.throws(()=>validateBranchInput(input),/脚本分隔符|单行/);
  }
});

test('blank duplicate excessive and ambiguous fields are rejected before any generation',()=>{
  for(const count of [0,1,5])assert.throws(()=>validateBranchInput(data(count)),/2 到 4/);
  const input=data();input.options[1].text=input.options[0].text;assert.throws(()=>validateBranchInput(input),/重复/);
  input.options[1].text=' ';assert.throws(()=>validateBranchInput(input),/请填写/);
  input.options[1].text='字'.repeat(101);assert.throws(()=>validateBranchInput(input),/100/);
  const noMerge=data();noMerge.mergeDialogue='';noMerge.mergeSpeaker='林';assert.throws(()=>validateBranchInput(noMerge),/对应对白/);
});

test('wizard text cannot silently become runtime variable interpolation',()=>{
  for(const field of ['text','speaker','dialogue']){
    const input=data();input.options[0][field]='{playerName}';assert.throws(()=>validateBranchInput(input),/变量替换/);
  }
  for(const field of ['mergeSpeaker','mergeDialogue']){
    const input=data();input[field]='{playerName}';assert.throws(()=>validateBranchInput(input),/变量替换/);
  }
});

test('one shared-draft transaction undoes and redoes the entire branch without transport writes',async()=>{
  const original='\uFEFF; 旧注释\r\nend;\r\n';let saves=0;
  const document=new SceneDocument({read:async()=>({text:original,revision:'a'.repeat(64)}),save:async text=>{saves++;return{text,revision:'b'.repeat(64)};}},{read:()=>null,write:()=>{},clear:()=>{}});
  await document.load();const session=createBranchSession(document.getSnapshot().text,document.getSnapshot().historyVersion);
  const result=commitBranchSession(original,document.getSnapshot().historyVersion,session,data(),generator(),()=> 'draft_route');
  document.edit(result.source,{resyncControls:true});
  assert.equal(saves,0);assert.equal(document.getSnapshot().status,'dirty');
  assert.equal(document.undo(),true);assert.equal(document.getSnapshot().text,original);assert.equal(document.getSnapshot().canUndo,false);
  assert.equal(document.redo(),true);assert.equal(document.getSnapshot().text,result.source);
  await document.save();assert.equal(saves,1);assert.equal(document.getSnapshot().status,'saved');
});

test('multi-line routes and merge preserve ordered per-line speakers, explicit narration and all distinct identities',()=>{
  const input=multiData(4,8,8);const original=JSON.stringify(input);const result=commit('',input);
  assert.equal(JSON.stringify(input),original);
  const sentences=nativeRanges(result.source);const sayings=sentences.filter(s=>s.commandRaw==='say');
  const expected=[...input.options.flatMap(option=>option.dialogues),...input.mergeDialogues];
  assert.equal(sayings.length,40);
  assert.deepEqual(sayings.map(s=>s.content),expected.map(line=>line.dialogue));
  for(let index=0;index<expected.length;index++) assert.deepEqual(sayings[index].args,
    expected[index].speaker?[{key:'speaker',value:expected[index].speaker}]:[{key:'clear',value:true}]);
  const identity=inspectSceneIdentity(result.source,sentences);
  assert.equal(identity.diagnostics.length,0);assert.equal(identity.nodes.length,51);
  assert.equal(new Set(identity.nodes.map(node=>node.nodeId)).size,51);
});

test('legacy single-line input normalizes to arrays and modern zero-line merge resumes the original scene',()=>{
  const legacy=validateBranchInput(data());
  assert.deepEqual(legacy.options[0].dialogues,[{speaker:'林',dialogue:'路线1的唯一对白。'}]);
  assert.deepEqual(legacy.mergeDialogues,[{speaker:'',dialogue:'各路线回到同一处。'}]);
  const source='say:原尾 -clear; @makenovel-node old-tail\nend; @makenovel-node old-end\n';
  const session={...createBranchSession(source,0),beforeLine:0};
  const result=commitBranchSession(source,0,session,multiData(2,1,0),generator(),()=> 'no_merge_line');
  assert.equal(result.statements.filter(s=>s.startsWith('say:')).length,2);
  assert.equal(result.statements.includes('end;'),false);assert.ok(result.source.endsWith(source));
});

test('each route requires one to eight lines and merge allows zero to eight with no partial validation',()=>{
  for(const count of [0,9]){const input=multiData();input.options[1].dialogues=Array.from({length:count},()=>({speaker:'',dialogue:'合法'}));assert.throws(()=>validateBranchInput(input),/1 到 8/);}
  const input=multiData();input.mergeDialogues=Array.from({length:9},()=>({speaker:'',dialogue:'合法'}));assert.throws(()=>validateBranchInput(input),/0 到 8/);
  for(const malformed of [null,{},'对白',[null]]){const bad=multiData();bad.options[0].dialogues=malformed;assert.throws(()=>validateBranchInput(bad),/句对白|内容无效/);}
  for(const malformed of [null,{},'对白',[null]]){const bad=multiData();bad.mergeDialogues=malformed;assert.throws(()=>validateBranchInput(bad),/句对白|内容无效/);}
});

test('later route and merge lines retain the same exact text and injection validation as the first line',()=>{
  for(const slot of ['route','merge'])for(const bad of ['','hello;end','hello -next','line\nbreak','{unsafe}']){
    const input=multiData();const line=slot==='route'?input.options[1].dialogues[1]:input.mergeDialogues[1];line.dialogue=bad;
    assert.throws(()=>validateBranchInput(input),/请填写|脚本分隔符|单行|变量替换/);
  }
  for(const slot of ['route','merge'])for(const bad of ['甲 -next','甲;end','甲\n乙','{unsafe}']){
    const input=multiData();const line=slot==='route'?input.options[1].dialogues[1]:input.mergeDialogues[1];line.speaker=bad;
    assert.throws(()=>validateBranchInput(input),/脚本分隔符|单行|变量替换/);
  }
});

const runtime=await loadRuntimeHarness();
for(const count of [2,4])for(let option=0;option<count;option++)test(`production executor follows only selected route ${option+1}/${count}, then merge and end`,async()=>{
  const result=commit('',data(count));const h=runtime.reset(new Map([['game/scene/start.txt',result.source]]));
  await runtime.advance();assert.ok(h.choice);
  await runtime.choose(option);
  assert.deepEqual(h.dialogues,[`路线${option+1}的唯一对白。`]);
  await runtime.advance();assert.deepEqual(h.dialogues,[`路线${option+1}的唯一对白。`,'各路线回到同一处。']);
  await runtime.advance();assert.equal(h.ended,true);assert.equal(h.errors.length,0);
});

for(let option=0;option<4;option++)test(`production executor runs all eight lines in route ${option+1}/4 and all eight merge lines in order`,async()=>{
  const input=multiData(4,8,8);const result=commit('',input);const h=runtime.reset(new Map([['game/scene/start.txt',result.source]]));
  await runtime.advance();await runtime.choose(option);
  const expected=[...input.options[option].dialogues,...input.mergeDialogues].map(line=>line.dialogue);
  for(let index=1;index<expected.length;index++){assert.deepEqual(h.dialogues,expected.slice(0,index));await runtime.advance();}
  assert.deepEqual(h.dialogues,expected);await runtime.advance();assert.equal(h.ended,true);assert.deepEqual(h.errors,[]);
});

function nestedBranch(){
  const original='\uFEFF; 保留作者原文\r\nsay:原剧情结尾。 -clear; @makenovel-node original-tail\r\nend; @makenovel-node original-end\r\n';
  const ids=generator();const outer=multiData();
  let result=commitBranchSession(original,0,{...createBranchSession(original,0),beforeLine:1},outer,ids,()=> 'outer_route');
  const outerSource=result.source;const outerIds=result.nodeIds;let source=outerSource;const innerInputs=[];
  for(let route=0;route<2;route++){
    const input=multiData();
    for(let branch=0;branch<2;branch++)for(let line=0;line<2;line++)input.options[branch].dialogues[line].dialogue=`外${route+1}内${branch+1}第${line+1}句。`;
    input.mergeDialogues.forEach((line,index)=>line.dialogue=`外${route+1}内汇合第${index+1}句。`);
    const target=nativeRanges(source).find(sentence=>sentence.content===outer.options[route].dialogues[1].dialogue);
    const session=createBranchSession(source,route+1,target.startLine);
    result=commitBranchSession(source,route+1,session,input,ids,()=> `inner_${route}`);source=result.source;innerInputs.push(input);
  }
  return{original,outerSource,source,outer,outerIds,innerInputs};
}

test('nested insertions preserve outer statements and identities, BOM CRLF original tail and use separate merge labels',()=>{
  const result=nestedBranch();
  assert.ok(result.source.startsWith('\uFEFF; 保留作者原文\r\n'));
  assert.ok(result.source.endsWith(result.original.slice(result.original.indexOf('say:原剧情结尾。'))));
  assert.doesNotMatch(result.source.replace(/\r\n/g,''),/[\r\n]/);
  const ranges=nativeRanges(result.source);const identity=inspectSceneIdentity(result.source,ranges);
  assert.equal(identity.diagnostics.length,0);assert.equal(new Set(identity.nodes.map(node=>node.nodeId)).size,identity.nodes.length);
  for(const id of result.outerIds)assert.ok(identity.nodes.some(node=>node.nodeId===id));
  for(const line of result.outerSource.split('\r\n'))if(line.trim())assert.ok(result.source.split('\r\n').includes(line));
  assert.equal(ranges.filter(s=>s.commandRaw==='choose').length,3);assert.equal(ranges.filter(s=>s.commandRaw==='end').length,1);
});

for(let outer=0;outer<2;outer++)for(let inner=0;inner<2;inner++)test(`production nested route ${outer+1}/${inner+1} resumes its own outer route and original continuation`,async()=>{
  const result=nestedBranch();const h=runtime.reset(new Map([['game/scene/start.txt',result.source]]));
  await runtime.advance();await runtime.choose(outer);
  assert.deepEqual(h.dialogues,[result.outer.options[outer].dialogues[0].dialogue]);
  await runtime.advance();assert.ok(h.choice);await runtime.choose(inner);
  const expected=[result.outer.options[outer].dialogues[0].dialogue,
    ...result.innerInputs[outer].options[inner].dialogues.map(line=>line.dialogue),
    ...result.innerInputs[outer].mergeDialogues.map(line=>line.dialogue),
    result.outer.options[outer].dialogues[1].dialogue,...result.outer.mergeDialogues.map(line=>line.dialogue),'原剧情结尾。'];
  for(let index=2;index<expected.length;index++){assert.deepEqual(h.dialogues,expected.slice(0,index));await runtime.advance();}
  assert.deepEqual(h.dialogues,expected);await runtime.advance();assert.equal(h.ended,true);assert.deepEqual(h.errors,[]);
});

test('a multi-line nested insertion is one undoable edit over existing routes and never saves implicitly',async()=>{
  const initial=commit('',multiData()).source;let saves=0;
  const document=new SceneDocument({read:async()=>({text:initial,revision:'a'.repeat(64)}),save:async text=>{saves++;return{text,revision:'b'.repeat(64)};}},{read:()=>null,write:()=>{},clear:()=>{}});
  await document.load();const target=nativeRanges(initial).find(sentence=>sentence.content==='路线1第2句。');const snapshot=document.getSnapshot();
  const result=commitBranchSession(initial,snapshot.historyVersion,createBranchSession(initial,snapshot.historyVersion,target.startLine),multiData(2,3,2),(()=>{let i=0;return()=>`nested_id_${++i}`;})(),()=> 'nested_once');
  document.edit(result.source,{resyncControls:true});assert.equal(saves,0);
  assert.equal(document.undo(),true);assert.equal(document.getSnapshot().text,initial);assert.equal(document.getSnapshot().canUndo,false);
  assert.equal(document.redo(),true);assert.equal(document.getSnapshot().text,result.source);
});

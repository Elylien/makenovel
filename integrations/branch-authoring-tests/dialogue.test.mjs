import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(path.join(process.env.BRANCH_AUTHORING_BUNDLE, name + '.mjs')));
const { createDialogueSession, commitDialogueSession } = await load('dialogue');
const { nativeRanges } = await load('native');
const { inspectSceneIdentity } = await load('identity');
const { readAiBranchAuthoring, writeAiBranchAuthoring } = await load('aiAuthoring');
const { parseAiBranch } = await load('aiProtocol');
const { describeSceneLabels } = await load('branch');
const makeId = () => 'mn_talk_' + '87'.repeat(16);
const old = '\uFEFF; 开始\r\n; @makenovel-node original\r\nend; 保留';
const form = () => ({
  speaker:'角色甲', context:'场景含有 {对象}; "名称" -标签和 $1。', scope:'只聊本场景。',
  exitText:'结束对话', farewell:'再见。',
  topics:['甲','乙'].map((letter,index) => ({
    title:'选项'+letter, intent:'询问'+letter, motion:index?'up':'left',
    figure:'图 50%25%23'+letter+'.svg', replies:[1,2,3].map(n=>'第'+n+'轮回复'+letter+'。'),
  })),
});
const insert = (text = old, input = form()) => commitDialogueSession(text, 3, createDialogueSession(text,3), input, makeId);
const ids = source => inspectSceneIdentity(source,nativeRanges(source)).nodes.map(row=>row.nodeId);

test('native dialogue rounds have unique ordinary labels, ID-preserving edits and one unconditional exit', () => {
  const {source, startLine, id} = insert();
  assert(source.startsWith('\uFEFF; 开始\r\nlabel:'));
  assert(source.endsWith(old.slice(old.indexOf('; @'))));
  assert.doesNotMatch(source, /(?<!\r)\n/);
  const rows = nativeRanges(source);
  const choose = rows.filter(row=>row.commandRaw==='choose');
  assert.equal(choose.length,3);
  const labels = rows.filter(row=>row.commandRaw==='label');
  assert.equal(new Set(ids(source)).size,ids(source).length);
  assert.equal(new Set(labels.map(row=>row.content)).size,choose.length * 3 + 1);
  assert.match(describeSceneLabels(labels).labelNames.get(id+'_r2_a'),/第 2 轮 · 话题 1/);
  for (const [r,row] of choose.entries()) {
    const targets = row.content.split('|').map(item=>item.split(':')[1]);
    assert.deepEqual(targets, [id+'_r'+(r+1)+'_a',id+'_r'+(r+1)+'_b',id+'_exit']);
    const policy = parseAiBranch(row.args.find(arg=>arg.key==='aiBranch').value,targets);
    assert.equal(policy.context,form().context);
    assert.deepEqual(policy.routes.map(item=>item.id),['topic_a','topic_b']);
    assert.match(readAiBranchAuthoring(source,row.startLine).problem,/编辑短对话/);
    assert.throws(()=>writeAiBranchAuthoring(source,row.startLine,null),/编辑短对话/);
  }
  assert.equal(startLine,choose[0].startLine);
  const session = createDialogueSession(source,4,undefined,choose[2].startLine);
  assert.deepEqual(session.existing.input,form());
  const updated = form();
  updated.topics[1].replies[2]='修改后的答复。';
  const edit = commitDialogueSession(source,4,session,updated);
  assert.equal(edit.source,source.replace('第3轮回复乙。','修改后的答复。'));
  assert.deepEqual(ids(edit.source),ids(source));
  assert.throws(()=>commitDialogueSession(source,5,session,updated),/场景已变化/);
  assert.throws(()=>commitDialogueSession(source+' ',4,session,updated),/场景已变化/);
  for(const hand of [source.replace('第3轮回复乙。','手写。; 批注'),source.replace(' -duration=360',' -duration=359'),
    source.replace('jumpLabel:', 'say:额外指令;\r\njumpLabel:')]) {
    assert.throws(()=>createDialogueSession(hand,4,undefined,startLine),/手动修改/);
  }
});

test('blank, no-image and single-turn scripts remain ordinary offline plays', () => {
  const input=form();
  for (const topic of input.topics) Object.assign(topic,{figure:'',motion:'still',replies:topic.replies.slice(0,1)});
  for (const text of ['', '\uFEFF', '; 注释\n']) {
    const {source,startLine}=insert(text,input);
    assert.doesNotMatch(source,/setTransform:|changeFigure:/);
    assert.equal(nativeRanges(source).filter(row=>row.commandRaw==='end').length,1);
    assert.deepEqual(createDialogueSession(source,1,undefined,startLine).existing.input,input);
  }
});

test('starting a new conversation from a reply cannot split a different conversation', () => {
  const a = insert();
  const selected = a.startLine + 4;
  const session = createDialogueSession(a.source,4,selected);
  assert.equal(session.beforeLine,a.startLine - 1);
  assert(!session.insertionPoints.some(point=>point.line===selected));
  const otherId = () => 'mn_talk_' + 'a1'.repeat(16);
  assert.throws(()=>commitDialogueSession(a.source,4,{ ...session,beforeLine:selected },form(),otherId),/插入位置/);
  const b = commitDialogueSession(a.source,4,session,form(),otherId);
  const node = inspectSceneIdentity(b.source,nativeRanges(b.source)).nodes.find(node=>node.nodeId===a.id+'-r1-choose');
  assert(node.startLine > b.startLine);
  for (const line of [node.startLine,b.startLine]) {
    assert.deepEqual(createDialogueSession(b.source,5,undefined,line).existing.input,form());
  }
});

test('the compiler rejects injected actions, missing replies, nonlocal assets and ambiguous exits', () => {
  for(const patch of [{title:'选项乙'}, {title:'结束对话'}, {title:'转向:标签'}, {title:'a|b'}, {title:'a->b'},
    {title:'{choice}'}, {intent:''}, {intent:'询问乙'}, {figure:'../a.svg'}, {figure:'%2e%2e/a.png'}, {figure:'http://a/b.png'},
    {figure:'a%2fb.png'}, {figure:'a.svg -next'}, {figure:''}, {motion:'unknown'}, {replies:['甲','乙']},
    {replies:['甲','乙','']}, {replies:['甲','乙','a'.repeat(241)]}, {replies:['甲','乙','ok;end;']}]) {
    const input=form();Object.assign(input.topics[0],patch);
    assert.throws(()=>insert(old,input),JSON.stringify(patch));
  }
  assert.throws(()=>insert('label:'+makeId()+'_exit;\nend;'),/标签已存在/);
});

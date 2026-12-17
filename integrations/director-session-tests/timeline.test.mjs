import test from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const load = name => import(pathToFileURL(path.join(process.env.DIRECTOR_SESSION_TEST_BUNDLE, name + '.mjs')));
const { createDirectorSession: open, commitDirectorSession: commit, directorStructuralActions } = await load('director');
const { stageTimeline, still, stageFrame, sampleGroup } = await load('timeline');
const { stageCue, progressAt } = await load('cues');
const { writePose, stageMark, alignMark } = await load('layout');
const { editCue, appendCue, arrangeCue, placeActor, replaceActor } = await load('edits');
const { nativeRanges } = await load('graph');
const runtime = await load('runtimeParser');
const parser = new runtime.default(undefined, name => name, runtime.ADD_NEXT_ARG_LIST, runtime.SCRIPT_CONFIG);
const project = '作品#1%';
const timeline = s => stageTimeline(s, project);
const add = (s, input) => appendCue(s, project, input);
const update = (s,id,input) => editCue(s,project,id,input);
const order = (s,id,dir) => arrangeCue(s,project,id,dir);
const key = 'fig-left';
const base = { x: 0, y: 0, scale: 1, zIndex: 0 };
const offset = { ...base, x: 480, y: 220, scale: .75 };
const prelude = 'changeFigure:a.png -left -next;\r\nchangeFigure:b.png -right -next;\r\n';
const scene = (previous = '', current = 'say:正文;') => open(previous + current, previous.split('\n').length - 1, 1);
const approx = (a,b,delta=.001) => assert.ok(Math.abs(a-b)<delta, a+' vs '+b);

test('two actors share a group, an appended motion keeps its entry visible, then plays and holds its destination', () => {
  const start = scene();
  const a = add(start, { kind: 'enter', path: 'a.png', position: 'left' });
  const b = add(a.session, { kind: 'enter', path: 'b.png', position: 'right' });
  const move = add(b.session, { kind: 'move', key });
  const session = update(move.session, move.id, { pose: offset, duration: 700, ease: 'linear' });
  const track = timeline(session);
  assert.deepEqual(track.rows.map(r => r.cue.kind), ['enter','enter','wait','move']);
  assert.deepEqual(track.rows.map(r => r.start), [0,0,0,200]);
  assert.deepEqual(track.groups.map(g => g.span), [200,700]);
  assert.equal(track.total, 900);
  assert.equal(track.incomplete, false);
  assert.equal(stageFrame(track,100).figures[0].opacity,.5);
  assert.equal(stageFrame(track,550).figures[0].pose.x,240);
  assert.equal(stageFrame(track,550).figures[1].pose.x,0);
  assert.deepEqual(stageFrame(track,900),still(track.final));
  assert.deepEqual(track.final.figures[0].pose,offset);
  assert.equal(track.final.figures[0].entryId,a.id);
  assert.equal(track.final.figures[0].poseId,move.id);
  const source = commit(start.source,1,session);
  const rows = parser.parse(source,'test','test.txt').sentenceList;
  assert.deepEqual(rows.slice(0,4).map(s => stageCue(s)), track.rows.map(r => r.cue));
  assert.deepEqual(timeline(open(source,4,2)).final,track.final);
  assert.equal(start.source,'say:正文;');
  assert.throws(() => commit(start.source,2,session), /主文档/);
});

test('single action playback starts from the same state as the segment, replay is seekable and repeatable', () => {
  const actor = scene(prelude + 'say:前文;\n');
  const move = add(actor, { kind: 'move', key });
  const track = timeline(update(move.session, move.id, { pose: offset, duration: 1000, ease: 'easeIn' }));
  const original = structuredClone(track);
  assert.equal(track.initial.figures.length,2);
  assert.equal(track.initial.figures[0].entryId,undefined);
  for (const ms of [0,2,200,700,1000,100,500,0,500]) {
    assert.deepEqual(stageFrame(track,ms,track.rows[0]), stageFrame(track,ms));
    assert.equal(stageFrame(track,ms).figures[0].pose.x,480 * (ms/1000) ** 2);
  }
  assert.deepEqual(track,original);
  assert.equal(progressAt('linear',-1),0);
  assert.equal(progressAt('easeOut',.5),.75);
  assert.equal(progressAt('easeInOut',.25),.125);
  assert.equal(progressAt('easeInOut',.75),.875);
  assert.equal(progressAt('easeIn',1.1),1);
});

test('typed edits retain inherited transforms, diff, custom identity and layer through the next dialogue', () => {
  const start = scene('changeFigure:a.png -id=actor -left -zIndex=4 -transform='+writePose(offset)+' -exitDuration=600;\nsay:前文;\n');
  const expression = add(start, { kind: 'expression', key: 'actor', path: '差分/%23%25%3B.png' });
  const move = add(expression.session,{ kind:'move',key:'actor' });
  const placed = update(move.session,move.id,{pose:{...offset,x:-220}});
  const row = timeline(placed).final.figures[0];
  assert.equal(row.file,'差分/%23%25%3B.png');
  assert.equal(row.pose.zIndex,4);
  assert.equal(row.pose.x,-220);
  assert.equal(row.position,'left');
  assert.equal(row.exitDuration,600);
  assert.ok(placed.source.includes('changeFigureDiff:'));
  assert.throws(()=>placeActor(placed,project,row,{...base,zIndex:1}), /层级/);
  assert.equal(timeline(scene(placed.source+'\n')).initial.figures[0].pose.x,-220);
  const off = add(placed,{kind:'exit',key:'actor'});
  const track = timeline(off.session);
  assert.equal(track.rows.at(-1).span,600);
  assert.equal(track.rows.at(-1).cue.duration,600);
  assert.equal(stageFrame(track,300,track.rows.at(-1)).figures[0].opacity,.5);
  assert.equal(track.final.figures.length,0);
  assert.deepEqual(track.rows.map(r=>r.cue.advance),['after','after','after']);
  assert.ok(placed.source.startsWith(start.source.split('say:正文;')[0]));
});

test('changing the last pose edits its move, zIndex still belongs to entry, expression stays independent', () => {
  const start = scene(prelude+'wait:200;\n');
  const move = add(start,{kind:'move',key});
  const expression = add(move.session,{kind:'expression',key,path:'happy.png'});
  const placed = placeActor(expression.session,project,timeline(expression.session).final.figures[0],{...offset,zIndex:3});
  const track = timeline(placed);
  assert.equal(track.rows[0].cue.pose.zIndex,3);
  assert.equal(track.rows[0].cue.pose.x,0);
  assert.equal(track.rows[3].cue.pose.x,480);
  assert.deepEqual(track.final.figures[0].pose,{...offset,zIndex:3});
  const swapped = replaceActor(placed,project,track.final.figures[0],'emotion.png');
  assert.equal(timeline(swapped).final.figures[0].file,'emotion.png');
  assert.ok(swapped.source.includes('changeFigure:a.png'));
  assert.equal(stageFrame(track,100,track.rows[4]).figures.length,3);
});

test('repeated entries preserve the existing position and layer in the segment and on the next line', () => {
  const one = 'changeFigure:a.png -left -zIndex=6 -transform='+writePose(offset)+' -continue;\n';
  const two = 'changeFigure:a.png -left -next;\n';
  const expected = { ...offset,zIndex:6 };
  assert.deepEqual(timeline(scene(one+two)).final.figures[0].pose,expected);
  assert.deepEqual(timeline(scene(one+two+'say:前文;\n')).initial.figures[0].pose,expected);
  const prior = timeline(scene(one+'changeFigure:a.png -left -zIndex=1;\nsay:前文;\n'));
  assert.deepEqual(prior.initial.figures[0].pose,{...offset,zIndex:1});
  const replacement = scene(one+'changeFigure:b.png -left -zIndex=6 -next;\n');
  const actor = timeline(replacement).final.figures[0];
  assert.throws(()=>replaceActor(replacement,project,actor,'a.png'),/立绘来源/);
});

test('move and reorder wait with inline and standalone IDs, retain BOM, notes and all line endings', () => {
  const source = '\uFEFFchangeFigure:a.png -left -next; 注释 ; @makenovel-node entry.one\r\n' +
    '; @makenovel-node wait.first\r\nwait:00400 -nobreak=false; 作者\r\nchangeFigure:b.png -right -next; 尾注\r\nsay:本句;';
  const initial = open(source,4,5);
  const id = 'wait.first';
  const edited = update(initial,id,{duration:901,nobreak:true});
  const swapped = order(edited,id,'down');
  assert.ok(swapped.source.startsWith('\uFEFFchangeFigure:a.png -left -next; 注释 ; @makenovel-node entry.one\r\nchangeFigure:b.png -right -next; 尾注\r\n'));
  assert.ok(swapped.source.includes('; @makenovel-node wait.first\r\nwait:901 -nobreak=true; 作者\r\n'));
  assert.equal(order(swapped,id,'up').source,edited.source);
  const removed = order(swapped,id,'remove');
  assert.ok(removed.source.endsWith('; 作者\r\nsay:本句;'));
  assert.equal(removed.source.includes('wait.first'),false);
  assert.equal(update(edited,id,{duration:400,nobreak:false}).source,source);
  assert.equal(initial.source,source);
});

test('a new wait can be edited, reordered, removed and undone without touching the active dialogue marker', () => {
  const initial = scene('changeFigure:a.png -left;\n; @makenovel-node text.1\n');
  const wait = add(initial,{kind:'wait',duration:450});
  const edited = update(wait.session,wait.id,{duration:700,nobreak:true});
  assert.equal(timeline(edited).rows.at(-1).cue.nobreak,true);
  const swapped = order(edited,wait.id,'up');
  assert.equal(timeline(swapped).rows[0].node.nodeId,wait.id);
  assert.equal(order(swapped,wait.id,'remove').source,initial.source);
  assert.ok(edited.source.endsWith('; @makenovel-node text.1\nsay:正文;'));
});

test('click, concurrent advance and completion are separate; short waiting settles the concurrent move early', () => {
  const start = scene('changeFigure:a.png -left;\n');
  const move = add(start,{kind:'move',key});
  const together = update(move.session,move.id,{pose:offset,duration:1200,advance:'with'});
  const wait = add(together,{kind:'wait',duration:400});
  const track = timeline(wait.session);
  assert.deepEqual(track.groups.map(g=>[g.start,g.input,g.span]),[[0,true,200],[200,false,400]]);
  assert.ok(track.rows[1].note.includes('提前'));
  assert.equal(stageFrame(track,600).figures[0].pose.x,480);
  assert.ok(stageFrame(track,599).figures[0].pose.x<120);
  assert.ok(stageFrame(track,400,track.rows[1]).figures[0].pose.x<120);
  const click = update(together,move.id,{advance:'input'});
  assert.equal(timeline(click).groups[1].input,true);
  const automatic = update(click,move.id,{advance:'after'});
  assert.equal(timeline(automatic).groups[1].input,false);
  assert.equal(automatic.source.includes('-continue=true'),true);
});

test('new zero waits and movements have a finite stopping state and no division by zero', () => {
  const start = scene('changeFigure:a.png -left -duration=0 -continue;\n');
  const wait = add(start,{kind:'wait',duration:0});
  const move = add(wait.session,{kind:'move',key});
  const track = timeline(update(move.session,move.id,{pose:offset,duration:0}));
  assert.equal(track.total,0);
  assert.deepEqual(stageFrame(track,0),still(track.final));
  assert.deepEqual(sampleGroup(track.groups.at(-1),0),still(track.final));
});

test('unrelated, indirect and malformed source remains read-only; never borrow pose from across a branch', () => {
  for (const raw of ['setTransform:{"position":{"x":2}} -target=actor;', 'setTransform:'+writePose(base)+' -parallel -target=fig-left;',
    'setTransform:'+writePose(base)+' -target={id};', 'setTransform:'+writePose(base)+' -target=bg-main;',
    'setTransform:'+writePose(base)+' -target=actor -duration=-5;', 'setTransform:'+writePose(base)+' -target=actor -ease=custom;',
    'changeFigure:a.png -left -right;', 'changeFigure:a.png -id={custom};', 'changeFigure:a.png -id=fig-left;',
    'changeFigure:a.png -next -continue;', 'changeFigure:a.png -unrecognized=6;', 'changeFigure:a.png -when=test;',
    'wait:500 -next;', 'wait:0.5;', 'setAnimation:jump -target=fig-left;']) {
    assert.equal(stageCue(nativeRanges(raw)[0]),null,raw);
  }
  const start = scene('changeFigure:a.png -left;\nchoose:一:a|二:b;\nlabel:a;\n');
  assert.equal(timeline(start).initial.figures.length,0);
  assert.equal(timeline(start).incomplete,true);
  assert.throws(()=>add(start,{kind:'move',key}), /先选择/);
});

test('comments, blank rows, sounds, missing targets and external edits cannot silently change motion dependencies', () => {
  for (const separator of ['; 独立注释','', 'bgm:file.ogg;', 'setAnimation:jump -target=fig-right;']) {
    const start = scene('changeFigure:a.png -left;\n'+separator+'\nwait:400;\n');
    const id = timeline(start).rows.at(-1).node.nodeId;
    assert.equal(directorStructuralActions(start,id,'timeline').canMoveUp,false,separator);
    assert.throws(()=>order(start,id,'up'));
  }
  const start = scene('changeFigure:a.png -left;\n');
  const move = add(start,{kind:'move',key});
  assert.throws(()=>order(move.session,move.id,'up'), /入场|立绘/);
  assert.throws(()=>order(move.session,timeline(move.session).rows[0].node.nodeId,'remove'), /入场|立绘/);
  assert.equal(timeline(move.session).incomplete,false);
  assert.throws(()=>commit(start.source+' ',1,move.session));
});

test('typed cue input rejects invalid flags, reserved targets, invalid paths and command injection', () => {
  const start = scene(prelude);
  for (const path of ['bad; say:abc.png','other.png -id=bad.png','file\nabc.png','../image.png','%2f.png','%2e%2E/a.png','a.png?x']) {
    assert.throws(()=>add(start,{kind:'expression',key,path}),Error,path);
  }
  assert.throws(()=>add(start,{kind:'enter',path:'other.png',position:'left'}),/已有/);
  assert.throws(()=>add(start,{kind:'wait',duration:NaN}));
  assert.throws(()=>add(start,{kind:'move',key:'not-here'}));
  const m = add(start,{kind:'move',key});
  for (const change of [{pose:{...base,x:Infinity}},{duration:-1},{duration:2.5},{duration:2**31},
    {advance:'run'},{ease:'__proto__'},{nobreak:true},{path:'bad.png'}]) {
    assert.throws(()=>update(m.session,m.id,change),Error,JSON.stringify(change));
  }
  assert.equal(timeline(m.session).rows.at(-1).cue.duration,500);
});

test('switching calibrated crops preserves the source pixel density and anchor on all three base positions', () => {
  const old = { width:400, height:1000, anchor:{x:144,y:330} };
  const next = { width:780, height:870, anchor:{x:482,y:173} };
  for (const position of ['left','','right']) {
    for (const pose of [offset,{...base,x:-50,y:79,scale:.5,zIndex:3}]) {
      const mark = stageMark(old,position,pose);
      const aligned = alignMark(old,next,position,pose);
      approx(pose.scale*1440/old.height,aligned.scale*1440/next.height);
      approx(mark.x,stageMark(next,position,aligned).x);
      approx(mark.y,stageMark(next,position,aligned).y);
      assert.equal(aligned.zIndex,pose.zIndex);
      const scaled = alignMark(old,old,position,pose,1.4);
      approx(mark.x,stageMark(old,position,scaled).x);
      approx(mark.y,stageMark(old,position,scaled).y);
      assert.equal(scaled.scale,1.4);
    }
  }
  const start = scene('changeFigure:a.png -left -zIndex=2;\n');
  const aligned = alignMark(old,next,'left',{...base,zIndex:2});
  const changed = add(start,{kind:'expression',key,path:'b.png',aligned});
  assert.equal(timeline(changed.session).rows[1].cue.kind,'enter');
  assert.deepEqual(timeline(changed.session).final.figures[0].pose,aligned);
  assert.throws(()=>alignMark(old,next,'left',base,9));
  assert.throws(()=>stageMark({...old,anchor:{x:-1,y:25}},'left',base));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const load = name => import(pathToFileURL(path.join(process.env.DIRECTOR_SESSION_TEST_BUNDLE, name + '.mjs')));
const { createDirectorSession: open, editDirectorPose: place, directorLayout: layout, directorFigureTransitionState,
  editDirectorFigureTransition: timing, addDirectorSessionNode: add, commitDirectorSession: commit } = await load('director');
const { dragPose, figureBox, validPose, stageAssetUrl, scaleFrom, readPose, writePose, movePose } = await load('layout');
const runtime = await load('runtimeParser');
const parser = new runtime.default(undefined, name => name, [], runtime.SCRIPT_CONFIG);
const parse = src => parser.parse(src.replace(/^\uFEFF/, ''), 'stage', 'stage.txt').sentenceList;
const zero = { x: 0, y: 0, scale: 1, zIndex: 0 };

test('stage assets only resolve as local media within the selected work and use encoded names', () => {
  assert.equal(stageAssetUrl('A#1', 'figure', '角色/例%25%3B%23.png'), '/games/A%231/game/figure/%E8%A7%92%E8%89%B2/%E4%BE%8B%25%3B%23.png');
  for (const file of ['https://example.com/a.png', '//img/a.png', 'a/../b.png', '%2e%2E/a.jpg', '%2F.png',
    'folder\\a.png', 'missing.png?x', 'dir//x.png', '{var}.png', 'bad%.png', 'file.gif', 'model.json']) {
    assert.equal(stageAssetUrl('P', 'figure', file), null, file);
  }
  assert.equal(stageAssetUrl('..', 'background', 'file.png'), null);
});

test('figure geometry fits inside the 2560×1440 engine frame and aligns the lower edge before transforms', () => {
  const actor = { width: 450, height: 900 };
  assert.deepEqual(figureBox(actor, 'left', zero), { x: 360, y: 720, width: 720, height: 1440 });
  assert.deepEqual(figureBox(actor, 'right', zero), { x: 2200, y: 720, width: 720, height: 1440 });
  assert.deepEqual(figureBox({ width: 3000, height: 300 }, '', zero), { x: 1280, y: 1312, width: 2560, height: 256 });
  assert.deepEqual(figureBox(actor, '', { ...zero, scale: .75, x: 12, y: -26 }), { x: 1292, y: 694, width: 540, height: 1080 });
  assert.throws(() => figureBox({ width: 0, height: 200 }, '', zero), /尺寸/);
});

test('anchored scaling preserves the chosen edge, layer and horizontal offset', () => {
  const actor = { width: 450, height: 900 };
  const original = { ...zero, x: -40, y: 15, zIndex: 12 };
  for (const [key, y] of [['bottom', 375], ['center', 15], ['top', -345]]) {
    const next = scaleFrom(original, figureBox(actor, 'left', original), key, .5);
    assert.deepEqual(next, { ...original, y, scale: .5 });
    assert.deepEqual(scaleFrom(next, figureBox(actor, 'left', next), key, 1), original);
  }
});

test('dragging is relative to the canvas at any zoom, snaps to the center or peers, and clamps faraway results', () => {
  const box = { x: 360, y: 720, width: 720, height: 1440 };
  for (const scale of [.2, .33, .5, 1, 2]) {
    const view = { width: 2560 * scale, height: 1440 * scale };
    const delta = { x: 918 * scale, y: -70 * scale };
    const free = dragPose(zero, box, view, delta, false, []);
    assert.deepEqual(free.pose, { ...zero, x: 918, y: -70 });
    assert.equal(free.guideX, null);
    const snap = dragPose(zero, box, view, delta, true, []);
    assert.equal(snap.guideX, 1280);
    assert.equal(snap.pose.x, 920);
    const peer = dragPose(zero, box, view, { x: 90 * scale, y: 54 * scale }, true, [{ ...box, x: 451, y: 773 }]);
    assert.deepEqual(peer.pose, { ...zero, x: 91, y: 53 });
    assert.deepEqual(dragPose(zero, box, view, { x: 0, y: 0 }, true, []).pose, zero);
  }
  assert.deepEqual(movePose(zero, 99999, -99999), { ...zero, x: 10240, y: -5760 });
});

test('only simple finite uniform transforms may be edited, and no duplicate or unrecognized JSON is discarded', () => {
  const pose = { x: -123.5, y: 0, scale: .75, zIndex: 5 };
  assert.deepEqual(readPose(writePose(pose), 5), pose);
  assert.deepEqual(readPose('{"position":{"x":2,"y":3}}'), { ...zero, x: 2, y: 3 });
  assert.deepEqual(readPose('{"scale":{"x":1.2,"y":1.2}}'), { ...zero, scale: 1.2 });
  for (const raw of ['{"rotation":0}', 'null', '[]', '{}', 'not-json', '{x}', '{"position":{"x":1}}',
    '{"scale":{"x":1,"y":2}}', '{"scale":{"x":0,"y":0}}', '{"scale":{"x":1,"x":2,"y":2}}',
    '{"position":{"x":1,"y":2,"t":3}}', '{"scale":{"x":1e999,"y":1e999}}', '{"scale":{"x":1,"y":1},"alpha":0}']) {
    assert.equal(readPose(raw), null, raw);
  }
  for (const override of [{ scale: 0 }, { x: NaN }, { y: Infinity }, { zIndex: 1.5 }, { zIndex: -1 }, { scale: 5 }]) {
    assert.equal(validPose({ ...zero, ...override }), false);
    assert.throws(() => writePose({ ...zero, ...override }));
  }
});

test('moving two newly inserted actors round trips through the native parser without publishing the local session', () => {
  const source = 'say:对白;\nend;\n';
  let session = open(source, 0, 8);
  for (const statement of ['changeBg:背景.png -next;', 'changeFigure:角色A.png -left -next;', 'changeFigure:角色B.png -right -next;']) {
    session = add(session, statement);
  }
  const first = layout(session, '作品');
  assert.equal(first.figures.length, 2);
  const [a, b] = first.figures;
  assert.deepEqual([a.key, b.key], ['fig-left', 'fig-right']);
  assert.equal(first.incomplete, false);
  const poseA = { x: 320, y: 144, scale: .8, zIndex: 2 };
  const poseB = { x: -180, y: 72, scale: .9, zIndex: 1 };
  const moved = place(place(session, a.nodeId, poseA), b.nodeId, poseB);
  assert.equal(session.source.includes('transform='), false);
  assert.deepEqual(layout(moved, '作品').figures.map(f => f.pose), [poseA, poseB]);
  assert.equal(place(moved, a.nodeId, poseA), moved);
  assert.throws(() => place(moved, a.nodeId, { ...poseA, scale: -1 }), /位置/);
  assert.throws(() => commit(source, 9, moved));
  const draft = commit(source, 8, moved);
  const actors = parse(draft).filter(row => row.commandRaw === 'changeFigure');
  assert.equal(actors.length, 2);
  for (const [i, expected] of [poseA, poseB].entries()) {
    const args = Object.fromEntries(actors[i].args.map(arg => [arg.key, arg.value]));
    assert.equal(args[i ? 'right' : 'left'], true);
    assert.equal(args.next, true);
    assert.deepEqual(readPose(args.transform, args.zIndex), expected);
  }
  const reopened = open(draft, 3, 9);
  assert.deepEqual(layout(reopened, '作品').figures.map(f => f.pose), [poseA, poseB]);
});

test('preserves BOM, CRLF, notes, stable target and timing across layout and transition edits', () => {
  const source = '\uFEFFchangeBg:背景.png -next;\r\nchangeFigure:角色.png -left -id=hero -next=false -enterDuration=250; 作者批注\r\nsay:对白;\r\nend;\r\n';
  const session = open(source, 2, 1);
  const f = layout(session, '练习').figures[0];
  assert.equal(f.key, 'hero');
  assert.equal(f.position, 'left');
  let next = place(session, f.nodeId, { ...zero, x: -140, scale: .9 });
  const state = directorFigureTransitionState(next.nodes.find(n => n.nodeId === f.nodeId));
  assert.equal(state.editable, true);
  next = timing(next, f.nodeId, { duration: '', enterDuration: '650', exitDuration: '90', next: false });
  assert.equal(layout(next, '练习').figures[0].pose.x, -140);
  assert.ok(next.source.startsWith('\uFEFFchangeBg:背景.png -next;\r\n'));
  assert.ok(next.source.endsWith('\r\nsay:对白;\r\nend;\r\n'));
  for (const str of ['-left', '-id=hero', '-next=false', '-enterDuration=650', '-exitDuration=90', '作者批注']) assert.ok(next.source.includes(str), str);
  assert.equal(next.source.replaceAll('\r\n', '').includes('\n'), false);
});

test('respects prior declarations, repeated identities, explicit close and unsupported transform boundaries', () => {
  const earlier = open('changeFigure:a.png -left;\nsay:前文;\nchangeFigure:b.png -right;\nsay:选中;', 3, 0);
  assert.deepEqual(layout(earlier, '作品').figures.map(f => f.local), [false, true]);
  assert.throws(() => place(earlier, '', zero));
  const repeated = open('changeFigure:a.png -left;\nchangeFigure:b.png -left;\nsay:选中;', 2, 0);
  assert.equal(layout(repeated, '作品').figures.length, 1);
  assert.throws(() => place(repeated, repeated.nodes[0].nodeId, zero));
  const cleared = open('changeFigure:a.png -left;\nchangeFigure:none -left;\nsay:选中;', 2, 0);
  assert.equal(layout(cleared, '作品').figures.length, 0);
  for (const parameter of ['-transform={"alpha":0.5}', '-transform={pose}', '-transform={"scale":{"x":1,"y":2}}']) {
    const original = 'changeFigure:a.png ' + parameter + ';\nsay:选中;';
    const session = open(original, 1, 0);
    assert.equal(layout(session, '作品').figures.length, 0);
    assert.throws(() => place(session, session.nodes[0].nodeId, zero));
    assert.equal(session.source, original);
  }
});

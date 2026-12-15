import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const h = { WebGAL: {}, stage: {} };
globalThis.__presetHarness = h;
const load = name => import(pathToFileURL(path.join(process.env.PERFORMANCE_PRESETS_TEST_BUNDLE, `${name}.mjs`)));
const { buildPerformancePreset, listPerformancePresets, parse, analyzeScene, editGraphicalStatement, SceneDocument, combineSubmitString } = await load('editor');
const { setTempAnimation, changeBg, changeFigure, getAnimationTimeline, getAnimateDuration, getExitAnimation, parseInlineTransition, relativePositionFrames } = await load('runtime');
beforeEach(() => {
  h.calculation = { bgName: '', figName: '', freeFigure: [], live2dMotion: [], effects: [], animationSettings: [] };
  h.animations = []; h.registered = []; h.removed = []; h.unmounted = []; h.objects = new Map();
  Object.assign(h.WebGAL, {
    gameplay: { performController: { unmountPerform: (...args) => h.unmounted.push(args) }, skipAnimation: false,
      pixiStage: { getStageObjByKey: key => h.objects.get(key), registerAnimation: (animation, key, target) => h.registered.push({ animation, key, target }), removeAnimation: key => h.removed.push(key), removeAnimationWithoutSetEndState: key => h.removed.push(key) } },
    animationManager: { addAnimation: animation => h.animations.push(animation), getAnimations: () => h.animations },
  });
  Object.assign(h.stage, {
    getCalculationStageState: () => h.calculation,
    updateEffect({ target, transform }) {
      const current = h.calculation.effects.find(item => item.target === target);
      if (!current) h.calculation.effects.push({ target, transform: structuredClone(transform) });
      else current.transform = { ...current.transform, ...structuredClone(transform),
        position: { ...current.transform.position, ...transform.position }, scale: { ...current.transform.scale, ...transform.scale } };
    },
    removeEffectByTargetId(target) { h.calculation.effects = h.calculation.effects.filter(item => item.target !== target); },
    removeAnimationSettingsByTarget() {}, removeAnimationSettingsByTargetOff() {},
    updateAnimationSettings({ target, key, value }) {
      let current = h.calculation.animationSettings.find(item => item.target === target);
      if (!current) { current = { target }; h.calculation.animationSettings.push(current); }
      current[key] = value;
    },
    setStage: (key, value) => { h.calculation[key] = value; },
    setFreeFigureByKey(figure) { h.calculation.freeFigure = [...h.calculation.freeFigure.filter(item => item.key !== figure.key), figure]; },
    setLive2dMotion() {}, setLive2dExpression() {}, setLive2dBlink() {}, setLive2dFocus() {}, setFigureMetaData() {},
  });
});
const layout = { position: { x: 137, y: -23 }, scale: { x: 0.7, y: 0.8 }, rotation: 0.17, alpha: 0.75, blur: 2, brightness: 0.8 };
const effect = target => h.calculation.effects.find(item => item.target === target)?.transform;

test('all eleven discoverable presets parse as one native editable command with exact total duration', () => {
  const catalogue = listPerformancePresets();
  assert.equal(catalogue.length, 11); assert.equal(new Set(catalogue.map(item => item.id)).size, 11);
  for (const preset of catalogue) {
    const built = buildPerformancePreset({ presetId: preset.id, ...(preset.category === 'motion' ? { target: 'hero' } : { resource: '中文/one.webp' }) });
    const [sentence] = parse(built.statement);
    assert.equal(parse(built.statement).length, 1); assert.equal(sentence.commandRaw, built.command);
    assert.equal(analyzeScene(built.statement).valid, true, preset.id);
    assert.equal(analyzeScene(built.statement).blocks.find(block => block.command)?.graphicalEditable, true, preset.id);
    const frames = preset.category === 'motion' ? JSON.parse(sentence.content) : parseInlineTransition(sentence.args.find(arg => arg.key === 'enter').value);
    assert.ok(frames); assert.equal(frames.reduce((sum, frame) => sum + frame.duration, 0), preset.defaultDurationMs);
  }
  catalogue[0].title = 'changed'; catalogue[0].targets.push('stage');
  assert.notEqual(listPerformancePresets()[0].title, 'changed'); assert.deepEqual(listPerformancePresets()[0].targets, ['figure']);
});

test('builder rejects injection, unsupported fields, targets and invalid duration/amplitude instead of guessing', () => {
  const cases = [null, { presetId: 'missing' }, { presetId: 'motion-jump', target: 'hero', extra: 1 },
    ...['stage-main', 'bg-main', 'fig-unknown', 'hero -next', 'hero;end:', '__proto__', 'constructor', 'prototype'].map(target => ({ presetId: 'motion-jump', target })),
    ...[0, 99, 10001, 1.5, '600', NaN].map(durationMs => ({ presetId: 'motion-jump', target: 'hero', durationMs })),
    ...[0, 7, 241, 8.5, '20'].map(amplitude => ({ presetId: 'motion-jump', target: 'hero', amplitude })),
    ...['../x.webp', 'x.webp;end:', 'https://a/x.webp', 'a\\b.webp', 'none', 'x.json', 'x%20.webp'].map(resource => ({ presetId: 'background-fade', resource })),
    { presetId: 'background-cut', resource: 'x.webp', durationMs: 100 }, { presetId: 'figure-fade', resource: 'x.webp', amplitude: 10 },
    { presetId: 'motion-jump', target: 'hero', next: 'true' }];
  for (const input of cases) assert.throws(() => buildPerformancePreset(input), error => error.code === 'INVALID_PRESET_INPUT');
  assert.throws(() => buildPerformancePreset(Object.create({ presetId: 'motion-jump' })), error => error.code === 'INVALID_PRESET_INPUT');
  let read = false;
  assert.throws(() => buildPerformancePreset({ get presetId() { read = true; return 'motion-jump'; } }), error => error.code === 'INVALID_PRESET_INPUT');
  assert.equal(read, false);
});

test('resource names with internal spaces survive native parsing exactly', () => {
  const built = buildPerformancePreset({ presetId: 'background-fade', resource: '夏日 清晨/港口 夜色.webp' });
  assert.equal(parse(built.statement)[0].content, '夏日 清晨/港口 夜色.webp');
});

test('a literal hash in a preset filename is not interpreted as a URL fragment', () => {
  const input = { presetId: 'background-fade', resource: '章节#2/夜#景.png' };
  const saved = buildPerformancePreset(input);
  const url = parse(saved.statement)[0].content;
  assert.equal(url, '章节%232/夜%23景.png');
  assert.equal(buildPerformancePreset({ ...input, resource: url }, 'scene-url').content, url);
});

test('editing a scene preset preserves its encoded background URL', () => {
  for (const resource of ['scene%3Bnight%3Bfinal.png', '100%25 complete.png', 'cover%2520night.png', 'cover%20night.png']) {
    const input = { presetId: 'background-fade', resource };
    const built = buildPerformancePreset(input, 'scene-url');
    assert.equal(parse(built.statement)[0].content, resource);
    assert.ok(built.args.some(arg => arg.key === 'enter'));
    assert.throws(() => buildPerformancePreset(input), { code: 'INVALID_PRESET_INPUT' });
  }
  for (const resource of ['scene;night.png', 'scene%night.png', '%2e%2e/night.png', 'night%2Fscene.png']) {
    assert.throws(() => buildPerformancePreset({ presetId: 'background-fade', resource }, 'scene-url'),
      { code: 'INVALID_PRESET_INPUT' });
  }
});

for (const id of ['motion-jump', 'motion-sway', 'motion-nod', 'motion-shake']) test(`${id} uses actual runtime frames relative to current layout and repeatedly returns to the same state`, () => {
  h.calculation.effects.push({ target: 'hero', transform: structuredClone(layout) });
  const original = structuredClone(layout);
  const built = buildPerformancePreset({ presetId: id, target: 'hero', durationMs: 1234, amplitude: 40 });
  for (let repeat = 0; repeat < 3; repeat++) {
    const perform = setTempAnimation(parse(built.statement)[0]);
    assert.equal(perform.duration, 1234); assert.deepEqual(effect('hero'), original);
    perform.startFunction();
    const timeline = h.registered.at(-1).animation.timeline;
    assert.deepEqual(timeline[0].position, original.position);
    assert.deepEqual(timeline.at(-1).position, original.position);
    assert.ok(timeline.some(frame => frame.position.x !== original.position.x || frame.position.y !== original.position.y));
    perform.stopFunction(); assert.deepEqual(effect('hero'), original);
  }
  assert.equal(h.registered.length, 3); assert.equal(h.removed.length, 3); assert.equal(h.unmounted.length, 3);
});

test('relative=false keeps legacy absolute-position animation semantics', () => {
  h.calculation.effects.push({ target: 'hero', transform: structuredClone(layout) });
  setTempAnimation(parse('setTempAnimation:[{"position":{"x":0},"duration":0},{"position":{"x":20},"duration":100}] -target=hero;')[0]);
  assert.equal(effect('hero').position.x, 20); assert.equal(effect('hero').position.y, layout.position.y);
});

test('relative mode ignores a conflicting default-transform flag and preserves non-position layout', () => {
  h.calculation.effects.push({ target: 'hero', transform: structuredClone(layout) });
  const built = buildPerformancePreset({ presetId: 'motion-jump', target: 'hero' });
  const sentence = parse(built.statement.replace('transformFrom=current', 'transformFrom=default'))[0];
  const perform = setTempAnimation(sentence); perform.startFunction(); perform.stopFunction();
  assert.deepEqual(effect('hero'), layout);
});

test('malformed relative input is nonthrowing and does not change the current effect', () => {
  h.calculation.effects.push({ target: 'hero', transform: structuredClone(layout) });
  for (const raw of ['null', '{}', '[null]', '[{"position":{"x":"bad"},"duration":0},{"position":{"x":0},"duration":100}]']) {
    const perform = setTempAnimation({ content: raw, args: [{ key: 'target', value: 'hero' }, { key: 'relative', value: true }] });
    assert.equal(perform.duration, 0); assert.deepEqual(effect('hero'), layout);
  }
});

for (const id of ['background-slide-left', 'background-soft-focus', 'figure-slide-left', 'figure-slide-right']) test(`${id} preserves configured layout and transitions through a distinct native timeline`, () => {
  const isBg = id.startsWith('background'); const target = isBg ? 'bg-main' : 'hero';
  const built = buildPerformancePreset({ presetId: id, resource: 'scene.webp', ...(isBg ? {} : { target }), durationMs: 1200 });
  const sentence = parse(built.statement)[0]; sentence.args.push({ key: 'transform', value: JSON.stringify(layout) });
  const perform = isBg ? changeBg(sentence) : changeFigure(sentence);
  assert.equal(perform.duration, 1200); assert.deepEqual(effect(target), layout);
  perform.startFunction(); const frames = h.registered[0].animation.timeline;
  assert.equal(frames[0].alpha, 0); assert.equal(frames.at(-1).alpha, layout.alpha);
  if (id.includes('slide')) { assert.notEqual(frames[0].position.x, layout.position.x); assert.equal(frames.at(-1).position.x, layout.position.x); }
  else { assert.equal(frames[0].blur, layout.blur + 18); assert.equal(frames.at(-1).blur, layout.blur); }
  perform.stopFunction(); assert.deepEqual(effect(target), layout);
});

test('inline exit has only alpha keys and never overwrites exiting object layout; named animations stay supported', () => {
  const built = buildPerformancePreset({ presetId: 'background-slide-left', resource: 'bg.webp' });
  const exit = built.args.find(arg => arg.key === 'exit').value;
  const retiring = { alphaFilterVal: 0.75, x: 137, y: -23, scale: { x: 0.7, y: 0.8 }, rotation: 0.17, blur: 2 };
  h.objects.set('exiting-object', { pixiContainer: retiring });
  // The original calculation effect is gone; the replacement background already has another value.
  h.calculation.effects.push({ target: 'bg-main', transform: { alpha: 0.2 } });
  h.calculation.animationSettings.push({ target: 'bg-main', exitAnimationName: exit });
  const result = getExitAnimation('bg-main', true, 'exiting-object');
  assert.equal(result.duration, 600);
  assert.equal(result.animation.timeline[0].alpha, 0.75);
  assert.equal(result.animation.timeline.at(-1).alpha, 0);
  assert.equal(retiring.alphaFilterVal, 0.75);
  assert.deepEqual(effect('bg-main'), { alpha: 0.2 });
  for (const frame of result.animation.timeline) { assert.equal(frame.position, undefined); assert.equal(frame.scale, undefined); assert.equal(frame.rotation, undefined); }
  h.animations.push({ name: 'existing-custom', effects: [{ position: { x: 0 }, duration: 0, ease: '' }, { position: { x: 16 }, duration: 300, ease: '' }] });
  assert.equal(getAnimateDuration('existing-custom'), 300); assert.equal(getAnimationTimeline('existing-custom', 'hero', false).at(-1).position.x, 16);
});

test('inline exit at alpha zero remains zero and reads the retiring layout for explicitly offset frames', () => {
  const retiring = { alphaFilterVal: 0, x: 35, y: -20, blur: 4 };
  h.objects.set('retiring-figure', { pixiContainer: retiring });
  const frames = [{ alpha: 1, position: { x: 0 }, blur: 0, duration: 0 }, { alpha: 0, position: { x: -40 }, blur: 2, duration: 300 }];
  h.calculation.animationSettings.push({ target: 'hero', exitAnimationName: JSON.stringify(frames) });
  const { animation } = getExitAnimation('hero', false, 'retiring-figure');
  assert.equal(animation.timeline[0].alpha, 0); assert.equal(animation.timeline.at(-1).alpha, 0);
  assert.equal(animation.timeline[0].position.x, 35); assert.equal(animation.timeline.at(-1).position.x, -5);
  assert.equal(animation.timeline[0].blur, 4); assert.equal(animation.timeline.at(-1).blur, 6);
  assert.deepEqual(retiring, { alphaFilterVal: 0, x: 35, y: -20, blur: 4 });
});

test('background CG fields supported by the real form remain editable while unknown arguments remain opaque', () => {
  const source = 'changeBg:bg.webp -unlockname=夏日港口 -series=回忆 -order=2 -ease=easeInOut -ignoreDefault=true;';
  const analysis = analyzeScene(source);
  assert.equal(analysis.valid, true); assert.equal(analysis.blocks[0].graphicalEditable, true);
  const unknown = source.replace(';', ' -futureLayout=keep;');
  assert.equal(analyzeScene(unknown).blocks[0].graphicalEditable, false);
  assert.throws(() => editGraphicalStatement(unknown, 0, buildPerformancePreset({ presetId: 'background-fade', resource: 'bg.webp' }).statement));
});

test('inline frames reject prototype keys, unknown properties, invalid numbers and excessive length/duration', () => {
  const cases = ['[]', '[null,null]', '[{"duration":0,"__proto__":{}},{"duration":100}]', '[{"duration":0,"position":{"__proto__":1}},{"duration":100}]',
    '[{"duration":0},{"duration":100,"constructor":1}]', '[{"duration":0},{"duration":10001}]', '[{"duration":1},{"duration":1}]',
    '[{"duration":0},{"duration":100,"alpha":2}]', '[{"duration":0},{"duration":100,"blur":65}]',
    '[{"duration":0},{"duration":100,"position":{"x":1e309}}]', '[{"duration":0},{"duration":100,"ease":"future"}]',
    JSON.stringify(Array.from({ length: 33 }, () => ({ duration: 0 }))), '[{"duration":0},{"duration":6000},{"duration":6000}]'];
  for (const raw of cases) assert.equal(parseInlineTransition(raw), null, raw);
  assert.equal(relativePositionFrames(JSON.parse('[{"duration":0,"position":{"__proto__":1}},{"duration":1,"position":{"x":0}}]')), null);
  assert.equal(getAnimateDuration('[malformed'), 0);
});

test('preset graph edit is one undoable source transaction with identity, BOM, CRLF and opaque neighbor preserved', async () => {
  const source = '\uFEFF; 标题\r\nchangeBg:old.webp -unlockname=保留; @makenovel-node bg-entry\r\nfutureFx:untouched -opaque=1;\r\n';
  let draft;
  const document = new SceneDocument({ read: async () => ({ text: source, revision: 'a'.repeat(64) }), save: async () => { throw new Error('must not save'); } },
    { read: () => null, write: value => { draft = value; }, clear() {} });
  await document.load();
  const preset = buildPerformancePreset({ presetId: 'background-soft-focus', resource: 'old.webp', next: false });
  const sentence = parse(source.replace(/^\uFEFF/u, ''))[1];
  const serialized = combineSubmitString('changeBg', sentence.content, sentence.args, preset.args, sentence.inlineComment);
  const changed = editGraphicalStatement(source, 1, serialized);
  document.edit(changed);
  assert.ok(changed.startsWith('\uFEFF; 标题\r\n')); assert.ok(changed.endsWith('futureFx:untouched -opaque=1;\r\n'));
  assert.match(changed, /unlockname=保留/u); assert.match(changed, /@makenovel-node bg-entry/u); assert.ok(draft);
  assert.equal(document.undo(), true); assert.equal(document.getSnapshot().text, source);
  assert.equal(document.redo(), true); assert.equal(document.getSnapshot().text, changed);
});

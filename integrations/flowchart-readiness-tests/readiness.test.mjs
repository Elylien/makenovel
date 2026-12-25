import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';

class Container {
  constructor() { this.children = []; this.pivot = { set() {} }; }
  addChild(child) { this.children.push(child); return child; }
  removeChild(child) { this.children = this.children.filter(item => item !== child); }
  setBaseX() {} setBaseY() {} destroy() {}
}
class Sprite { constructor(texture) { this.texture = texture; this.scale = {}; this.anchor = { set() {} }; this.position = {}; } destroy() {} }
const h = { WebGAL: {}, Container, Sprite };
globalThis.__readinessHarness = h;
globalThis.window = { location: { origin: 'http://localhost:3001' }, dispatchEvent() {} };
globalThis.document = { getElementById: () => ({}), createElement: () => ({ getContext: () => ({ drawImage() {} }), toDataURL: () => '', remove() {} }) };
const runtime = await import(pathToFileURL(process.env.READINESS_TEST_BUNDLE));
const flush = () => new Promise(resolve => setImmediate(resolve));
function deferred() { let resolve, reject; const promise = new Promise((a,b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; }
const texture = () => ({ width: 800, height: 1200, baseTexture: { resource: {} } });
const scene = () => ({ sceneName: 'single.txt', sceneUrl: './game/scene/single.txt', sentenceList: [{ content: 'only dialogue' }], assetsList: [], subSceneList: [] });
beforeEach(async () => {
  h.errors = []; h.writes = []; h.playerWrites = []; h.next = 0; h.enabled = true; h.storageEpoch = 0; h.deferredStory = false;
  h.metadata = { schemaVersion: 1, projectId: 'fixture', gameKey: 'fixture', manifestHash: 'fixture', runtimeCompatibilityId: 'native' };
  h.validate = async () => h.metadata;
  h.disk = new Map();
  h.read = async key => structuredClone(h.disk.get(key) ?? null);
  h.remove = async key => { h.disk.delete(key); };
  h.persist = async (key,value) => { h.writes.push([key, structuredClone(value)]); h.disk.set(key, structuredClone(value)); return value; };
  h.flowchart = { flowcharts: [{ id: 'main', name: 'Main', nodes: [{ id: 'single', position: {x:0,y:0}, data: { label: 'Single', sceneName: 'single.txt' } }], edges: [] }] };
  h.ready = new Map(); h.ensure = async request => { const value = texture(); h.ready.set(request.url, value); return value; };
  h.pixi = Object.create(runtime.PixiStage.prototype);
  Object.assign(h.pixi, {
    figureObjects: [], backgroundObjects: [], mainStageObject: { key: 'stage-main', uuid: 'stage', sourceType: 'stage' },
    figureContainer: new Container(), backgroundContainer: new Container(), stageWidth: 1920, stageHeight: 1080,
    referenceBoxWaiters: new Map(), stageAnimations: [], lockTransformTarget: [], requestRender() {},
    assets: { retain() {}, release() {}, getReady: r => h.ready.get(r.url), ensureReady: r => h.ensure(r) },
  });
  h.scene = new runtime.SceneManager(); h.scene.sceneData.currentScene = scene(); h.scene.sceneData.currentSentenceId = 1;
  h.perform = new runtime.PerformController();
  Object.assign(h.WebGAL, {
    gameKey: 'fixture', sceneManager: h.scene,
    gameplay: { pixiStage: h.pixi, skipAnimation: true, performController: h.perform },
    figureDiffManager: { clear() {}, consume: () => false }, backlogManager: { getBacklog: () => [] },
  });
  runtime.stageStateManager.setCommitHandler(null);
  runtime.stageStateManager.resetAllStageState({ ...structuredClone(runtime.initState), showText: 'only dialogue' });
  h.flow = new runtime.FlowchartManager(h.scene); await h.flow.init('fixture', true);
  h.WebGAL.flowchartManager = h.flow;
});
afterEach(async () => { h.flow.cancelPendingSceneUnlock(); h.perform.removeAllPerform(); runtime.finishStageExits(); await flush(); });
test('playing and clearing a UI sound cannot commit a pending scene or request progress saves', () => {
  const stage = runtime.stageStateManager;
  const views = [], checkpoints = [];
  const unsubscribe = stage.subscribe(state => views.push(state));
  stage.setCommitHandler((state, options) => {
    if (options.notifyReact) checkpoints.push(state.showText);
  });
  try {
    const prior = stage.getViewStageState();
    stage.setStage('showText', 'not committed yet');
    stage.setStageVar({ key: 'pending', value: 7 });
    for (const value of ['hover', '', 'click', '']) {
      stage.setStageAndCommit('uiSe', value);
      assert.equal(stage.getCalculationStageState().uiSe, '');
    }
    assert.deepEqual(checkpoints, []);
    assert.deepEqual(views.map(view => view.uiSe), ['hover', '', 'click', '']);
    assert(views.every(view => view.showText === 'only dialogue' && !('pending' in view.GameVar)));
    assert.equal(prior.uiSe, '');
    assert.equal(stage.getCalculationStageState().showText, 'not committed yet');
    stage.commit();
    assert.equal(views.at(-1).GameVar.pending, 7);
    assert.deepEqual(checkpoints, ['not committed yet']);
    stage.setStageAndCommit('showText', 'next dialogue');
    assert.deepEqual(checkpoints, ['not committed yet', 'next dialogue']);
  } finally {
    unsubscribe();
    stage.setCommitHandler(null);
  }
});

function request() { h.flow.waitForCurrentSceneDialog(); h.flow.requestUnlockCurrentScene(); h.flow.unlockPendingCurrentScene(); }
function image(url = 'hero.png') { h.pixi.addFigure('fig-left', url, 'left'); return h.pixi.getStageObjByKey('fig-left'); }
function assertOnce() { assert.equal(h.flow.isUnlocked('main', 'single'), true); assert.equal(h.writes.filter(([key]) => key === 'fixture-flowchart-main-single').length, 1); assert.deepEqual(h.errors, []); }

test('one bad scene name cannot prevent a valid node from unlocking', async () => {
  const chart = h.flowchart.flowcharts[0];
  chart.nodes.push({ id: 'bad', data: { label: 'Unrelated', sceneName: '100%/wrong.txt' } });
  await h.flow.init('fixture', true);
  request(); await flush();
  assert.equal(h.flow.isUnlocked('main', 'single'), true);
  assert.equal(h.flow.isUnlocked('main', 'bad'), false);
  assert.deepEqual(h.errors, []);
});

test('a scene with literal percent text keeps its identity, including the path used to show the current scene', async () => {
  const chart = h.flowchart.flowcharts[0];
  chart.nodes = ['single.txt', 'line/100%25%2520.txt', 'line/100%25%20.txt'].map((sceneName, i) =>
    ({ id: String(i), data: { label: 'Name ' + i, sceneName } }));
  h.scene.sceneData.currentScene = { ...scene(), sceneName: '100%%20.txt', sceneUrl: './game/scene/line/100%25%2520.txt' };
  await h.flow.init('fixture', true);
  assert.equal(h.flow.currentNode('main'), undefined);
  request(); await flush();
  assert.equal(h.flow.currentNode('main')?.id, '1');
  assert.equal(h.flow.isUnlocked('main', '2'), false);
  assert.equal(h.flow.isUnlocked('main', '0'), false);
  assert.deepEqual(h.errors, []);
});

test('a damaged projection cannot crash the menu or erase stored progress', async () => {
  h.disk.set('fixture-flowchart', ['main-single']);
  h.disk.set('fixture-flowchart-main-single', { index: 22 });
  for (const damaged of [null, { id: 'missing-data' }, { id: 'bad', data: { label: {}, sceneName: {} } }]) {
    h.flowchart.flowcharts[0].nodes = [damaged];
    await h.flow.init('fixture', true);
    assert.deepEqual(h.flow.getVisibleFlowcharts().flatMap(x => x.nodes), []);
    assert.deepEqual(h.disk.get('fixture-flowchart'), ['main-single']);
    assert.deepEqual(h.disk.get('fixture-flowchart-main-single'), { index: 22 });
  }
  assert.deepEqual(h.writes, []);
});

test('ambiguous legacy keys cannot publish a second route or overwrite either snapshot', async () => {
  const chart = h.flowchart.flowcharts[0];
  const other = { ...chart, id: 'main-a', name: 'Secret' };
  other.nodes = [{ ...chart.nodes[0], id: 'b', data: { label: 'Spoiler', sceneName: 'later.txt' } }];
  chart.nodes[0].id = 'a-b';
  h.flowchart.flowcharts.push(other);
  h.disk.set('fixture-flowchart', ['main-a-b']);
  h.disk.set('fixture-flowchart-main-a-b', { index: 7 });
  await h.flow.init('fixture', true);
  request(); await flush();
  assert(!h.flow.getVisibleFlowcharts().some(c => c.id === 'main-a'));
  assert.deepEqual(h.disk.get('fixture-flowchart-main-a-b'), { index: 7 });
  assert.deepEqual(h.writes, []);
});

for (const sceneUrl of ['./game/scene/chapter/single.txt', 'chapter/single.txt', '.\\game\\scene\\chapter\\single.txt']) {
  test(`a nested scene unlocks only its exact path instead of a root namesake: ${sceneUrl}`, async () => {
    h.flowchart.flowcharts[0].nodes = ['single.txt', 'chapter/single.txt', 'other/single.txt'].map((sceneName, index) => ({
      id: `node-${index}`, position: { x: 0, y: 0 }, data: { label: sceneName, sceneName },
    }));
    await h.flow.init('fixture', true);
    h.scene.sceneData.currentScene = { ...scene(), sceneName: 'single.txt', sceneUrl };
    request(); await flush();
    assert.equal(h.flow.isUnlocked('main', 'node-0'), false, 'the root scene was not visited');
    assert.equal(h.flow.isUnlocked('main', 'node-1'), true);
    assert.equal(h.flow.currentNode('main')?.id, 'node-1');
    assert.equal(h.flow.currentNode('other'), undefined);
    assert.equal(h.flow.isUnlocked('main', 'node-2'), false, 'another chapter was not visited');
    assert.deepEqual(h.writes.filter(([key]) => key.startsWith('fixture-flowchart-main-')).map(([key]) => key), ['fixture-flowchart-main-node-1']);
    assert.deepEqual(h.errors, []);
  });
}

test('a display-name alias cannot unlock a different scene when its URL is available', async () => {
  h.scene.sceneData.currentScene = { ...scene(), sceneName: 'single.txt', sceneUrl: './game/scene/not-in-flowchart.txt' };
  request(); await flush();
  assert.equal(h.flow.isUnlocked('main', 'single'), false);
  assert.deepEqual(h.writes, []);
  assert.deepEqual(h.errors, []);
});

for (const sceneUrl of ['', undefined]) {
  test(`legacy scene state without a URL still unlocks by scene name: ${String(sceneUrl)}`, async () => {
    h.scene.sceneData.currentScene = { ...scene(), sceneUrl };
    const before = structuredClone(h.scene.sceneData.currentScene);
    request(); await flush(); assertOnce();
    assert.deepEqual(h.scene.sceneData.currentScene, before, 'matching must not migrate or rewrite legacy scene data');
  });
}

test('encoded nested scene URLs still match the exact decoded flowchart path', async () => {
  h.flowchart.flowcharts[0].nodes = [{ id: 'single', position: { x: 0, y: 0 }, data: { label: '雨后', sceneName: '第二章/雨夜 结局.txt' } }];
  await h.flow.init('fixture', true);
  h.scene.sceneData.currentScene = { ...scene(), sceneName: '雨夜 结局.txt', sceneUrl: './game/scene/' + encodeURI('第二章/雨夜 结局.txt') };
  request(); await flush(); assertOnce();
});

test('overlapping windows keep both unlocked nodes and a stale window clears both snapshots', async t => {
  const locks = new Map();
  t.mock.method(Object.defineProperty(navigator, 'locks', { configurable: true, value: { request() {} } }).locks, 'request', (key, operation) => {
    const task = (locks.get(key) ?? Promise.resolve()).catch(() => {}).then(operation);
    locks.set(key, task);
    return task;
  });
  t.after(() => { delete navigator.locks; });
  h.flowchart.flowcharts[0].nodes.push({ id: 'second', position: {x:1,y:1}, data: { label: 'Second', sceneName: 'second.txt' } });
  const firstScene = h.scene, first = h.flow;
  const secondScene = new runtime.SceneManager();
  secondScene.sceneData.currentScene = { ...scene(), sceneName: 'second.txt', sceneUrl: './game/scene/second.txt' };
  const second = new runtime.FlowchartManager(secondScene), stale = new runtime.FlowchartManager(firstScene);
  await Promise.all([first.init('fixture', true), second.init('fixture', true), stale.init('fixture', true)]);

  const reachedSnapshot = deferred(), releaseSnapshot = deferred();
  const persist = h.persist;
  h.persist = async (key, value) => {
    if (key === 'fixture-flowchart-main-single') {
      reachedSnapshot.resolve();
      await releaseSnapshot.promise;
    }
    return persist(key, value);
  };
  const firstUnlock = first.unlockCurrentScene();
  await reachedSnapshot.promise;
  h.WebGAL.sceneManager = secondScene;
  const secondUnlock = second.unlockCurrentScene();
  await flush();
  assert.deepEqual(h.writes, [], 'second window must wait for the first snapshot and index');
  releaseSnapshot.resolve();
  await Promise.all([firstUnlock, secondUnlock]);
  assert.deepEqual(h.disk.get('fixture-flowchart'), ['main-single', 'main-second']);
  const firstSnapshot = await first.loadSnapshot('main', 'single');
  assert.equal(firstSnapshot.sceneData.sceneName, 'single.txt');
  assert.equal((await second.loadSnapshot('main', 'second')).sceneData.sceneName, 'second.txt');
  h.WebGAL.sceneManager = firstScene;
  await first.unlockCurrentScene();
  assert.equal(h.writes.filter(([key]) => key === 'fixture-flowchart-main-single').length, 1, 'an already unlocked node keeps its first snapshot');

  await stale.clearProgress();
  assert.deepEqual([...h.disk.keys()], []);
  assert.equal(await first.loadSnapshot('main', 'single'), null);
  assert.equal(await second.loadSnapshot('main', 'second'), null);
  assert.deepEqual(h.errors, []);
});

for (const action of ['unlock', 'clear', 'failed unlock']) test('close waits for flowchart ' + action + ' before storage access', async t => {
  if (action === 'clear') await h.flow.unlockCurrentScene();
  const gate = deferred();
  if (action === 'clear') {
    Object.defineProperty(navigator, 'locks', {
      configurable: true, value: { request: async (name, run) => {
        assert.equal(name, 'makenovel-flowchart:fixture');
        await gate.promise;
        return run();
      } },
    });
    t.after(() => { delete navigator.locks; });
  } else {
    const validate = h.validate;
    h.validate = () => { h.validate = validate; return gate.promise; };
  }
  const change = action === 'clear' ? h.flow.clearProgress() : h.flow.unlockCurrentScene();
  let receipt;
  const close = runtime.flushPlayerProgressOnClose().then(result => { receipt = result; });
  await flush();
  const premature = receipt;
  if (action === 'failed unlock') gate.reject(new Error('source changed'));
  else gate.resolve(h.metadata);
  await Promise.all([change, close]);
  assert.equal(premature, undefined, 'close acknowledged an operation still waiting for validation or lock');
  assert.equal(h.playerWrites.length, 1);
  if (action === 'failed unlock') {
    assert.deepEqual(receipt, { status: 'failed', reason: 'write' });
    assert.equal(h.writes.length, 0);
    assert.match(h.errors[0], /source changed/);
  } else {
    assert.deepEqual(receipt, { status: 'saved' });
    if (action === 'clear') assert.deepEqual([...h.disk.keys()], []);
    else assertOnce();
  }
});

test('an index write failure leaves existing progress readable and does not advertise the new snapshot', async () => {
  h.disk.set('fixture-flowchart', ['main-previous']);
  h.disk.set('fixture-flowchart-main-previous', { index: -1 });
  const persist = h.persist;
  h.persist = async (key, value) => {
    if (key === 'fixture-flowchart') throw new Error('index write failed');
    return persist(key, value);
  };
  await h.flow.unlockCurrentScene();
  assert.deepEqual(h.disk.get('fixture-flowchart'), ['main-previous']);
  assert.ok(h.disk.has('fixture-flowchart-main-single'));
  assert.equal(await h.flow.loadSnapshot('main', 'single'), null);
  assert.deepEqual(await h.flow.loadSnapshot('main', 'previous'), { index: -1 });
  assert.match(h.errors[0], /index write failed/);
});

test('single dialogue unlocks after native primary image settles without another script commit', async () => {
  const wait = deferred(); h.ensure = () => wait.promise; const object = image(); request();
  assert.equal(await runtime.saveGame(2), false); assert.equal(await runtime.fastSaveGame(), false);
  assert.deepEqual(h.playerWrites, []); h.errors = [];
  h.ready.set('hero.png', texture()); wait.resolve(); await flush();
  assert.equal(object.primaryImageLoad.status, 'ready'); assertOnce(); assert.equal(h.next, 0);
});
test('finite native perform completion unlocks the same single dialogue', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const perform = { performName: 'finite', duration: 25, isHoldOn: false, blockingNext: () => false, blockingAuto: () => false,
    startFunction() {}, stopFunction() { runtime.stageStateManager.setStage('bgName', 'final.png'); } };
  h.perform.arrangeNewPerform(perform, { command: runtime.commandType.setAnimation, content: 'move', args: [] });
  request(); await flush(); assert.equal(h.flow.isUnlocked('main', 'single'), false);
  t.mock.timers.tick(25); await flush(); assertOnce(); assert.equal(h.next, 0);
  assert.equal(h.writes[0][1].nowStageState.bgName, 'final.png'); assert.deepEqual(h.writes[0][1].nowStageState.PerformList, []);
});
test('last native exit cleanup unlocks without a later dialogue', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const old = { key: 'exit', uuid: 'old' }; let current = old;
  runtime.scheduleStageExit({ getStageObjByKey: () => current, removeAnimation() {}, removeStageObjectByKey() { current = undefined; } }, old, 'exit', 25);
  request(); t.mock.timers.tick(25); await flush(); assertOnce(); assert.equal(current, undefined);
});
test('scene-operation finish retries a ready request held by the write lock', async () => {
  const epoch = h.scene.beginSceneWrite(); request(); await flush(); assert.deepEqual(h.writes, []);
  h.scene.finishSessionOperation(epoch, 'scene'); await flush(); assertOnce();
});
test('scene-write start notifies immediately with the lock held and cannot unlock a pending request', async () => {
  h.deferredStory = true; request(); h.deferredStory = false;
  const observedLocks = [];
  const unsubscribe = runtime.subscribeVisualReadiness(() => observedLocks.push(h.scene.lockSceneWrite));
  const epoch = h.scene.beginSceneWrite();
  assert.deepEqual(observedLocks, [true]); unsubscribe();
  await flush(); assert.deepEqual(h.writes, []); assert.equal(h.flow.isUnlocked('main', 'single'), false);
  h.scene.finishSessionOperation(epoch, 'scene'); await flush(); assertOnce();
});
test('readiness notifications coalesce after the entire synchronous stage commit', async () => {
  const wait = deferred(); h.ensure = () => wait.promise; image(); request();
  h.ready.set('hero.png', texture()); wait.resolve(); await flush(); assertOnce();
  runtime.stageStateManager.commit(); runtime.stageStateManager.commit(); await flush(); assertOnce();
});
test('image failure reports once and cannot unlock on a later unrelated stage event', async () => {
  const wait = deferred(); h.ensure = () => wait.promise; image(); request(); wait.reject(Error('missing')); await flush();
  assert.equal(h.errors.length, 1); assert.match(h.errors[0], /图片资源加载失败/); assert.deepEqual(h.writes, []);
  h.pixi.removeStageObjectByKey('fig-left'); runtime.stageStateManager.commit(); await flush();
  assert.equal(h.errors.length, 1); assert.equal(h.flow.isUnlocked('main', 'single'), false);
});
test('a pending native image still prevents unlock after the finite perform commits', async () => {
  const wait = deferred(); h.ensure = () => wait.promise; image(); request();
  runtime.stageStateManager.commit(); await flush(); assert.deepEqual(h.writes, []);
  h.ready.set('hero.png', texture()); wait.resolve(); await flush(); assertOnce();
});
test('a covered story continuation remains a gate until a subsequent native commit', async () => {
  const wait = deferred(); h.ensure = () => wait.promise; image(); request(); h.deferredStory = true;
  h.ready.set('hero.png', texture()); wait.resolve(); await flush(); assert.deepEqual(h.writes, []);
  h.deferredStory = false; runtime.stageStateManager.commit(); await flush(); assertOnce();
});
for (const invalidation of ['same-name replacement','session','restore','title reset','storage ABA','namespace','clear progress']) {
  test(`late native image cannot unlock after ${invalidation}`, async () => {
    const wait = deferred(); h.ensure = () => wait.promise; image(); request();
    if (invalidation === 'same-name replacement') h.scene.sceneData.currentScene = scene();
    if (invalidation === 'session') h.scene.invalidateSession();
    if (invalidation === 'restore') h.scene.beginRestoreRequest();
    if (invalidation === 'title reset') h.scene.resetScene();
    if (invalidation === 'storage ABA') h.storageEpoch += 2;
    if (invalidation === 'namespace') h.WebGAL.gameKey = 'new';
    if (invalidation === 'clear progress') await h.flow.clearProgress();
    h.ready.set('hero.png', texture()); wait.resolve(); await flush();
    assert.deepEqual(h.writes, []); assert.equal(h.flow.isUnlocked('main', 'single'), false); assert.deepEqual(h.errors, []);
  });
}
test('old image callback cannot settle a replacement image before its own ready event', async () => {
  const old = deferred(), current = deferred(); h.ensure = r => r.url === 'old.png' ? old.promise : current.promise;
  image('old.png'); request(); image('new.png'); h.ready.set('old.png', texture()); old.resolve(); await flush(); assert.deepEqual(h.writes, []);
  h.ready.set('new.png', texture()); current.resolve(); await flush(); assertOnce();
});

test('a synchronous commit batch cannot unlock while its final state is transient', async () => {
  const blocker = { id: 'finite', isHoldOn: false, script: { command: runtime.commandType.setAnimation, args: [], content: 'move' } };
  runtime.stageStateManager.setStage('PerformList', [blocker]); request();
  runtime.stageStateManager.setStage('PerformList', []); runtime.stageStateManager.commit();
  runtime.stageStateManager.setStage('PerformList', [blocker]); runtime.stageStateManager.commit();
  await flush(); assert.deepEqual(h.writes, []);
  runtime.stageStateManager.setStage('PerformList', []); runtime.stageStateManager.commit();
  runtime.stageStateManager.commit(); runtime.stageStateManager.commit(); await flush(); assertOnce();
});
test('a queued old request cannot consume a newer scene before its first dialogue', async () => {
  h.deferredStory = true; request(); h.deferredStory = false;
  runtime.stageStateManager.commit();
  h.scene.sceneData.currentScene = scene(); h.flow.waitForCurrentSceneDialog();
  await flush(); assert.deepEqual(h.writes, []);
  h.flow.requestUnlockCurrentScene(); runtime.stageStateManager.commit(); await flush(); assertOnce();
});
test('successful consumption removes readiness listeners instead of checking every later commit', async () => {
  h.deferredStory = true; request(); h.deferredStory = false;
  let checks = 0; const unlock = h.flow.unlockPendingCurrentScene.bind(h.flow);
  h.flow.unlockPendingCurrentScene = () => { checks++; unlock(); };
  runtime.stageStateManager.commit(); runtime.stageStateManager.commit(); await flush(); assertOnce(); assert.equal(checks, 1);
  runtime.stageStateManager.commit(); runtime.stageStateManager.commit(); await flush(); assert.equal(checks, 1);
});

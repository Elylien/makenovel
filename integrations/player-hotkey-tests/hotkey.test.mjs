import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

if (!('navigator' in globalThis)) Object.defineProperty(globalThis, 'navigator', { value: {} });
const { useSpaceAndEnter, useSkip, usePanic, useToggleFullScreen } = await import(pathToFileURL(process.env.PLAYER_HOTKEY_BUNDLE).href);

function mount(t, hooks = [useSpaceAndEnter], { search = '', full = false } = {}) {
  const priorDocument = globalThis.document;
  const priorWindow = globalThis.window;
  const listeners = new Map();
  const windowListeners = new Map();
  const state = {
    gui: { current: {
      showTitle: false, showMenuPanel: false, showBacklog: false,
      showFlowchart: false, showPanicOverlay: false, showTextBox: true,
    } },
    cleanups: [], stops: 0, advances: 0, fastStarts: 0, fastStops: 0, fullscreen: 0, onAdvance: undefined,
    options: [], writes: 0,
    dispatch({ component, visibility, key, value }) {
      if (component) this.gui.current[component] = visibility;
      if (key === 'fullScreen') this.options.push(value);
    },
    next() { this.advances++; this.onAdvance?.(); },
  };
  globalThis.__playerHotkey = state;
  const target = handlersByType => ({
    addEventListener(type, handler) {
      const handlers = handlersByType.get(type) ?? new Set();
      handlers.add(handler);
      handlersByType.set(type, handlers);
    },
    removeEventListener(type, handler) { handlersByType.get(type)?.delete(handler); },
  });
  const element = { async requestFullscreen() { state.fullscreen++; document.fullscreenElement = element; } };
  globalThis.document = { ...target(listeners), fullscreenEnabled: true, documentElement: element,
    fullscreenElement: full ? element : null,
    async exitFullscreen() { state.fullscreen++; document.fullscreenElement = null; } };
  globalThis.window = { ...target(windowListeners), location: { search } };
  hooks.forEach(hook => hook());
  t.after(() => {
    state.cleanups.forEach(cleanup => cleanup());
    globalThis.document = priorDocument;
    globalThis.window = priorWindow;
    delete globalThis.__playerHotkey;
  });
  return {
    state, listeners, windowListeners,
    dispatch(type, key, repeat = false, extra = {}) {
      const event = { code: typeof key === 'string' ? key : '', keyCode: typeof key === 'number' ? key : 0,
        repeat, preventDefault() { this.defaultPrevented = true; }, ...extra };
      for (const handler of windowListeners.get(type) ?? []) handler(event);
      for (const handler of listeners.get(type) ?? []) handler(event);
      return event;
    },
  };
}

for (const [name, keyCode] of [['Space', 32], ['Enter', 13]]) {
  test(`${name}: end to title, release while inactive, restart advances on first press`, t => {
    const { state, dispatch } = mount(t);
    state.onAdvance = () => { state.gui.current.showTitle = true; };
    dispatch('keydown', keyCode);
    assert.equal(state.advances, 1);
    assert.equal(state.gui.current.showTitle, true);

    // Model the GUI ref after the title render, before the physical key release.
    dispatch('keyup', keyCode);
    dispatch('keydown', keyCode);
    dispatch('keyup', keyCode);
    assert.equal(state.advances, 1, 'title input must not consume a story command');

    // Starting again by mouse does not send a keyboard event or remount the hook.
    state.onAdvance = undefined;
    state.gui.current.showTitle = false;
    dispatch('keydown', keyCode);
    assert.equal(state.advances, 2, 'the first story key after restarting must advance');
    assert.equal(state.stops, 2);
  });

  test(`${name}: repeated keydown advances once until the key is released`, t => {
    const { state, dispatch } = mount(t);
    dispatch('keydown', keyCode);
    dispatch('keydown', keyCode, true);
    dispatch('keydown', keyCode, true);
    assert.equal(state.advances, 1);
    dispatch('keyup', keyCode);
    dispatch('keydown', keyCode);
    assert.equal(state.advances, 2);
    assert.equal(state.stops, 2);
  });
}

test('release during another inactive overlay also leaves the next story press usable', t => {
  const { state, dispatch } = mount(t);
  dispatch('keydown', 32);
  state.gui.current.showMenuPanel = true;
  dispatch('keyup', 32);
  dispatch('keydown', 32);
  dispatch('keyup', 32);
  assert.equal(state.advances, 1);
  state.gui.current.showMenuPanel = false;
  dispatch('keydown', 32);
  assert.equal(state.advances, 2);
});

test('unrelated keyup cannot release the Space/Enter repeat lock', t => {
  const { state, dispatch } = mount(t);
  dispatch('keydown', 32);
  dispatch('keyup', 65);
  dispatch('keydown', 32, true);
  assert.equal(state.advances, 1);
  dispatch('keyup', 32);
  dispatch('keydown', 32);
  assert.equal(state.advances, 2);
});

test('hidden text box is revealed before a later key advances the story', t => {
  const { state, dispatch } = mount(t);
  state.gui.current.showTextBox = false;
  dispatch('keydown', 13);
  dispatch('keyup', 13);
  assert.equal(state.gui.current.showTextBox, true);
  assert.equal(state.advances, 0);
  dispatch('keydown', 13);
  assert.equal(state.advances, 1);
});

test('unmount removes the registered keyboard and existing blur listeners', t => {
  const { state, listeners, windowListeners, dispatch } = mount(t);
  assert.deepEqual([...listeners.keys()], ['keydown']);
  assert.deepEqual([...windowListeners.keys()].sort(), ['blur', 'keydown', 'keyup']);
  state.cleanups.forEach(cleanup => cleanup());
  state.cleanups.length = 0;
  assert.ok([...listeners.values(), ...windowListeners.values()].every(handlers => handlers.size === 0));
  dispatch('keydown', 32);
  assert.equal(state.advances, 0);
});

const remapped = { advance: ['KeyJ'], skip: ['KeyK'], panic: ['KeyP'], fullscreen: ['KeyF'] };

for (const full of [false, true]) {
  test('preview fullscreen changes stay in the current window, initially full=' + full, t => {
    const { state, dispatch } = mount(t, [useToggleFullScreen], { full, search:'?makenovelPreviewSession=studio' });
    state.bindings = remapped;
    dispatch('keydown', 'KeyF');
    dispatch('keyup', 'KeyF');
    assert.equal(!!document.fullscreenElement, !full);
    dispatch('keydown', 'KeyF');
    assert.equal(!!document.fullscreenElement, full);
    assert.deepEqual(state.options, []);
    assert.equal(state.writes, 0);
  });

  test('the player records the actual display mode, initially full=' + full, t => {
    const { state } = mount(t, [useToggleFullScreen], { full });
    assert.deepEqual(state.options, [full ? 0 : 1]);
    assert.equal(state.writes, 1);
  });
}

test('a declined fullscreen request keeps the document windowed and the next toggle usable', async t => {
  const { state, dispatch } = mount(t, [useToggleFullScreen]);
  state.bindings = remapped;
  const warn = t.mock.method(console, 'warn', () => {});
  const el = document.documentElement, enter = el.requestFullscreen;
  el.requestFullscreen = async () => { throw new Error('window not active'); };
  dispatch('keydown', 'KeyF');
  dispatch('keyup', 'KeyF');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(warn.mock.callCount(), 1);
  assert.equal(document.fullscreenElement, null);
  el.requestFullscreen = enter;
  dispatch('keydown', 'KeyF');
  assert.equal(document.fullscreenElement, el);
});

for (const [action, counter] of [['advance', 'advances'], ['fullscreen', 'fullscreen']]) {
  test(`${action} bound to Ctrl only fires on a solo release, leaving Ctrl+C to the OS`, t => {
    const { state, dispatch } = mount(t, [useSpaceAndEnter, useSkip, usePanic, useToggleFullScreen]);
    state.bindings = { ...remapped, [action]: ['Control'] };
    for (const ctrl of ['ControlLeft', 'ControlRight']) {
      const before = state[counter];
      assert.ok(!dispatch('keydown', ctrl, false, { ctrlKey: true }).defaultPrevented);
      assert.ok(!dispatch('keydown', 'KeyC', false, { ctrlKey: true }).defaultPrevented);
      dispatch('keyup', 'KeyC', false, { ctrlKey: true });
      assert.ok(!dispatch('keyup', ctrl).defaultPrevented);
      assert.equal(state[counter], before);

      dispatch('keydown', ctrl, false, { ctrlKey: true });
      dispatch('keydown', ctrl, true, { ctrlKey: true });
      assert.equal(state[counter], before);
      assert.ok(dispatch('keyup', ctrl).defaultPrevented);
      dispatch('keyup', ctrl);
      assert.equal(state[counter], before + 1);

      dispatch('keydown', ctrl, false, { ctrlKey: true });
      dispatch('blur');
      dispatch('keyup', ctrl);
      assert.equal(state[counter], before + 1);
    }
  });
}

test('new bindings are used immediately by all four actions', t => {
  const { state, dispatch } = mount(t, [useSpaceAndEnter, useSkip, usePanic, useToggleFullScreen]);
  state.bindings = remapped;
  dispatch('keydown', 'Space');
  dispatch('keydown', 'KeyJ');
  dispatch('keyup', 'KeyJ');
  dispatch('keydown', 'KeyK');
  dispatch('keyup', 'KeyK');
  dispatch('keydown', 'KeyP');
  dispatch('keyup', 'KeyP');
  dispatch('keydown', 'F11');
  dispatch('keydown', 'KeyF');
  assert.equal(state.advances, 1);
  assert.equal(state.fastStarts, 1);
  assert.equal(state.fastStops, 1);
  assert.equal(state.gui.current.showPanicOverlay, true);
  assert.equal(state.fullscreen, 1);
});

test('releasing a held skip still stops it inside an input after rebinding', t => {
  const { state, dispatch } = mount(t, [useSkip]);
  dispatch('keydown', 'ControlRight', false, {ctrlKey: true});
  state.bindings = remapped;
  dispatch('keyup', 'ControlRight', false, {target: {closest: () => true}, defaultPrevented: true});
  assert.equal(state.fastStarts, 1);
  assert.equal(state.fastStops, 1);
});

test('isolated keyup, modifier chords, IME, and capture controls cannot trigger gameplay', t => {
  const { state, dispatch } = mount(t, [useSpaceAndEnter, usePanic, useToggleFullScreen]);
  state.bindings = {...remapped, panic: ['Control']};
  dispatch('keyup', 'ControlLeft');
  dispatch('keydown', 'ControlLeft', false, {ctrlKey: true});
  dispatch('keydown', 'KeyJ', false, {ctrlKey: true});
  dispatch('keyup', 'ControlLeft');
  for (const extra of [{isComposing: true}, {keyCode: 229}, {target: {closest: () => true}}]) {
    dispatch('keydown', 'KeyJ', false, extra);
    dispatch('keyup', 'KeyJ');
    dispatch('keydown', 'KeyF', false, extra);
  }
  assert.equal(state.advances, 0);
  assert.equal(state.fullscreen, 0);
  assert.equal(state.gui.current.showPanicOverlay, false);
});

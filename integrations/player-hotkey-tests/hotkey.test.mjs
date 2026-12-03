import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

if (!('navigator' in globalThis)) Object.defineProperty(globalThis, 'navigator', { value: {} });
const { useSpaceAndEnter } = await import(pathToFileURL(process.env.PLAYER_HOTKEY_BUNDLE).href);

function mount(t) {
  const priorDocument = globalThis.document;
  const listeners = new Map();
  const state = {
    gui: { current: {
      showTitle: false, showMenuPanel: false, showBacklog: false,
      showFlowchart: false, showPanicOverlay: false, showTextBox: true,
    } },
    cleanups: [], stops: 0, advances: 0, onAdvance: undefined,
    dispatch({ component, visibility }) { this.gui.current[component] = visibility; },
    next() { this.advances++; this.onAdvance?.(); },
  };
  globalThis.__playerHotkey = state;
  globalThis.document = {
    addEventListener(type, handler) {
      const handlers = listeners.get(type) ?? new Set();
      handlers.add(handler);
      listeners.set(type, handlers);
    },
    removeEventListener(type, handler) { listeners.get(type)?.delete(handler); },
  };
  useSpaceAndEnter();
  t.after(() => {
    state.cleanups.forEach(cleanup => cleanup());
    globalThis.document = priorDocument;
    delete globalThis.__playerHotkey;
  });
  return {
    state, listeners,
    dispatch(type, keyCode, repeat = false) {
      for (const handler of listeners.get(type) ?? []) handler({ keyCode, repeat });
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
  const { state, listeners, dispatch } = mount(t);
  assert.deepEqual([...listeners.keys()], ['keydown', 'keyup', 'blur']);
  state.cleanups.forEach(cleanup => cleanup());
  state.cleanups.length = 0;
  assert.ok([...listeners.values()].every(handlers => handlers.size === 0));
  dispatch('keydown', 32);
  assert.equal(state.advances, 0);
});

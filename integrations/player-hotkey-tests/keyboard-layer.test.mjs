import test from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';

const { useKeyboardLayer } = await import(pathToFileURL(process.env.KEYBOARD_LAYER_BUNDLE));

function setup({ cover = false, focused = true } = {}) {
  const handlers = new Map();
  class HTMLElement { inert = false; style = {}; }
  const page = { activeElement: null, hasFocus: () => focused };
  const buttons = Array.from({ length: 3 }, (_, id) => ({ id, focus() { page.activeElement = this; } }));
  const title = new HTMLElement(), stage = new HTMLElement(), already = new HTMLElement();
  already.inert = true;
  const layer = new HTMLElement();
  Object.assign(layer, { querySelectorAll: () => buttons, contains: item => buttons.includes(item), parentElement: { children: [layer, title, stage, already] } });
  const start = cover ? new HTMLElement() : null;
  page.querySelector = () => start;
  let observed;
  Object.assign(globalThis, { HTMLElement, document: page,
    MutationObserver: class { constructor(fn) { observed = fn; } observe() {} disconnect() { observed = null; } },
    window: { addEventListener: (type, fn) => handlers.set(type, fn), removeEventListener: type => handlers.delete(type) } });
  globalThis.__layerCleanup = undefined;
  const open = (value = true) => { useKeyboardLayer({ current: layer }, value); };
  const send = (type, key, extra) => {
    const event = { key, stopped: false, prevented: false, stopPropagation() { this.stopped = true; }, preventDefault() { this.prevented = true; }, ...extra };
    handlers.get(type)?.(event); return event;
  };
  return { open, send, handlers, page, buttons, title, stage, already, layer, start, uncover: () => { start.inert = true; observed?.(); }, close: () => globalThis.__layerCleanup(), focus: () => { focused = true; send('focus'); } };
}

test('a language choice takes focus and no key, wheel or context menu reaches the game below', () => {
  const h = setup(); h.open();
  assert.equal(h.page.activeElement, h.buttons[0]);
  assert.deepEqual([h.title.inert, h.stage.inert, h.layer.inert], [true, true, false]);
  for (const key of ['Enter', ' ', 'Escape', 'Control', 'Tab']) {
    const event = h.send('keydown', key); assert.equal(event.stopped, true, key);
    assert.equal(event.prevented, false, key + ' keeps its native button behaviour');
  }
  for (const type of ['keyup', 'wheel', 'contextmenu']) assert.equal(h.send(type, 'Enter').stopped, true, type);
  assert.equal(h.send('keydown', 'F11').stopped, false);
});

test('arrows, Home and End move between choices and wrap', () => {
  const h = setup(); h.open();
  const at = key => { assert.equal(h.send('keydown', key).prevented, true); return h.page.activeElement.id; };
  assert.deepEqual(['ArrowRight', 'ArrowDown', 'ArrowRight', 'ArrowLeft', 'Home', 'End', 'ArrowUp'].map(at), [1, 2, 0, 2, 0, 2, 1]);
});

test('Enter after clicking the background returns to the choices without choosing or advancing', () => {
  const h = setup(); h.open(); h.page.activeElement = null;
  const event = h.send('keydown', 'Enter');
  assert.equal(event.prevented, true); assert.equal(event.stopped, true); assert.equal(h.page.activeElement, h.buttons[0]);
});

test('a host notice above the choices still answers Enter', () => {
  const h = setup(); h.open(); h.page.activeElement = { notice: true };
  const event = h.send('keydown', 'Enter');
  assert.equal(event.prevented, false); assert.equal(event.stopped, true); assert.ok(h.page.activeElement.notice);
});

test('the start cover keeps its own keys until it is dismissed', () => {
  const h = setup({ cover: true }); h.open();
  assert.equal(h.page.activeElement, null); assert.equal(h.send('keydown', 'Enter').stopped, false);
  h.uncover();
  assert.equal(h.page.activeElement, h.buttons[0]); assert.equal(h.send('keydown', 'Enter').stopped, true);
});

test('an unfocused preview frame does not take the caret until the author enters it', () => {
  const h = setup({ focused: false }); h.open();
  assert.equal(h.page.activeElement, null); h.focus(); assert.equal(h.page.activeElement, h.buttons[0]);
});

test('choosing a language restores exactly what was covered', () => {
  const h = setup(); h.open(false); assert.equal(h.handlers.size, 0); assert.equal(h.title.inert, false);
  h.open(); h.close();
  assert.equal(h.handlers.size, 0); assert.deepEqual([h.title.inert, h.stage.inert, h.already.inert], [false, false, true]);
});

'use strict';

const { randomUUID } = require('node:crypto');

// A Studio has one author library/service. Each open work owns one editor,
// preview session and auxiliary windows; focus never changes that ownership.
function createWindowRegistry({ newSessionId = randomUUID } = {}) {
  const editors = new Map();
  const owners = new Map();
  let library = null;
  let lastEditor = null;
  const live = win => win && !win.isDestroyed();
  const key = gameName => gameName.toLowerCase();
  function get(gameName) {
    const record = editors.get(key(gameName));
    return record && live(record.window) ? record : null;
  }
  function ownerOf(win) {
    const record = owners.get(win);
    return record && live(record.window) ? record : null;
  }
  return {
    get library() { return live(library) ? library : null; },
    setLibrary(win) { library = win; },
    get, ownerOf,
    register(gameName, win, previewSessionId = newSessionId()) {
      if (get(gameName)) throw new Error('作品已经在编辑窗口中打开。');
      const record = { gameName, window: win, previewSessionId, children: new Set() };
      editors.set(key(gameName), record); owners.set(win, record); lastEditor = record;
      return record;
    },
    attach(record, win) {
      if (editors.get(key(record.gameName)) !== record || !live(record.window)) throw new Error('所属编辑器已经关闭。');
      record.children.add(win); owners.set(win, record);
    },
    detach(win) {
      const record = owners.get(win);
      record?.children.delete(win); owners.delete(win);
    },
    remove(win) {
      const record = owners.get(win);
      if (!record || record.window !== win) return [];
      editors.delete(key(record.gameName)); owners.delete(win);
      const children = [...record.children];
      for (const child of children) owners.delete(child);
      record.children.clear();
      if (lastEditor === record) lastEditor = null;
      return children;
    },
    noteFocus(win) { const record = ownerOf(win); if (record) lastEditor = record; },
    active(win) { return ownerOf(win) || (lastEditor && live(lastEditor.window) ? lastEditor : null); },
    all() { return [...editors.values()].filter(record => live(record.window)); },
  };
}

module.exports = { createWindowRegistry };

(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.WorkbenchDrafts = api;
})(typeof window === 'object' ? window : globalThis, function () {
  'use strict';
  const KEY = 'makenovel.workbench.input-drafts.v1';
  const PREFIX = 'makenovel.workbench.input-drafts.v2:';
  const HASH = /^[a-f0-9]{64}$/;
  const warning = (code, message) => ({ code, message });
  const identity = item => JSON.stringify([item.workspaceId, item.gameName, item.path, item.nodeId, item.kind]);
  const key = item => JSON.stringify([identity(item), item.revision]);
  const scope = item => JSON.stringify([item.workspaceId, item.gameName, item.path]);
  const storageKey = item => PREFIX + scope(item);
  function validContext(item) {
    return item && HASH.test(item.workspaceId) && ['gameName', 'path', 'nodeId'].every(name => typeof item[name] === 'string' && item[name].length <= 2048)
      && item.gameName && item.path && ['text', 'statement'].includes(item.kind);
  }
  function validEntry(item) {
    return validContext(item) && HASH.test(item.revision) && typeof item.text === 'string' && typeof item.baseSnippet === 'string'
      && typeof item.token === 'string' && item.token.length > 0 && item.token.length <= 200 && Number.isSafeInteger(item.updatedAt) && item.updatedAt >= 0;
  }
  function create(storage, options = {}) {
    const maxChars = options.maxChars ?? 524288, maxEntries = options.maxEntries ?? 256, maxTextChars = options.maxTextChars ?? 65536;
    const clock = options.clock || Date.now; let sequence = 0;
    const token = options.token || (() => `${clock()}-${++sequence}-${Math.random().toString(36).slice(2)}`);
    const pending = new Map(), deletions = new Map(); let lastError = null;
    function load() {
      let legacy, records;
      try {
        if (!Number.isSafeInteger(storage.length) || typeof storage.key !== 'function') throw new Error('Storage enumeration unavailable');
        legacy = storage.getItem(KEY);
        const keys = [];
        for (let index = 0; index < storage.length; index++) {
          const name = storage.key(index);
          if (typeof name === 'string' && name.startsWith(PREFIX)) keys.push(name);
        }
        records = [...new Set(keys)].map(name => [name, storage.getItem(name)]).filter(([, raw]) => raw !== null);
      } catch { return { entries: [], error: warning('DRAFT_STORAGE_UNAVAILABLE', '无法读取本机输入草稿。本次输入仅暂留当前窗口，关闭前请复制备份。') }; }
      try {
        const validEntries = entries => Array.isArray(entries) && !entries.some(item => !validEntry(item)) && new Set(entries.map(key)).size === entries.length;
        const old = legacy === null ? { schemaVersion: 1, entries: [] } : JSON.parse(legacy);
        if (!old || old.schemaVersion !== 1 || !validEntries(old.entries)) throw new Error('unknown draft data');
        const migrated = new Set(), entries = [];
        for (const [name, raw] of records) {
          const value = JSON.parse(raw);
          const tuple = value && value.scope;
          if (!value || value.schemaVersion !== 2 || Object.keys(value).some(name => !['schemaVersion', 'scope', 'entries'].includes(name)) || !Array.isArray(tuple) || tuple.length !== 3
            || !validContext({ workspaceId: tuple[0], gameName: tuple[1], path: tuple[2], nodeId: '', kind: 'text' })
            || name !== PREFIX + JSON.stringify(tuple) || !validEntries(value.entries)
            || value.entries.some(item => scope(item) !== JSON.stringify(tuple))) throw new Error('unknown scoped draft data');
          migrated.add(JSON.stringify(tuple)); entries.push(...value.entries);
        }
        // A v2 scene is authoritative, including an empty tombstone after consumption.
        // The shared v1 value is a read-only migration source and is never rewritten.
        entries.push(...old.entries.filter(item => !migrated.has(scope(item))));
        return { entries };
      } catch { return { entries: [], error: warning('DRAFT_STORAGE_CORRUPT', '本机草稿记录损坏或版本无法识别，原记录未覆盖。本次输入仅暂留当前窗口，关闭前请复制备份。') }; }
    }
    function merged(entries) {
      const values = new Map(entries.map(item => [key(item), item]));
      for (const [itemKey, item] of pending) values.set(itemKey, item);
      for (const [itemKey, consumedToken] of deletions) if (values.get(itemKey)?.token === consumedToken) values.delete(itemKey);
      return [...values.values()];
    }
    function persist() {
      // Different native workbenches own different projects. Never read-modify-write
      // their shared JSON: each workspace/project/scene has an independent key.
      const capacity = entries => entries.length > maxEntries || JSON.stringify({ schemaVersion: 1, entries }).length > maxChars || entries.some(item => item.text.length > maxTextChars);
      const full = () => ({ ok: false, error: warning('DRAFT_CAPACITY', '本机草稿容量已满；已有记录未淘汰。本次输入仅暂留当前窗口，关闭前请复制备份。') });
      const initial = load(); if (initial.error) return { ok: false, error: initial.error };
      const scopes = new Set([...pending.values()].map(scope));
      for (const item of initial.entries) if (deletions.has(key(item))) scopes.add(scope(item));
      if (capacity(merged(initial.entries))) return full();
      try {
        for (const scene of scopes) {
          const current = load(); if (current.error) return { ok: false, error: current.error };
          const entries = merged(current.entries);
          if (capacity(entries)) return full();
          const name = PREFIX + scene, previous = storage.getItem(name);
          const raw = JSON.stringify({ schemaVersion: 2, scope: JSON.parse(scene), entries: entries.filter(item => scope(item) === scene) });
          storage.setItem(name, raw);
          if (storage.getItem(name) !== raw) return { ok: false, error: warning('DRAFT_WRITE_UNCONFIRMED', '本机草稿写入后未确认一致，当前输入仍在窗口中；关闭前请复制备份。') };
          // Two owners may pass the preflight budget simultaneously. Recheck after
          // publication and roll back only our own key, never another scene's data.
          const confirmed = load();
          if (confirmed.error || capacity(confirmed.entries)) {
            if (storage.getItem(name) === raw) {
              if (previous === null) storage.removeItem(name); else storage.setItem(name, previous);
            }
            return confirmed.error ? { ok: false, error: confirmed.error } : full();
          }
          for (const item of [...current.entries, ...pending.values()]) if (scope(item) === scene) deletions.delete(key(item));
          for (const [itemKey, item] of pending) if (scope(item) === scene) pending.delete(itemKey);
        }
        return { ok: true };
      } catch { return { ok: false, error: warning('DRAFT_WRITE_FAILED', '本机草稿未能保存，可能是空间或权限不足。当前输入仍在窗口中，关闭前请复制备份。') }; }
    }
    function flush() { const result = persist(); lastError = result.error || null; return result; }
    function read(context, revision) {
      if (!validContext(context) || !HASH.test(revision)) return { current: null, stale: [], error: warning('DRAFT_IDENTITY_MISSING', '缺少作品目录身份，无法安全恢复本机草稿。请重新读取场景。') };
      const loaded = load();
      const entries = merged(loaded.entries).filter(item => identity(item) === identity(context));
      const selected = entries.find(item => item.revision === revision) || null;
      return { current: selected, localOnly: !!selected && pending.has(key(selected)),
        stale: entries.filter(item => item.revision !== revision).sort((a, b) => b.updatedAt - a.updatedAt), error: loaded.error || lastError };
    }
    function put(context, revision, text, baseSnippet = '') {
      if (!validContext(context) || !HASH.test(revision) || typeof text !== 'string' || typeof baseSnippet !== 'string') return { ok: false, error: warning('DRAFT_IDENTITY_MISSING', '缺少有效作品目录身份，当前输入未持久保存。请复制备份后重新读取场景。') };
      const entry = { workspaceId: context.workspaceId, gameName: context.gameName, path: context.path, nodeId: context.nodeId, kind: context.kind,
        revision, text, baseSnippet: baseSnippet.slice(0, 4000), updatedAt: clock(), token: token() };
      pending.set(key(entry), entry); deletions.delete(key(entry));
      const result = flush(); return { ...result, entry };
    }
    function consume(references) {
      const loaded = load(); let removed = 0;
      const entries = merged(loaded.entries);
      for (const reference of references || []) {
        if (!validEntry(reference)) continue;
        const latest = entries.find(item => key(item) === key(reference));
        if (latest?.token !== reference.token) continue;
        deletions.set(key(reference), reference.token); removed++;
      }
      if (!removed) return { ok: !loaded.error, error: loaded.error, removed: 0 };
      return { ...flush(), removed };
    }
    return { read, put, consume };
  }
  return { create, key: KEY, storageKey, prefix: PREFIX };
});

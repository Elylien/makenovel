'use strict';
(() => {
  const key = 'makenovel-studio-appearance-v1';
  const choices = new Set(['system', 'light', 'dark']);
  let system;
  try { system = window.matchMedia?.('(prefers-color-scheme: dark)'); } catch { /* Keep a usable local palette if system matching is unavailable. */ }
  const control = document.getElementById('appearance');
  let selected = 'system';
  let previous;
  try { const saved = window.localStorage.getItem(key); if (choices.has(saved)) previous = selected = saved; } catch { /* A usable palette never depends on storage. */ }
  let change = 0;
  const shared = window.studioAppearance;
  function apply() {
    document.documentElement.dataset.theme = selected === 'system' ? (system?.matches ? 'dark' : 'light') : selected;
    if (control) control.value = selected;
  }
  if (control) control.addEventListener('change', () => {
    change++;
    selected = choices.has(control.value) ? control.value : 'system';
    if (shared) void shared.choose(selected, false).catch(() => {});
    try { window.localStorage.setItem(key, selected); } catch { /* Keep the current window selection. */ }
    apply();
  });
  const systemChanged = () => { if (selected === 'system') apply(); };
  if (system?.addEventListener) system.addEventListener('change', systemChanged);
  else system?.addListener?.(systemChanged);
  window.addEventListener('storage', event => {
    if (shared || (event.key !== null && event.key !== key)) return;
    selected = choices.has(event.newValue) ? event.newValue : 'system';
    apply();
  });
  apply();
  if (shared) {
    shared.listen(value => {
      if (!choices.has(value)) return;
      change++;
      selected = value;
      apply();
    });
    void shared.choose(previous, true).then(value => {
      if (!change && choices.has(value)) { selected = value; apply(); }
    }).catch(() => {});
  }
})();

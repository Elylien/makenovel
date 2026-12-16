'use strict';
const element = id => document.getElementById(id);
let busy = false;
const introKey = 'makenovel-player-intro-v1';
const themeKey = 'makenovel-player-theme-v1';
function preference(key, value) {
  try {
    if (value === undefined) return localStorage.getItem(key);
    localStorage.setItem(key, value);
  } catch { element('preference-error').hidden = false; }
}
let guideSeen = preference(introKey) === 'seen';
const prefersDark = window.matchMedia('(prefers-color-scheme: dark)');
const theme = element('theme');
const stored = preference(themeKey);
theme.value = ['light', 'dark'].includes(stored) ? stored : 'system';
function applyTheme() {
  document.documentElement.dataset.theme = theme.value === 'system' ? (prefersDark.matches ? 'dark' : 'light') : theme.value;
  void window.shelf.theme(theme.value);
}
applyTheme();
prefersDark.addEventListener('change', applyTheme);
theme.addEventListener('change', () => { preference(themeKey, theme.value); applyTheme(); });
function guide(show, focus = false) {
  element('guide').hidden = !show;
  element('guide-toggle').setAttribute('aria-expanded', String(show));
  if (focus) (show ? element('guide').querySelector('h2') : element('guide-toggle')).focus();
  guideSeen = true;
  preference(introKey, 'seen');
}
element('guide-toggle').addEventListener('click', () => guide(element('guide').hidden, true));
element('guide-close').addEventListener('click', () => guide(false, true));
element('help').addEventListener('click', () => window.shelf.help('home'));
element('save-help').addEventListener('click', () => window.shelf.help('saves'));
element('trouble').addEventListener('click', () => window.shelf.help('troubleshooting'));

function drawBooks(entries) {
  const list = element('books');
  list.replaceChildren();
  element('empty').hidden = entries.length !== 0;
  element('count').textContent = entries.length ? `${entries.length} 个版本` : '';
  for (const entry of entries) {
    const row = element('book').content.firstElementChild.cloneNode(true);
    const open = row.querySelector('.open');
    open.addEventListener('click', () => entry.available ? window.shelf.recent(entry.id) : window.shelf.locate(entry.id));
    row.querySelector('.cover').textContent = Array.from(entry.title)[0] || '书';
    row.querySelector('.cover').classList.add(`color-${parseInt(entry.id[0], 16) % 4}`);
    row.querySelector('strong').textContent = entry.title;
    const date = new Date(entry.playedAt).toLocaleString('zh-CN', {
      year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
    });
    const size = entry.bytes < 1048576 ? `${Math.ceil(entry.bytes / 1024)} KiB` : `${(entry.bytes / 1048576).toFixed(1)} MiB`;
    row.querySelector('.details').textContent = `${date} · ${size} · 版本 ${entry.id.slice(0, 8)}`;
    row.querySelector('.file').textContent = entry.available ? entry.basename : `原文件已移动、变更或无法访问 · ${entry.basename}`;
    row.querySelector('.action').textContent = entry.available ? '进入游戏' : '重新定位';
    open.title = [entry.description, entry.path].filter(Boolean).join('\n');
    row.classList.toggle('missing', !entry.available);
    const forget = row.querySelector('.forget');
    forget.setAttribute('aria-label', `移除《${entry.title}》的最近记录`);
    forget.addEventListener('click', () => window.shelf.forget(entry.id));
    list.appendChild(row);
  }
}

window.shelf.listen(state => {
  const changed = busy !== state.busy;
  busy = state.busy;
  element('status').hidden = !state.message;
  element('message').textContent = state.message;
  element('progress').hidden = !busy;
  element('progress').value = state.percent || 0;
  element('cancel').hidden = !busy;
  element('trouble').hidden = busy || !state.message;
  if (!guideSeen && state.explainShelf) guide(true);
  element('pick').disabled = busy;
  if (changed) element('books').inert = busy;
  if (state.entries) drawBooks(state.entries);
});
element('pick').addEventListener('click', () => window.shelf.pick());
element('cancel').addEventListener('click', () => window.shelf.cancel());
window.addEventListener('keydown', event => {
  if (event.ctrlKey && event.code === 'KeyO' && !busy) {
    event.preventDefault();
    if (!event.repeat) window.shelf.pick();
  }
  if (event.key === 'Escape' && !event.isComposing) {
    if (busy) window.shelf.cancel();
    else if (!element('guide').hidden) guide(false, true);
  }
});
window.addEventListener('dragenter', event => {
  if (!busy && event.dataTransfer.types.includes('Files')) element('drop').hidden = false;
});
window.addEventListener('dragleave', event => { if (!event.relatedTarget) element('drop').hidden = true; });
window.addEventListener('drop', () => { element('drop').hidden = true; });

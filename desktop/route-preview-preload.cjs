'use strict';
const { contextBridge, ipcRenderer } = require('electron');

if (process.isMainFrame) {
  const plan = new Promise(resolve => ipcRenderer.once('makenovel-route-plan', (_event, value) => resolve(value)));
  const loaded = new Promise(resolve => window.addEventListener('DOMContentLoaded', resolve, { once: true }));
  let state = 'seeking';
  // This window never exposes the Studio bridge. The work only receives a read-only
  // replay plan and can release its own input guard or report a replay failure.
  contextBridge.exposeInMainWorld('__makenovelCapabilities', { runtimeAI: false });
  contextBridge.exposeInMainWorld('makeNovelRoutePreview', {
    read: () => plan,
    ready: () => update('ready'),
    fail: detail => update('failed', typeof detail === 'string' ? detail.slice(0, 240) : ''),
  });
  const timeout = setTimeout(() => update('failed', '定位超时，请检查作品和本机引擎。'), 30000);
  function update(next, detail) {
    if (state === 'failed' || (next === 'ready' && state !== 'seeking')) return;
    clearTimeout(timeout);
    state = next;
    void loaded.then(() => paint(detail));
  }
  // Suppress WebGAL shortcuts until the author deliberately resumes. A key used to
  // activate a toolbar button must not also advance the underlying game.
  for (const event of ['keydown', 'keyup', 'keypress', 'wheel', 'contextmenu']) {
    window.addEventListener(event, e => {
      if (e.target === host) {
        if (event.startsWith('key')) e.stopImmediatePropagation();
      } else if (state !== 'playing') {
        e.stopImmediatePropagation();
        if (event !== 'keydown' || e.key !== 'Tab') e.preventDefault();
      }
    }, { capture: true, passive: false });
  }
  let host, frame, bar, summary = '';
  const add = (tag, text, action) => {
    const node = document.createElement(tag);
    node.textContent = text;
    if (action) node.addEventListener('click', e => { e.stopPropagation(); action(); });
    bar.append(node);
    return node;
  };
  function paint(detail) {
    if (!bar) return;
    host.dataset.state = state;
    frame.className = state;
    bar.replaceChildren();
    const exit = () => window.close();
    if (state === 'seeking') add('output', '正在还原前文…');
    if (state === 'failed') add('output', detail || '未能还原这句对白，请重新试走。').setAttribute('role', 'alert');
    if (state === 'ready') {
      add('output', summary).title = '仅还原当前舞台和剧情状态，不写入玩家存档。';
      add('button', '从此试玩', () => { state = 'playing'; paint(); }).className = 'primary';
    }
    if (state === 'playing') add('output', '试玩中');
    if (state === 'playing' || state === 'ready') {
      add('button', state === 'playing' ? '回到本句' : '重播本句', () => location.reload());
    }
    add('button', '返回工作台', exit).title = 'F7';
  }
  void loaded.then(() => {
    host = document.createElement('aside');
    host.id = 'makenovel-route-preview';
    host.setAttribute('aria-label', '路线预览');
    const root = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = `
      :host{all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none}
      section{position:absolute;inset:0;display:flex;justify-content:center;align-items:flex-start;pointer-events:auto}
      .seeking,.failed{align-items:center;background:#15171edb}
      .playing{pointer-events:none;justify-content:flex-end}
      div{display:flex;gap:6px;align-items:center;margin:12px;max-width:calc(100vw - 48px);pointer-events:auto;
        font:13px/1.5 "Segoe UI","Microsoft YaHei UI",sans-serif;padding:6px;border-radius:8px;background:#20232bee;
        border:1px solid #ffffff2a;box-shadow:0 4px 16px #0003;color:#f3f5fa;letter-spacing:normal}
      .playing div{opacity:.72}
      .playing div:hover,.playing div:focus-within{opacity:1}
      output{padding:0 8px;white-space:nowrap;text-overflow:ellipsis;overflow:hidden}
      .failed output{max-width:390px;white-space:normal;overflow-wrap:anywhere;padding:6px 12px}
      button{font:inherit;white-space:nowrap;padding:6px 12px;border-radius:5px;background:#ffffff12;color:inherit;border:0;cursor:pointer}
      button:hover{background:#ffffff23}
      button.primary{background:#295bd3;color:white}
      button.primary:hover{background:#3469e2}
      button:focus-visible{outline:2px solid #aecbff;outline-offset:2px}`;
    frame = document.createElement('section');
    bar = document.createElement('div');
    bar.setAttribute('aria-live', 'polite');
    for (const type of ['click', 'pointerdown', 'pointerup', 'mousedown', 'mouseup', 'dblclick', 'touchstart', 'touchend']) {
      frame.addEventListener(type, e => e.stopPropagation());
    }
    frame.append(bar);
    root.append(style, frame);
    document.body.append(host);
    paint();
    void plan.then(({ target }) => {
      summary = target.path.slice('game/scene/'.length) + ' · 第 ' + target.line + ' 行' + (target.visit > 1 ? ' · 第 ' + target.visit + ' 次' : '');
      if (state === 'ready') paint();
    });
  });
}

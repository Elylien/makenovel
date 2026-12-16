'use strict';

(() => {
  const api = window.figureAlignment;
  const el = id => document.getElementById(id);
  const selected = new Map();
  const images = new Map();
  let assets = new Map(), plans = [];
  let current = '', reference = '', opened = null, dirty = false, busy = false;
  let originalRect = null;

  function message(text, tone = '') {
    el('status').textContent = text;
    el('status').dataset.tone = tone;
  }
  function option(value, text) {
    const node = document.createElement('option');
    node.value = value;
    node.textContent = text;
    return node;
  }
  async function perform(pending, fn) {
    if (busy) return;
    busy = true;
    el('workspace').disabled = true;
    message(pending);
    try {
      await fn();
      if (!selected.has(current)) current = selected.keys().next().value || '';
      if (!selected.has(reference)) reference = selected.keys().next().value || '';
      for (const item of selected.values()) {
        if (item.path !== current && item.path !== reference) {
          if (item.info) item.info.dataUrl = '';
        } else if (item.info && !item.info.dataUrl) await inspect(item);
      }
    }
    catch (error) { message(error?.message || String(error), 'error'); }
    finally {
      busy = false;
      el('workspace').disabled = false;
      render();
    }
  }
  function allowReplace() {
    return !dirty || window.confirm('放弃当前方案中尚未保存的修改？');
  }
  window.addEventListener('beforeunload', event => {
    if (dirty) { event.preventDefault(); event.returnValue = false; }
  });
  function outdated(item) {
    return assets.has(item.path) && assets.get(item.path).revision !== item.revision;
  }
  function coordinates(item) {
    return outdated(item) ? item.trial : item.anchor;
  }
  function number(value, max) {
    if (value === '' || value == null) return null;
    const n = Number(value);
    return Number.isInteger(n) && n >= 0 && n <= max ? n : null;
  }
  function anchor(item) {
    if (!item?.info || !assets.has(item.path)) return null;
    const raw = coordinates(item);
    const x = number(raw?.x, item.info.width), y = number(raw?.y, item.info.height);
    return x === null || y === null ? null : { x, y };
  }
  function issue(item) {
    if (!assets.has(item.path)) return '文件缺失，请取消勾选或恢复源文件。';
    if (item.error) return item.error;
    if (!item.info) return '尚未读取源图，请刷新目录重试。';
    if (outdated(item)) return '源图已变更。请检查新版原图的锚点，再点击“确认新版锚点”。';
    if (!anchor(item)) return '请输入原图范围内的整数锚点。';
    return '';
  }
  async function inspect(item) {
    const source = assets.get(item.path);
    item.error = '';
    if (!source) { item.info = null; item.trial = null; return; }
    const same = item.info?.revision === source.revision;
    const shown = item.path === current || item.path === reference;
    if (same && (!shown || item.info.dataUrl)) return;
    if (!same) { item.info = null; item.trial = null; }
    try {
      const info = await api.inspect({ path: source.path, revision: source.revision });
      if (info.revision !== source.revision || info.path !== item.path) throw new Error('源图版本不一致，请刷新目录重试。');
      item.info = { ...info, dataUrl: shown ? info.dataUrl : '' };
      if (outdated(item) && !item.trial) item.trial = { ...info.anchor };
      else if (!item.anchor) item.anchor = { ...info.anchor };
    } catch (error) { item.error = error?.message || String(error); }
  }
  function setCatalog(list) {
    el('game-name').textContent = list.gameName;
    assets = new Map(list.assets.map(asset => [asset.path, asset]));
    plans = list.plans;
    renderPlans();
  }
  function renderPlans(preferred = el('plans').value) {
    el('plans').replaceChildren(option('', '选择方案'), ...plans.map(plan => option(plan.name, plan.name)));
    if (plans.some(plan => plan.name === preferred)) el('plans').value = preferred;
  }
  function refresh() {
    return perform('正在读取立绘目录…', async () => {
      setCatalog(await api.list());
      for (const item of selected.values()) await inspect(item);
      message(selected.size ? '已保留当前校准。' : '');
    });
  }
  function commonFrame() {
    if (!selected.size) return null;
    let left = 0, right = 0, top = 0, bottom = 0;
    for (const item of selected.values()) {
      const point = anchor(item);
      if (!point) return null;
      const b = item.info.bounds;
      left = Math.min(left, b.left - point.x);
      right = Math.max(right, b.right - point.x);
      top = Math.min(top, b.top - point.y);
      bottom = Math.max(bottom, b.bottom - point.y);
    }
    return { width: right - left, height: bottom - top, x: -left, y: -top };
  }
  function renderCatalog() {
    const query = el('search').value.trim().toLowerCase();
    const paths = new Set([...selected.keys(), ...assets.keys()]);
    const fragment = document.createDocumentFragment();
    for (const path of paths) {
      if (query && !path.toLowerCase().includes(query)) continue;
      const row = document.createElement('label');
      row.className = 'asset';
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.value = path;
      check.checked = selected.has(path);
      check.disabled = !check.checked && selected.size >= 24;
      const copy = document.createElement('span');
      copy.textContent = path;
      const item = selected.get(path);
      if (item && issue(item)) {
        const hint = document.createElement('small');
        hint.textContent = !assets.has(path) ? '缺失' : outdated(item) ? '待校准新版' : '待处理';
        copy.append(hint);
      }
      row.append(check, copy);
      fragment.append(row);
    }
    const empty = !fragment.childElementCount;
    el('assets').replaceChildren(fragment);
    el('empty').textContent = empty ? (assets.size || selected.size ? '没有匹配的路径。' : '作品立绘目录中没有 PNG 文件。') : '';
  }
  function renderControls() {
    const item = selected.get(current);
    const problems = [...selected.values()].filter(pic => issue(pic)).length;
    const enough = selected.size >= 2 && selected.size <= 24;
    const frame = commonFrame();
    const oversized = frame && (frame.width > 8192 || frame.height > 8192 || frame.width * frame.height > 8388608);
    const valid = enough && !problems && !oversized;
    el('plan-state').textContent = (opened?.name || '新方案') + (dirty ? ' · 有未保存修改' : '');
    el('load').disabled = !el('plans').value;
    el('selected-count').textContent = selected.size + ' / 24';
    el('current-size').textContent = item?.info ? '原图 ' + item.info.width + ' × ' + item.info.height + ' px' : '';
    const reason = item ? issue(item) : '';
    el('image-warning').hidden = !reason;
    el('image-warning').textContent = reason;
    el('reset').disabled = !item?.info;
    el('accept').hidden = !item || !outdated(item);
    el('accept').disabled = !anchor(item);
    for (const axis of ['x','y']) el('anchor-' + axis).disabled = !item?.info;
    const overlay = !!reference && !!current && reference !== current;
    el('overlay').disabled = !overlay;
    el('opacity').disabled = !overlay || !el('overlay').checked;
    el('canvas-size').textContent = frame ? frame.width + ' × ' + frame.height + ' px · 公共锚点 (' + frame.x + ', ' + frame.y + ')' + (problems ? ' · 待校准' : '') : '选定立绘并补齐锚点后可查看公共画布。';
    el('output-note').textContent = !enough ? '请至少勾选两张立绘。'
      : problems ? '有 ' + problems + ' 张立绘需要处理。请选择对应文件校准，或取消勾选。'
        : oversized ? '公共画布超过限制。请调整锚点，使每边不超过 8192 像素、总面积不超过 8388608 像素。'
        : '将生成 ' + selected.size + ' 张同画布 PNG。原图会保留。';
    el('generate').disabled = !valid || !el('folder').value.trim();
    const typed = el('plan-name').value.trim();
    el('save').disabled = !valid || !typed || !!(opened && typed !== opened.name);
    el('save-as').disabled = !valid || !opened || !typed || typed === opened.name;
  }
  function render() {
    if (!selected.has(current)) current = selected.keys().next().value || '';
    if (!selected.has(reference)) reference = selected.keys().next().value || '';
    for (const [id, value] of [['current',current], ['reference',reference]]) {
      const select = el(id);
      const choices = [...selected.keys()].map(path => option(path, path));
      select.replaceChildren(...(choices.length ? choices : [option('', '请先勾选立绘')]));
      select.value = value;
      select.disabled = !selected.size;
    }
    const item = selected.get(current);
    for (const axis of ['x','y']) {
      const input = el('anchor-' + axis);
      input.value = item && coordinates(item)?.[axis] != null ? coordinates(item)[axis] : '';
      input.max = item?.info?.[axis === 'x' ? 'width' : 'height'] ?? '';
    }
    renderCatalog();
    renderControls();
    draw();
  }

  // Limit decoded bitmaps to the two figures currently displayed.
  function imageFor(item) {
    if (!item?.info?.dataUrl) return null;
    let cached = images.get(item.path);
    if (cached?.revision === item.info.revision) return cached.image.complete && cached.image.naturalWidth ? cached.image : null;
    const image = new Image();
    cached = { revision: item.info.revision, image };
    images.set(item.path, cached);
    image.onload = () => { if (images.get(item.path) === cached) draw(); };
    image.onerror = () => { if (images.get(item.path) === cached) message('预览图读取失败，请刷新目录重新读取。', 'error'); };
    image.src = item.info.dataUrl;
    return null;
  }
  function viewport(canvas, width, height) {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (w < 16 || h < 16) return null;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const pixelW = Math.round(w * dpr), pixelH = Math.round(h * dpr);
    if (canvas.width !== pixelW || canvas.height !== pixelH) { canvas.width = pixelW; canvas.height = pixelH; }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (!width || !height) return null;
    const scale = Math.min((w - 12) / width, (h - 12) / height);
    const cw = width * scale, ch = height * scale;
    const x = (w - cw) / 2, y = (h - ch) / 2;
    ctx.save();
    ctx.beginPath(); ctx.rect(x, y, cw, ch); ctx.clip();
    ctx.fillStyle = '#d8dce1'; ctx.fillRect(x, y, cw, ch);
    ctx.fillStyle = '#aeb5be';
    for (let row = 0; row < Math.ceil(ch / 10); row++) {
      for (let col = row % 2; col < Math.ceil(cw / 10); col += 2) ctx.fillRect(x + col * 10, y + row * 10, 10, 10);
    }
    return { ctx, x, y, scale, width, height };
  }
  function marker(view, point) {
    const { ctx, scale } = view;
    const x = view.x + point.x * scale, y = view.y + point.y * scale;
    ctx.beginPath(); ctx.arc(x, y, 4, 0, 2 * Math.PI);
    ctx.moveTo(x - 9, y); ctx.lineTo(x + 9, y);
    ctx.moveTo(x, y - 9); ctx.lineTo(x, y + 9);
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 4; ctx.stroke();
    ctx.strokeStyle = '#8d1a47'; ctx.lineWidth = 1.5; ctx.stroke();
  }
  function draw() {
    for (const key of images.keys()) if (key !== current && key !== reference) images.delete(key);
    const item = selected.get(current), ref = selected.get(reference);
    const point = anchor(item), info = item?.info;
    const currentImage = imageFor(item);
    originalRect = viewport(el('original'), info?.width, info?.height);
    if (originalRect) {
      const v = originalRect;
      if (currentImage) v.ctx.drawImage(currentImage, v.x, v.y, v.width * v.scale, v.height * v.scale);
      v.ctx.restore();
      if (point) marker(v, point);
    }
    const frame = commonFrame();
    const v = viewport(el('comparison'), frame?.width, frame?.height);
    if (!v) return;
    function layer(pic, bitmap, opacity) {
      const a = anchor(pic);
      if (!a || !bitmap) return;
      v.ctx.globalAlpha = opacity;
      v.ctx.drawImage(bitmap, v.x + (frame.x - a.x) * v.scale, v.y + (frame.y - a.y) * v.scale,
        pic.info.width * v.scale, pic.info.height * v.scale);
    }
    const overlay = ref !== item && el('overlay').checked;
    if (overlay) layer(ref, imageFor(ref), 1);
    layer(item, currentImage, overlay ? Number(el('opacity').value) / 100 : 1);
    v.ctx.restore();
    marker(v, frame);
  }

  function resetSession() {
    selected.clear();
    images.clear();
    opened = null;
    current = reference = '';
    el('plan-name').value = '';
    el('plans').value = '';
    el('output').hidden = true;
    dirty = false;
  }
  function saveItems() {
    if (selected.size < 2 || selected.size > 24 || [...selected.values()].some(item => issue(item))) {
      throw new Error('请选择 2 至 24 张可用立绘，并完成锚点校准。');
    }
    const order = [reference, ...[...selected.keys()].filter(path => path !== reference)];
    return order.map(path => ({ path, revision: selected.get(path).revision, anchor: anchor(selected.get(path)) }));
  }
  function savePlan(asNew) {
    return perform('正在校验并保存方案…', async () => {
      const name = el('plan-name').value.trim();
      const plan = await api.savePlan({ name, revision: asNew ? null : opened?.revision ?? null, items: saveItems() });
      opened = { name: plan.name, revision: plan.revision };
      plans = [...plans.filter(p => p.name !== plan.name), opened].sort((a,b) => a.name.localeCompare(b.name, 'zh-CN'));
      el('plan-name').value = plan.name;
      renderPlans(plan.name);
      dirty = false;
      message('已保存方案「' + plan.name + '」。', 'success');
    });
  }
  function loadPlan() {
    const name = el('plans').value;
    if (!name || !allowReplace()) return;
    return perform('正在打开方案并核对源图…', async () => {
      const list = await api.list();
      const plan = await api.loadPlan(name);
      resetSession();
      setCatalog(list);
      opened = { name: plan.name, revision: plan.revision };
      el('plan-name').value = plan.name;
      el('plans').value = plan.name;
      for (const item of plan.items) selected.set(item.path, { ...item, anchor: { ...item.anchor } });
      reference = plan.items[0].path;
      current = plan.items[1]?.path || reference;
      for (const item of selected.values()) await inspect(item);
      const problem = [...selected.values()].find(item => issue(item));
      if (problem) current = problem.path;
      message(problem ? '已打开方案。请处理标记的立绘后再生成。' : '已打开方案「' + name + '」。');
    });
  }
  function changePoint(x, y) {
    const item = selected.get(current);
    if (busy || !item?.info) return;
    const value = { x, y };
    if (outdated(item)) item.trial = value;
    else item.anchor = value;
    dirty = true;
    renderControls();
    draw();
  }
  el('refresh').addEventListener('click', refresh);
  el('plans').addEventListener('change', renderControls);
  el('load').addEventListener('click', loadPlan);
  el('new').addEventListener('click', () => {
    if (!allowReplace()) return;
    resetSession(); render(); message('新方案已就绪，请勾选立绘。');
  });
  el('search').addEventListener('input', renderCatalog);
  el('assets').addEventListener('change', event => {
    const input = event.target, path = input.value;
    if (input.type !== 'checkbox' || busy) return;
    perform('正在更新所选立绘…', async () => {
      if (input.checked) {
        if (!assets.has(path) || selected.size >= 24) return;
        const item = { ...assets.get(path), anchor: null };
        selected.set(path, item);
        current = path;
        if (!reference) reference = path;
        await inspect(item);
      } else selected.delete(path);
      dirty = true;
      message('已勾选 ' + selected.size + ' 张立绘。');
    });
  });
  for (const id of ['reference','current']) {
    el(id).addEventListener('change', () => perform('正在读取预览…', async () => {
      if (id === 'reference') { reference = el(id).value; dirty = true; }
      else current = el(id).value;
      message(id === 'reference' ? '已切换基准立绘。' : '已切换当前立绘。');
    }));
  }
  el('overlay').addEventListener('change', () => { renderControls(); draw(); });
  el('opacity').addEventListener('input', draw);
  for (const axis of ['x','y']) {
    el('anchor-' + axis).addEventListener('input', () => changePoint(el('anchor-x').value, el('anchor-y').value));
    el('anchor-' + axis).addEventListener('change', renderCatalog);
  }
  el('original').addEventListener('click', event => {
    const v = originalRect;
    if (!v || busy) return;
    const bbox = el('original').getBoundingClientRect();
    const x = (event.clientX - bbox.left - v.x) / v.scale, y = (event.clientY - bbox.top - v.y) / v.scale;
    if (x < 0 || y < 0 || x > v.width || y > v.height) return;
    changePoint(Math.round(x), Math.round(y)); render();
  });
  el('reset').addEventListener('click', () => {
    const point = selected.get(current)?.info?.anchor;
    if (point) { changePoint(point.x, point.y); render(); }
  });
  el('accept').addEventListener('click', () => {
    const item = selected.get(current), value = anchor(item);
    if (!item?.info || !value || !outdated(item)) return;
    item.anchor = value;
    item.revision = item.info.revision;
    item.trial = null;
    dirty = true; render(); message('已确认当前新版立绘的锚点。');
  });
  el('plan-name').addEventListener('input', () => { dirty = true; renderControls(); });
  el('folder').addEventListener('input', renderControls);
  el('save').addEventListener('click', () => savePlan(false));
  el('save-as').addEventListener('click', () => savePlan(true));
  el('generate').addEventListener('click', () => perform('正在生成对齐后的 PNG…', async () => {
    const result = await api.generate({ folder: el('folder').value.trim(), items: saveItems() });
    el('output-summary').textContent = result.folder + ' · ' + result.paths.length + ' 张 PNG · ' + result.width + ' × ' + result.height + ' px';
    el('output-paths').replaceChildren(...result.paths.map(path => {
      const line = document.createElement('li'); line.textContent = path; return line;
    }));
    el('output').hidden = false; el('output').open = true;
    message('已生成对齐立绘。下方列出了写入作品的文件路径。', 'success');
  }));
  new ResizeObserver(draw).observe(el('original'));
  new ResizeObserver(draw).observe(el('comparison'));
  refresh();
})();

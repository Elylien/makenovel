'use strict';

function createWorkbenchSearch() {
  const query = byId('story-query');
  const matchCase = byId('story-case');
  const summary = byId('story-search-summary');
  const list = byId('story-search-list');
  let report = null;
  let generation = 0;
  let locatedButton = null;

  function clear(message = '', resetInput = false) {
    generation++;
    report = null;
    locatedButton = null;
    if (resetInput) { query.value = ''; matchCase.checked = false; }
    summary.textContent = message;
    list.replaceChildren();
    byId('story-search-paging').hidden = true;
    byId('back-to-search').hidden = true;
  }

  function updateControls(blocked) {
    byId('story-search-submit').disabled = blocked || !view.gameName || !query.value.length;
    byId('story-search-prev').disabled = blocked || !report || report.offset === 0;
    byId('story-search-next').disabled = blocked || !report || report.offset + report.limit >= report.totalLines;
    for (const item of list.children) item.children[0].disabled = blocked;
  }

  function render(page) {
    locatedButton = null;
    byId('back-to-search').hidden = true;
    list.replaceChildren();
    summary.textContent = page.totalLines
      ? `已查找 ${page.scannedScenes} 个场景，在 ${page.totalLines} 行中找到 ${page.totalMatches} 处匹配。`
      : `已查找 ${page.scannedScenes} 个场景，没有找到「${page.query}」。`;
    for (const match of page.matches) {
      const button = element('button', undefined, 'story-hit');
      button.type = 'button';
      button.dataset.path = match.path; button.dataset.line = String(match.line);
      const location = element('small', `${relative(match.path)} · 第 ${match.line} 行，第 ${match.column} 列`);
      const snippet = element('code');
      let cursor = 0;
      if (match.excerptStart > 0) snippet.append(document.createTextNode('…'));
      for (const range of match.ranges) {
        snippet.append(document.createTextNode(match.excerpt.slice(cursor, range.start)),
          element('mark', match.excerpt.slice(range.start, range.end)));
        cursor = range.end;
      }
      snippet.append(document.createTextNode(match.excerpt.slice(cursor)));
      if (match.excerptStart + match.excerpt.length < match.lineLength) snippet.append(document.createTextNode('…'));
      button.append(location, snippet);
      if (match.matchCount > match.ranges.length) button.append(element('small', `本行共 ${match.matchCount} 处匹配`));
      button.onclick = () => locate(page, match, button);
      const li = element('li'); li.append(button); list.append(li);
    }
    byId('story-search-paging').hidden = page.totalLines <= page.limit;
    byId('story-search-page').textContent = `第 ${Math.floor(page.offset / page.limit) + 1} / ${Math.ceil(page.totalLines / page.limit)} 页`;
  }

  function search(offset = 0) {
    if (view.busy || view.discarding || !view.gameName || !query.value.length) return;
    const input = { gameName: view.gameName, query: query.value, caseSensitive: !!matchCase.checked, offset, limit: 50 };
    const workspace = offset ? report?.workspaceId : null;
    clear('正在查找已保存的剧本…');
    const token = generation;
    return perform('正在查找剧本…', async epoch => {
      try {
        const page = await request('search-story', input, epoch);
        if (generation !== token) { status('查找条件已更改，按 Enter 重新查找。'); return; }
        if (page.gameName !== input.gameName || page.query !== input.query || page.caseSensitive !== input.caseSensitive ||
            (workspace && workspace !== page.workspaceId) || (offset > 0 && !page.matches.length)) {
          throw new Error('作品或查找结果已变化，请重新查找。');
        }
        report = page; render(page); status('剧本查找完成。');
      } catch (error) {
        if (epoch !== view.epoch) return;
        if (generation !== token) { status('查找条件已更改，按 Enter 重新查找。'); return; }
        clear('查找未完成，请重新查找。'); throw error;
      }
    }, { preserveReview: true });
  }

  function locate(page, match, button) {
    if (view.busy || view.discarding || page !== report || page.gameName !== view.gameName) return;
    return perform('正在读取并核对命中的场景…', async epoch => {
      try {
        const source = await request('source', { gameName: page.gameName, path: match.path }, epoch);
        if (report !== page) return;
        if (source.gameName !== page.gameName || source.workspaceId !== page.workspaceId ||
            source.path !== match.path || source.revision !== match.revision) {
          throw new Error('资料库或原句已变化，请重新查找后定位。');
        }
        if (!view.scenes.some(scene => scene.path === match.path)) {
          const catalog = await request('scenes', { gameName: page.gameName }, epoch);
          if (report !== page) return;
          if (!catalog.scenes.some(scene => scene.path === match.path)) throw new Error('该场景已移出作品，请重新查找。');
          view.scenes = catalog.scenes; renderRouteEntries();
        }
        saveInputs();
        view.path = match.path;
        renderScenes(); selectTab('edit'); showSource(source, match.line, true);
        locatedButton = button;
        byId('back-to-search').hidden = false;
        const node = byId('node').value ? '已选中对应节点。' : '此行没有已登记的目标节点。';
        status(`已定位 ${relative(match.path)} 第 ${match.line} 行。${node}` + (view.review ? '现有提案仍在「提案审阅」中。' : ''));
      } catch (error) {
        if (report !== page || epoch !== view.epoch) return;
        clear('无法使用这次定位，请重新查找。'); throw error;
      }
    }, { preserveReview: true });
  }

  function observeSource(source) {
    if (report && (report.workspaceId !== source.workspaceId ||
        report.matches.some(match => match.path === source.path && match.revision !== source.revision))) {
      clear('已保存的场景有变化，请重新查找。');
    }
  }

  function open() { selectTab('search'); query.focus(); }
  byId('back-to-search').onclick = () => { selectTab('search'); (locatedButton || query).focus(); };
  query.oninput = matchCase.onchange = () => { clear(''); controls(); };
  query.onkeydown = event => {
    if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229) return;
    event.preventDefault(); return search();
  };
  byId('story-search-submit').onclick = () => search();
  byId('story-search-prev').onclick = () => { if (report) return search(Math.max(0, report.offset - report.limit)); };
  byId('story-search-next').onclick = () => { if (report) return search(report.offset + report.limit); };
  return { open, clear, observeSource, updateControls };
}

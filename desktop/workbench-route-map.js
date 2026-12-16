'use strict';

function createWorkbenchRouteMap({ locate }) {
  const root = byId('story-route-map');
  const filter = byId('map-filter');
  const picker = byId('map-scene');
  const kinds = { choose: '选择', jumpLabel: '跳转到标签', changeScene: '切换场景', callScene: '调用场景' };
  const problems = { missing: '目标缺失', ambiguous: '标签重名', dynamic: '动态目标', invalid: '目标格式无效', unknown: '目标待确认' };
  const pageSize = 12;
  let report = null;
  let graph;
  let scenes = new Map();
  let focused;
  let listItems = { incoming: [], outgoing: [] };

  function follow(path) {
    if (!Array.from(picker.children).some(option => option.value === path)) filter.value = 'all';
    pickScenes(path);
    const title = byId('map-focus-name');
    title.focus({ preventScroll: true }); title.scrollIntoView({ block: 'nearest' });
  }

  function makeAction(text, action, callback) {
    const button = element('button', text, 'small-button quiet');
    button.type = 'button'; button.dataset.mapAction = action; button.onclick = callback;
    return button;
  }

  function edgeCard(edge, side) {
    const snapshot = report;
    const incoming = side === 'incoming';
    const other = incoming ? edge.sourcePath : edge.targetPath;
    const li = element('li', undefined, 'map-edge');
    li.dataset.sourcePath = edge.sourcePath; li.dataset.line = String(edge.line);
    li.dataset.resolution = edge.resolution;
    if (edge.targetPath) li.dataset.targetPath = edge.targetPath;

    const heading = element('div', undefined, 'map-edge-heading');
    const kind = kinds[edge.kind] || edge.kind || '引用';
    heading.append(element('strong', edge.label ? `${kind}「${edge.label}」` : kind));
    if (edge.resolution !== 'resolved') {
      const tone = ['invalid', 'missing', 'ambiguous'].includes(edge.resolution) ? 'error' : 'warning';
      heading.append(element('span', problems[edge.resolution] || '待确认', 'pill ' + tone));
    }
    li.append(heading);
    const source = `${relative(edge.sourcePath)} · 第 ${edge.line} 行`;
    const generated = edge.resolution === 'resolved' && /^mn_branch_[0-9a-f]{32}_(merge|[1-9]\d*)$/.exec(edge.targetLabel);
    const label = generated ? (generated[1] === 'merge' ? '汇合点' : '分支 ' + generated[1]) : '标签 ' + edge.targetLabel;
    if (generated) li.title = edge.targetLabel;
    let destination = edge.rawTarget || '（空目标）';
    if (edge.targetPath) destination = relative(edge.targetPath) + (edge.targetLabel ? ' · ' + label : '');
    li.append(element('p', incoming ? `来自 ${source}` : `去往 ${destination}`, 'map-edge-location'));
    if (incoming && edge.targetLabel) li.append(element('small', '进入' + (generated ? '' : ' ') + label));
    if (edge.condition) {
      const condition = element('p', '条件 ', 'map-condition');
      condition.append(element('code', edge.condition)); li.append(condition);
    }
    const actions = element('div', undefined, 'map-edge-actions');
    actions.append(makeAction(`源句 · 第 ${edge.line} 行`, 'source', () => locate(snapshot, edge.sourcePath, edge.line)));
    if (edge.targetPath) {
      actions.append(makeAction(`目标 · 第 ${edge.targetLine} 行`, 'target', () => locate(snapshot, edge.targetPath, edge.targetLine, edge.sourcePath)));
    }
    if (other && other !== focused.path) {
      actions.append(makeAction(incoming ? '浏览来路场景' : '浏览去向场景', 'follow', () => { if (report === snapshot) follow(other); }));
    }
    li.append(actions);
    return li;
  }

  function more(side, moveFocus = false) {
    const items = listItems[side];
    const list = byId('map-' + side);
    const button = byId('map-more-' + side);
    const start = list.children.length;
    const added = items.slice(start, start + pageSize).map(edge => edgeCard(edge, side));
    list.append(...added);
    button.hidden = list.children.length >= items.length;
    button.textContent = `查看更多${side === 'incoming' ? '来路' : '去向'}（剩余 ${Math.max(0, items.length - list.children.length)} 条）`;
    if (moveFocus && added.length) { added[0].tabIndex = -1; added[0].focus(); }
  }

  function showScene() {
    focused = scenes.get(picker.value);
    byId('map-connections').hidden = !focused;
    if (!focused) return;
    byId('map-focus-name').textContent = relative(focused.path);
    byId('map-focus-kind').textContent = focused.entry ? '当前场景 · 作品入口' :
      focused.linkedFromEntry ? '当前场景 · 从入口连通' : '当前场景 · 未从入口连通';
    const snapshot = report, focusPath = focused.path;
    byId('map-focus-source').onclick = () => locate(snapshot, focusPath, 1);
    const onlyUnresolved = filter.value === 'unresolved';
    listItems = { incoming: focused.incoming, outgoing: onlyUnresolved
      ? focused.outgoing.filter(edge => edge.resolution !== 'resolved') : focused.outgoing };
    byId('map-from-heading').textContent = `来路（${listItems.incoming.length}）`;
    byId('map-to-heading').textContent = `${onlyUnresolved ? '待确认的去向' : '去向'}（${listItems.outgoing.length}）`;
    for (const side of ['incoming', 'outgoing']) {
      const list = byId('map-' + side);
      list.replaceChildren();
      more(side);
      if (!listItems[side].length) list.append(element('li', side === 'incoming' ? '没有指向本场景的已解析引用。' : '本场景没有记录到此类去向。', 'map-empty'));
    }
  }

  function pickScenes(preferred) {
    const scope = filter.value;
    const visible = graph.scenes.filter(scene => scope === 'unresolved'
      ? scene.outgoing.some(edge => edge.resolution !== 'resolved') : scope !== 'unlinked' || !scene.linkedFromEntry);
    picker.replaceChildren(...visible.map(scene => {
      const option = element('option', relative(scene.path));
      option.value = scene.path; return option;
    }));
    picker.disabled = visible.length === 0;
    picker.value = (visible.find(scene => scene.path === preferred) || visible.find(scene => scene.entry) || visible[0])?.path || '';
    const notes = [];
    if (scope === 'unresolved') notes.push(visible.length ? `${visible.length} 个场景有待确认的去向` : '所有去向均已解析');
    else if (scope === 'unlinked') notes.push(`${visible.length} 个场景未从入口连通`);
    else if (graph.unresolvedCount) notes.push(`${graph.unresolvedCount} 条去向待确认`);
    if (graph.scenes.length && !graph.scenes.some(scene => scene.entry)) notes.push('缺少入口场景');
    byId('map-summary').textContent = notes.join(' · ');
    byId('map-summary').hidden = !notes.length;
    showScene();
  }

  filter.onchange = () => { if (report) pickScenes(picker.value); };
  picker.onchange = showScene;
  for (const side of ['incoming', 'outgoing']) byId('map-more-' + side).onclick = () => more(side, true);
  return { render(next) {
    if (next === report) return;
    report = next;
    root.hidden = !report;
    filter.value = 'all';
    if (!report) {
      scenes.clear(); graph = null; focused = null; listItems = { incoming: [], outgoing: [] };
      picker.replaceChildren(); byId('map-incoming').replaceChildren(); byId('map-outgoing').replaceChildren();
      byId('map-summary').textContent = ''; byId('map-focus-name').textContent = '';
      byId('map-focus-source').onclick = null; return;
    }
    graph = buildStoryRouteMap(report);
    scenes = new Map(graph.scenes.map(scene => [scene.path, scene]));
    pickScenes();
  } };
}

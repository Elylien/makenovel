'use strict';
(() => {
  const api = window.studioRelease;
  const get = id => document.getElementById(id);
  const nodes = selector => [...document.querySelectorAll(selector)];
  const format = () => document.querySelector('[name=format]:checked').value;
  const types = {
    pack: ['轻量作品包', '使用 MakeNovel Player 打开，离线游玩。'],
    directory: ['Windows 目录', '包含播放器，交付整个文件夹。'],
    zip: ['Windows ZIP', '完整解压后运行 WebGAL.exe。'],
  };
  const levelName = { all: '全部', error: '必须处理', warning: '需确认', info: '提示' };
  const scopeName = { new: '新增', changed: '已修改', same: '未变更', removed: '已移除', runtime: '播放器', engine: '引擎' };
  const size = value => value >= 1048576 ? (value / 1048576).toFixed(2) + ' MiB'
    : value >= 1024 ? (value / 1024).toFixed(1) + ' KiB' : value + ' B';
  const row = (tag, text, className) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  };
  let plan, busy = false, filter = 'all', shown = 30, limit = 60;
  function message(text, error = false) {
    get('feedback').textContent = text;
    get('feedback').className = error ? 'error' : '';
  }
  function controls() {
    for (const button of nodes('button')) button.disabled = busy;
    get('formats').disabled = busy;
    get('include-credits').disabled = busy || !plan?.creditText;
    get('keep-directory').disabled = busy || plan?.kind !== 'zip';
    get('publish').disabled = busy || !plan || plan.counts.error > 0;
    document.querySelector('main').setAttribute('aria-busy', String(busy));
  }
  function clear() {
    plan = null;
    get('review').hidden = get('completed').hidden = true;
    get('diagnostic').hidden = true;
    get('reason').textContent = '';
    get('diagnostic').querySelector('details').open = false;
    get('include-credits').checked = false;
    get('publish').hidden = false;
  }
  async function perform(task, working) {
    if (busy) return;
    busy = true;
    controls();
    message(working || '');
    try {
      await task();
      if (working && get('feedback').textContent === working) message('');
    }
    catch (error) {
      const denied = (format() === 'directory' || (format() === 'zip' && get('keep-directory').checked))
        && /Windows 拒绝复制“(.+?)”（(EPERM|EACCES)）/.exec(error.message);
      if (error.stale) clear();
      if (!plan && get('completed').hidden) {
        get('waiting').hidden = false;
        get('waiting').textContent = denied
          ? 'Windows 拒绝复制“' + denied[1] + '”（' + denied[2] + '）。请检查写入权限和防护记录。不要分发未完成的目录。'
          : error.message;
        get('waiting').className = 'error';
        if (denied) {
          get('reason').textContent = error.message;
          get('diagnostic').hidden = false;
          document.querySelector('main').scrollTop = 0;
        }
        message(denied ? '可单独生成 ZIP。解压时仍需系统允许写入。' : '处理后请重新检查。');
      } else message(error.message, true);
    } finally { busy = false; controls(); }
  }
  async function unwrap(response) {
    const result = await response;
    if (result.error) throw Object.assign(new Error(result.error), { stale: !!result.stale });
    return result.data;
  }
  function open(target) { void perform(() => unwrap(api.open(target))); }
  function panel(name) {
    for (const button of nodes('[data-panel]')) {
      const selected = button.dataset.panel === name;
      button.setAttribute('aria-pressed', selected);
      get(button.dataset.panel).hidden = !selected;
    }
  }
  let sequence = 0;
  async function coverage() {
    const current = ++sequence, active = plan;
    if (!active) return;
    const target = get('checked-cases');
    target.className = '';
    target.textContent = '正在核对本机记录…';
    try {
      const saved = window.RouteCases.create(localStorage, active.workspaceId, active.gameName);
      const data = await saved.coverage(active.sceneRevision);
      if (current !== sequence || active !== plan) return;
      const labels = [data.pass + ' / ' + data.total + ' 条符合预期'];
      if (data.pending) labels.push(data.pending + ' 条待重跑');
      if (data.diff) labels.push(data.diff + ' 条有差异');
      if (data.fail) labels.push(data.fail + ' 条失败');
      if (data.visual) labels.push(data.visual + ' 条需复核画面');
      target.textContent = data.total ? labels.join(' · ') : '本机暂无用例';
      if (data.diff || data.fail) target.className = 'warning';
    } catch {
      if (current === sequence && active === plan) target.textContent = '无法核对本机用例，请打开工作台。';
    }
  }
  window.addEventListener('storage', event => {
    if (!event.key || event.key.startsWith('makenovel.route-')) void coverage();
  });
  function issues() {
    if (!plan) return;
    const list = get('findings');
    list.replaceChildren();
    for (const button of nodes('[data-level]')) {
      const level = button.dataset.level;
      button.setAttribute('aria-pressed', filter === level);
      button.textContent = levelName[level] + '  ' + (level === 'all' ? plan.issues.length : plan.counts[level]);
    }
    let count = 0;
    plan.issues.forEach((item, index) => {
      if (filter !== 'all' && item.level !== filter) return;
      if (++count > shown) return;
      const itemRow = row('li'), content = row('div', item.message);
      itemRow.append(row('span', levelName[item.level], 'tag ' + item.level), content);
      if (item.where) content.append(row('small', item.where + (item.line ? ' · 第 ' + item.line + ' 行' : '')));
      if (item.tool) {
        const link = row('button', ({ credits: '核对署名', workbench: item.revision ? '定位剧本' : '工作台', assets: '查看素材' })[item.tool]);
        link.onclick = () => open(index);
        itemRow.append(link);
      }
      list.append(itemRow);
    });
    get('levels').hidden = !plan.issues.length;
    get('empty').hidden = count > 0 || !plan.issues.length;
    get('empty').textContent = filter === 'all' ? '未发现需要处理的问题。' : '本组暂无项目。';
    get('more-issues').hidden = count <= shown;
  }
  function files() {
    if (!plan) return;
    const value = get('filter').value.trim().toLocaleLowerCase(), scope = get('scope').value;
    const matches = plan.files.filter(file => {
      if (value && !file.path.toLocaleLowerCase().includes(value)) return false;
      if (scope === 'removed') return file.change === 'removed';
      if (file.change === 'removed') return false;
      if (scope === 'diff') return ['changed', 'new'].includes(file.change);
      return scope === 'all' || scope === file.scope;
    });
    get('inventory').textContent = matches.length + ' 个文件 · ' + size(matches.reduce((total, item) => total + item.size, 0)) +
      (scope === 'removed' ? ' · 仅作对比，本次不交付' : ' · 按封存前的原始大小统计');
    get('rows').replaceChildren(...matches.slice(0, limit).map(file => {
      const tr = row('tr');
      tr.append(row('td', file.path), row('td', scopeName[file.change || file.scope]), row('td', size(file.size)));
      return tr;
    }));
    get('more-files').hidden = limit >= matches.length;
  }
  function check() {
    const kind = format();
    void perform(async () => {
      clear();
      get('heading').textContent = types[kind][0];
      get('description').textContent = types[kind][1];
      get('waiting').hidden = false;
      get('waiting').className = '';
      get('waiting').textContent = '正在检查已保存的作品…';
      document.querySelector('main').scrollTop = 0;
      const report = await unwrap(api.check(kind));
      if (report.kind !== kind) throw new Error('交付方式已变化。');
      plan = report;
      get('directory-option').hidden = kind !== 'zip';
      filter = 'all'; limit = 60; shown = 30;
      get('filter').value = ''; get('scope').value = 'all';
      get('game-name').textContent = report.gameName;
      get('game-name').title = report.gameName;
      get('waiting').hidden = true; get('review').hidden = false;
      const kept = report.files.filter(file => file.change !== 'removed');
      get('summary').textContent = report.counts.error ? report.counts.error + ' 项必须处理'
        : report.counts.warning ? report.counts.warning + ' 项需要确认' : '检查通过';
      get('footprint').textContent = kept.length + ' 个文件 · ' + size(kept.reduce((n, file) => n + file.size, 0));
      const hash = report.previousHash?.slice(0, 8);
      get('version').textContent = report.sealAction === 'init' ? '首次封存 · 生成时建立作品版本'
        : report.sealAction === 'update' ? '上次封存 ' + hash + ' · 新版进度独立，旧版存档保留'
        : '当前封存 ' + hash + ' · 沿用此版本的存档';
      get('summary').className = report.counts.error ? 'error' : report.counts.warning ? 'warning' : 'good';
      get('checked-scripts').textContent = report.sceneCount + ' 个场景 · ' + report.routeCount + ' 处跳转' +
        (report.offlineChoices ? ' · ' + report.offlineChoices + ' 处离线分支' : '');
      get('checked-assets').textContent = report.credits.total + ' 个素材 · ' + report.credits.ready + ' 个已核对来源';
      get('coverage').textContent = '用例仅核对已保存剧本的路线。画面和声音需另行试玩。';
      void coverage();
      const { ready, total, missing } = report.credits;
      get('credit-state').textContent = '已核对 ' + ready + ' / ' + total + ' 份素材' + (missing ? ' · 另有 ' + missing + ' 条历史记录' : '') +
        (report.creditText ? '。仅附公开文本。' : total ? '。完成审核后可附带署名。' : '。');
      get('credit-option').hidden = get('credit-text').hidden = !report.creditText;
      get('credit-text').textContent = report.creditText;
      get('publish').textContent = report.sealAction ? '封存并生成…' : '选择位置并生成…';
      panel('issues'); issues(); files();
      message(report.counts.error ? '请先处理问题，再重新检查。' : '');
    });
  }
  function publish() {
    if (!plan || plan.counts.error) return;
    void perform(async () => {
      const result = await unwrap(api.publish(plan.token, get('include-credits').checked,
        plan.kind === 'zip' && get('keep-directory').checked));
      if (result.canceled) { message('已取消。'); return; }
      clear();
      get('completed').hidden = false; get('publish').hidden = true;
      get('result-info').textContent = result.fileCount + ' 个文件' + (result.bytes ? ' · ' + size(result.bytes) : '');
      get('location').textContent = result.location;
      get('handoff').open = get('verification').open = false;
      get('instructions').textContent = result.instructions;
      get('extra-file').textContent = result.creditsFile ? '附带署名 · ' + result.creditsFile.split(/[\\/]/).at(-1) : result.creditsWarning || '';
      get('extra-file').hidden = !get('extra-file').textContent;
      get('play').hidden = result.kind === 'zip' && !result.directory;
      get('verify-extraction').hidden = !get('play').hidden;
      get('extracted').hidden = true;
      get('extracted').textContent = '';
      get('play').textContent = result.kind === 'pack' ? '打开作品包' : result.kind === 'zip' ? '试玩目录副本' : '试玩';
      get('hash').textContent = '封存版本  ' + result.manifestHash + (result.sha256 ? '\nSHA-256  ' + result.sha256 : '');
      document.querySelector('main').scrollTop = 0;
      message(result.creditsWarning ? '请另行核对署名文件。' : '', !!result.creditsWarning);
    }, '正在核对版本并生成，请勿关闭窗口…');
  }

  for (const button of nodes('[data-panel]')) button.onclick = () => panel(button.dataset.panel);
  for (const button of nodes('[data-level]')) button.onclick = () => { filter = button.dataset.level; shown = 30; issues(); };
  for (const control of nodes('[name=format]')) control.onchange = () => {
    get('keep-directory').checked = false;
    check();
  };
  get('review-zip').onclick = () => {
    document.querySelector('[name=format][value=zip]').checked = true;
    get('keep-directory').checked = false;
    check();
  };
  get('filter').oninput = get('scope').onchange = () => { limit = 60; files(); };
  get('more-files').onclick = () => { limit += 60; files(); };
  get('more-issues').onclick = () => { shown += 30; issues(); };
  get('check').onclick = check;
  get('publish').onclick = publish;
  get('editor').onclick = () => open('editor');
  get('workbench').onclick = () => open('workbench');
  get('credits').onclick = get('open-credits').onclick = () => open('credits');
  get('copy').onclick = () => perform(async () => {
    const instructions = get('instructions');
    try {
      await navigator.clipboard.writeText(instructions.textContent);
      message('已复制交付说明。');
    } catch {
      instructions.focus();
      const selection = window.getSelection();
      selection.selectAllChildren(instructions);
      message('请按 Ctrl+C 复制。');
    }
  });
  get('verify-extraction').onclick = () => perform(async () => {
    let result;
    try { result = await unwrap(api.verifyExtraction()); }
    catch (error) {
      get('play').hidden = get('extracted').hidden = true;
      throw error;
    }
    if (result.canceled) return;
    get('extracted').textContent = '已核对 · ' + result.directory;
    get('extracted').hidden = false;
    get('play').textContent = '试玩';
    get('play').hidden = false;
  }, '正在核对解压目录…');
  get('play').onclick = () => perform(async () => {
    try { await unwrap(api.play()); }
    catch (error) {
      if (!get('verify-extraction').hidden) get('play').hidden = get('extracted').hidden = true;
      throw error;
    }
  }, '正在核对成品…');
  get('locate').onclick = () => perform(() => unwrap(api.locate()));
  check();
})();

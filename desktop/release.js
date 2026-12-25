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
    web: ['网页目录', '生成静态文件。部署后，访客可下载剧本和素材。'],
  };
  const levelName = { all: '全部', error: '必须处理', warning: '需确认', info: '提示' };
  const scopeName = { new: '新增', changed: '已修改', same: '未变更', removed: '已移除', manifest: '版本清单', runtime: '播放器', engine: '引擎', credits: '公开署名' };
  const size = value => value >= 1048576 ? (value / 1048576).toFixed(2) + ' MiB'
    : value >= 1024 ? (value / 1024).toFixed(1) + ' KiB' : value + ' B';
  const row = (tag, text, className) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  };
  let plan, busy = false, recheckCredits = false, filter = 'all', shown = 30, limit = 60;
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
    get('diagnostic-summary').textContent = get('reason').textContent = '';
    get('diagnostic').querySelector('details').open = false;
    get('include-credits').checked = false;
    get('publish').hidden = false;
  }
  // A file or directory name can contain a translated error message. Only
  // display recovery actions for structured failures from the copy operation.
  function copyFailure(info) {
    const kind = format();
    if (!info || (kind !== 'directory' && !(kind === 'zip' && get('keep-directory').checked))) return;
    if (!['EPERM', 'EACCES'].includes(info.code) || !['export', 'delivery'].includes(info.stage)) return;
    const date = new Date(info.at);
    if (!Number.isFinite(date.getTime())) return;
    const offset = -date.getTimezoneOffset();
    const local = new Date(date.getTime() + offset * 60000).toISOString().slice(0, 19).replace('T', ' ');
    const digits = n => String(n).padStart(2, '0');
    const zone = 'UTC' + (offset < 0 ? '-' : '+') + digits(Math.floor(Math.abs(offset) / 60)) + ':' + digits(Math.abs(offset) % 60);
    const output = kind === 'zip' ? 'Windows ZIP + 试玩目录' : 'Windows 目录';
    const stage = info.stage === 'export' ? '生成播放器' : '复制到交付目录';
    // Never include arbitrary asset names, paths or the raw OS message in the clipboard text.
    const file = ['d3dcompiler_47.dll', 'WebGAL.exe', 'resources.pak', 'ffmpeg.dll', 'app.asar'].includes(info.file)
      ? info.file : null;
    return {
      notice: `Windows 拒绝复制${file ? '“' + file + '”' : '文件'}（${info.code}）。请检查写入权限和防护记录。勿分发未完成的目录。`,
      summary: `MakeNovel Studio · ${output} · ${stage}\n${local} ${zone} · ${info.code} · ${file || '其他文件'}`,
    };
  }
  async function perform(task, working) {
    if (busy) return;
    let recovery;
    busy = true;
    controls();
    message(working || '');
    try {
      await task();
      if (working && get('feedback').textContent === working) message('');
    }
    catch (error) {
      const denied = error.stale && copyFailure(error.copyDenial);
      if (error.stale) clear();
      if (!plan && get('completed').hidden) {
        get('waiting').hidden = false;
        get('waiting').textContent = denied ? denied.notice : error.message;
        get('waiting').className = 'error';
        if (denied) {
          recovery = get('review-zip');
          recovery.textContent = format() === 'zip' ? '检查 ZIP（不含试玩目录）' : '检查 Windows ZIP';
          get('diagnostic-summary').textContent = denied.summary;
          get('reason').textContent = error.message;
          get('diagnostic').hidden = false;
          document.querySelector('main').scrollTop = 0;
        }
        message(denied ? '可单独生成 ZIP。解压时仍需系统允许写入。' : '处理后请重新检查。');
      } else message(error.message, true);
    } finally {
      busy = false;
      controls();
      recovery?.focus();
      if (recheckCredits) refreshCredits();
    }
  }
  async function unwrap(response) {
    const result = await response;
    if (result.error) throw Object.assign(new Error(result.error), { stale: !!result.stale, copyDenial: result.copyDenial });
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
      if (item.creditTarget?.paths.length > 1) {
        const details = row('details');
        details.append(row('summary', '查看文件'), row('small', item.creditTarget.paths.join('\n')));
        content.append(details);
      }
      if (item.tool === 'zip') {
        const link = row('button', '检查 Windows ZIP');
        link.onclick = reviewZip;
        itemRow.append(link);
      } else if (item.tool) {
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
  function inventory() {
    return plan.creditEntry && get('include-credits').checked ? [...plan.files, plan.creditEntry] : plan.files;
  }
  function refreshInventory() {
    if (!plan) return;
    const kept = inventory().filter(file => file.change !== 'removed');
    get('footprint').textContent = (['directory', 'zip'].includes(plan.kind) ? '归档前 ' : '') +
      kept.length + ' 个文件 · ' + size(kept.reduce((n, file) => n + file.size, 0));
    files();
  }
  function files() {
    if (!plan) return;
    const value = get('filter').value.trim().toLocaleLowerCase(), scope = get('scope').value;
    const matches = inventory().filter(file => {
      if (value && !file.path.toLocaleLowerCase().includes(value)) return false;
      if (scope === 'removed') return file.change === 'removed';
      if (file.change === 'removed') return false;
      if (scope === 'diff') return ['changed', 'new'].includes(file.change);
      return scope === 'all' || scope === file.scope;
    });
    get('inventory').textContent = matches.length + ' 个文件 · ' + size(matches.reduce((total, item) => total + item.size, 0)) +
      (scope === 'removed' ? ' · 仅作对比，本次不交付'
        : ['directory', 'zip'].includes(plan.kind) ? ' · 按归档前的文件统计' : ' · 按原始大小统计');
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
      get('summary').textContent = report.counts.error ? report.counts.error + ' 项必须处理'
        : report.counts.warning ? report.counts.warning + ' 项需要确认' : '检查通过';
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
      get('credit-label').textContent = report.creditEntry
        ? '在成品内附上' + report.creditEntry.path : '在成品旁另存以下公开署名';
      get('credit-text').textContent = report.creditText;
      get('publish').textContent = report.sealAction ? '封存并生成…' : '选择位置并生成…';
      panel('issues'); issues(); refreshInventory();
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
      get('extra-file').textContent = result.bundledCredits ? '成品内含 ' + result.bundledCredits
        : result.creditsFile ? '附带署名 · ' + result.creditsFile.split(/[\\/]/).at(-1) : result.creditsWarning || '';
      get('extra-file').hidden = !get('extra-file').textContent;
      get('play').hidden = result.kind === 'zip' && !result.directory;
      get('verify-extraction').hidden = !get('play').hidden;
      get('extracted').hidden = true;
      get('extracted').textContent = '';
      get('play').textContent = result.kind === 'pack' ? '打开作品包' : result.kind === 'zip' ? '试玩目录副本'
        : result.kind === 'web' ? '本机试玩网页' : '试玩';
      get('hash').textContent = '封存版本  ' + result.manifestHash + (result.sha256 ? '\nSHA-256  ' + result.sha256 : '');
      const showCheck = ['pack', 'zip', 'directory'].includes(result.kind);
      get('create-check').hidden = get('check-info').hidden = !showCheck;
      get('check-info').textContent = showCheck ? '在成品旁另存 HTML，供读者离线核对' +
        ({ pack: '文件。', zip: '压缩包和解压目录。', directory: '游戏目录。' })[result.kind] : '';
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
  function reviewZip() {
    document.querySelector('[name=format][value=zip]').checked = true;
    get('keep-directory').checked = false;
    check();
  }
  get('review-zip').onclick = reviewZip;
  get('filter').oninput = get('scope').onchange = () => { limit = 60; files(); };
  get('include-credits').onchange = refreshInventory;
  get('more-files').onclick = () => { limit += 60; files(); };
  get('more-issues').onclick = () => { shown += 30; issues(); };
  get('check').onclick = check;
  get('publish').onclick = publish;
  get('editor').onclick = () => open('editor');
  get('workbench').onclick = () => open('workbench');
  get('credits').onclick = get('open-credits').onclick = () => open('credits');
  function copy(node, success) {
    return perform(async () => {
      try {
        await navigator.clipboard.writeText(node.textContent);
        message(success);
      } catch {
        node.focus();
        window.getSelection().selectAllChildren(node);
        message('请按 Ctrl+C 复制。');
      }
    });
  }
  get('copy').onclick = () => copy(get('instructions'), '已复制交付说明。');
  get('copy-diagnostic').onclick = () => copy(get('diagnostic-summary'), '已复制诊断摘要。');
  get('create-check').onclick = () => perform(async () => {
    const { name, instructions } = await unwrap(api.createCheck());
    get('instructions').textContent = instructions;
    get('create-check').hidden = true;
    get('check-info').textContent = '已生成 ' + name;
    get('check-info').scrollIntoView({ block: 'nearest' });
    message('核对页已生成，交付说明已更新。');
  }, '正在核对交付文件…');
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
  function refreshCredits() {
    recheckCredits = busy;
    if (!busy && plan) check();
  }
  api.onCreditsChanged(refreshCredits);
  api.onFormat(kind => {
    if (busy || !Object.hasOwn(types, kind)) return;
    document.querySelector('[name=format][value=' + kind + ']').checked = true;
    get('keep-directory').checked = false;
    check();
  });
})();

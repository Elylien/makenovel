'use strict';

// This view owns selection and naming only. All revisions, references and
// recovery data are supplied by the same local service as the author CLI.
function createAssetOrganizer({ preview, relativeName }) {
  const modes = ['one', 'batch', 'folder'];
  const field = name => byId('batch-' + name);
  const fields = ['search','target','naming','tree','prefix','suffix','start','width'];
  const source = byId('folder-source'), target = byId('folder-target');
  const pageSize = 48, limit = 256;
  const fold = value => value.normalize('NFC').toLowerCase();
  const cleaned = text => text.trim().replaceAll('\\','/').replace(/\/+$/,'');
  const sizeText = size => size < 1024 ? size + ' B' : size < 1048576 ? Math.ceil(size/1024) + ' KiB' : (size/1048576).toFixed(1) + ' MiB';
  const valid = name => name.length <= 1024 && name.split('/').every(part => !!part && part.trim() === part &&
    part.length <= 255 && !part.startsWith('.') && !part.endsWith('.') && !/[<>:"|?*;\u0000-\u001f{}$\\]/.test(part) &&
    !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part));
  const active = new Set();
  let mode = 'one', page = 0, category = '', locked = true, available = false;
  let assets = [], matched = [], rows = [], folders = [], mappings = [];
  let folderTo = '';
  const root = () => 'game/' + category + '/';
  function switchMode(next) {
    mode = next;
    for (const item of modes) {
      byId('asset-mode-' + item).setAttribute('aria-pressed', String(item === next));
      byId('asset-' + item).hidden = item !== next;
    }
    if (mode === 'batch') list();
    if (mode === 'folder') directory();
  }
  for (const item of modes) byId('asset-mode-' + item).onclick = () => switchMode(item);

  function reset() {
    category = '';
    assets = []; matched = []; rows = []; folders = []; mappings = [];
    page = 0; active.clear(); source.replaceChildren(); source.value = ''; target.value = '';
    field('items').replaceChildren();
    for (const id of ['search','target','prefix','suffix']) field(id).value = '';
    field('naming').value = 'keep'; field('tree').checked = false;
    field('start').value = '1'; field('width').value = '3';
    field('count').textContent = ''; field('error').textContent = '';
    byId('folder-count').textContent = ''; byId('folder-error').textContent = '';
  }
  function load(catalog, next, keep) {
    if (!keep || category !== next) reset();
    category = next;
    const formats = catalog.importTypes?.[category];
    assets = catalog.assets.filter(item => !formats || formats.includes(item.path.slice(item.path.lastIndexOf('.')).toLowerCase()));
    const names = new Set(catalog.directories || []);
    for (const { path } of catalog.assets) {
      const segments = path.split('/');
      while (segments.length > 3) {
        segments.pop();
        names.add(segments.join('/'));
      }
    }
    folders = [...names].sort((a,b) => a.localeCompare(b, 'zh-CN', {numeric:true}));
    const previous = source.value;
    source.replaceChildren(...folders.map(path => {
      const option = element('option', relativeName(path));
      option.value = path;
      return option;
    }));
    source.value = folders.includes(previous) ? previous : folders[0] || '';
    if (!keep || previous !== source.value) target.value = relativeName(source.value);
    list();
    directory();
  }
  function update(blocked, catalogAvailable) {
    locked = blocked;
    available = catalogAvailable;
    for (const item of modes) byId('asset-mode-' + item).disabled = locked;
    const disabled = locked || !available;
    for (const id of fields) field(id).disabled = disabled;
    for (const row of rows) row.input.disabled = disabled;
    source.disabled = target.disabled = disabled || !folders.length;
    field('prev').disabled = disabled || page === 0;
    field('next').disabled = disabled || (page+1)*pageSize >= matched.length;
    naming(); directory();
  }

  function list() {
    const query = fold(field('search').value.trim());
    matched = assets.filter(item => !query || fold(relativeName(item.path)).includes(query));
    page = Math.min(page, Math.max(0, Math.ceil(matched.length / pageSize)-1));
    rows = matched.slice(page*pageSize, (page+1)*pageSize).map(item => {
      const line = element('label', undefined, 'batch-line'), input = element('input');
      input.type = 'checkbox'; input.checked = active.has(item.path); input.disabled = locked || !available;
      const name = relativeName(item.path), original = element('span',name), next = element('span');
      original.title = name;
      input.setAttribute('aria-label',name);
      input.onchange = () => {
        if (input.checked) active.add(item.path);
        else active.delete(item.path);
        naming();
      };
      line.append(input, original, next, element('small',sizeText(item.size ?? 0)));
      return { item, line, input, next };
    });
    field('items').replaceChildren(...rows.map(row => row.line));
    field('empty').hidden = !!rows.length || !category;
    field('pager').hidden = matched.length <= pageSize;
    field('page').textContent = (page+1)+' / '+Math.ceil(matched.length / pageSize);
    field('prev').disabled = locked || page === 0;
    field('next').disabled = locked || (page+1)*pageSize >= matched.length;
    naming();
  }
  function naming() {
    const type = field('naming').value, sequence = type === 'sequence';
    const to = cleaned(field('target').value), keep = field('tree').checked;
    const prefix = type === 'keep' ? '' : field('prefix').value;
    const suffix = type === 'keep' ? '' : field('suffix').value;
    field('names').hidden = type === 'keep';
    byId('batch-start-label').hidden = byId('batch-width-label').hidden = !sequence;
    const start = field('start').value, width = field('width').value;
    const ordered = assets.filter(item => active.has(item.path));
    const visible = matched.filter(item => active.has(item.path)).length;
    const all = field('all'), count = ordered.length;
    all.checked = visible > 0 && visible === matched.length;
    all.indeterminate = visible > 0 && visible < matched.length;
    all.disabled = locked || !available || !matched.length || (!all.checked && active.size + matched.length - visible > limit);
    all.title = all.disabled && matched.length ? '最多选择 256 个文件' : '全选筛选结果';
    field('clear').disabled = locked || !active.size;
    const bytes = ordered.reduce((sum,item) => sum + (item.size ?? 0),0);
    const total = '已选 ' + count + ' / ' + assets.length + (count ? ' · ' + sizeText(bytes) : '');
    field('count').textContent = total + (matched.length !== assets.length ? ' · 匹配 ' + matched.length : '');
    let error = '';
    if (active.size > count) error = '部分文件已移走，请清空选择后重选。';
    else if (active.size > limit || bytes > 512 * 1024 * 1024) error = '最多 256 个文件，合计 512 MiB。';
    else if (count && ((to && !valid(to)) || /[\\/]/.test(prefix + suffix))) error = '请检查目标目录或文件名。';
    else if (count && sequence && (!/^\d{1,6}$/.test(start) || !/^[1-8]$/.test(width))) error = '序号范围 0–999999，位数 1–8。';

    const targets = new Map(), conflicts = new Set();
    const previous = new Set(assets.map(item => fold(item.path)));
    mappings = ordered.slice(0,limit).map(({path}, index) => {
      const parts = relativeName(path).split('/'), name = parts.pop(), dot = name.lastIndexOf('.');
      const base = sequence ? String(Number(start)+index).padStart(/^[1-8]$/.test(width) ? Number(width) : 1, '0') : name.slice(0,dot);
      const file = prefix + base + suffix + name.slice(dot);
      const destination = root() + [to, ...(keep ? parts : []), file].filter(Boolean).join('/');
      const key = fold(destination);
      if (!valid(destination)) { error ||= '新路径无效。'; conflicts.add(path); }
      if (previous.has(key) || targets.has(key)) {
        error ||= path === destination ? '请更改目录或文件名。' : '目标重名，请调整命名规则。';
        conflicts.add(path);
        if (targets.has(key)) conflicts.add(targets.get(key));
      }
      targets.set(key,path);
      return { path, destination };
    });
    const names = new Map(mappings.map(item => [item.path,relativeName(item.destination)]));
    for (const { item, line, input, next } of rows) {
      const selected = active.has(item.path);
      input.checked = selected;
      input.disabled = locked || !available || !selected && active.size >= limit;
      line.dataset.selected = String(selected);
      line.dataset.conflict = String(conflicts.has(item.path));
      next.title = next.textContent = names.get(item.path) || '—';
    }
    field('error').textContent = error;
    field('preview').disabled = locked || !available || !count || !!error;
  }
  function directory() {
    const from = source.value;
    const name = cleaned(target.value);
    folderTo = name ? root() + name : '';
    const items = from ? assets.filter(item => item.path.startsWith(from + '/')) : [];
    byId('folder-count').textContent = from ? items.length+' 个文件 · '+sizeText(items.reduce((n,a) => n+(a.size??0),0))
      : category ? '当前类别没有子目录' : '';
    let error = '';
    if (from && name) {
      const a = fold(from) + '/', b = fold(folderTo) + '/';
      if (!valid(folderTo)) error = '新路径无效。';
      else if (a !== b && (a.startsWith(b) || b.startsWith(a))) error = '目录不能互相包含。';
      else if (from !== folderTo && folders.some(path => fold(path) === fold(folderTo))) error = '目标目录已存在。';
    }
    byId('folder-error').textContent = error;
    byId('folder-preview').disabled = locked || !available || !from || !folderTo || from === folderTo || !!error;
  }
  field('search').oninput = () => { page = 0; list(); };
  field('prev').onclick = () => { page--; list(); };
  field('next').onclick = () => { page++; list(); };
  field('all').onchange = () => {
    for (const item of matched) {
      if (field('all').checked) active.add(item.path);
      else active.delete(item.path);
    }
    naming();
  };
  field('clear').onclick = () => { active.clear(); naming(); };
  for (const id of fields.slice(1)) {
    if (['naming','tree'].includes(id)) field(id).onchange = naming;
    else field(id).oninput = naming;
  }
  source.onchange = () => { target.value = relativeName(source.value); directory(); };
  function selectFolder(path) {
    source.value = folders.includes(path) ? path : '';
    source.onchange();
    return !!source.value;
  }
  target.oninput = directory;
  field('preview').onclick = () => preview('move-batch',{ path: mappings[0].path, mappings });
  byId('folder-preview').onclick = () => preview('move-folder',{ path: source.value, destination: folderTo });

  function show(report) {
    const reverse = report.operation === 'undo-move';
    byId('asset-mappings').hidden = !report.mappings?.length;
    byId('asset-pairs').replaceChildren(...(report.mappings || []).map(item => {
      const line = element('div',undefined,'batch-line');
      const names = [item.path, item.destination].map(relativeName);
      if (reverse) names.reverse();
      line.append(...names.map(name => { const child = element('span',name); child.title = name; return child; }),element('small',sizeText(item.size)));
      return line;
    }));
    const dirs = report.directories ?? { create:[], remove:[] };
    byId('asset-directories').hidden = !(dirs.create.length + dirs.remove.length);
    byId('asset-directory-count').textContent = '目录变更 · 新建 '+dirs.create.length+' · 移除 '+dirs.remove.length;
    byId('asset-directory-list').replaceChildren(...['create','remove'].flatMap(key => dirs[key].map(path =>
      element('li',(key === 'create' ? '新建 ' : '移除 ') + relativeName(path)))));
    const changes = report.diffs ?? [];
    byId('asset-diffs').hidden = !changes.length;
    byId('asset-diff-title').textContent = '引用差异 · ' + (report.changedLines > changes.length ?
      '前 ' + changes.length + ' 行，共 ' + report.changedLines + ' 行' : changes.length + ' 行');
    byId('asset-diff-lines').replaceChildren(...changes.map(change => {
      const line = element('div',undefined,'asset-diff');
      line.append(element('strong',change.path+' · 第 '+change.line+' 行'),
        element('pre','− '+change.before),element('pre','+ '+change.after));
      return line;
    }));
  }
  reset();
  return { reset, load, update, show, switchMode, selectFolder, get mode() { return mode; } };
}

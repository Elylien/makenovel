'use strict';

(() => {
  const api = window.projectRecovery;
  const byId = id => document.getElementById(id);
  const controls = byId('controls');
  const status = byId('status');
  const dateFormat = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'medium' });
  let gameName = null;
  let checkpoints = [];
  let selected = null;
  let inspectedId = null;
  let restoredName = null;
  let busy = false;

  function notify(message, tone = '') {
    status.textContent = message;
    status.dataset.tone = tone;
  }

  async function perform(pending, action) {
    if (busy) return;
    busy = true;
    const origin = document.activeElement;
    controls.disabled = true;
    controls.setAttribute('aria-busy', 'true');
    notify(pending);
    let nextFocus;
    try {
      nextFocus = await action();
    } catch (error) {
      notify(error?.message || String(error), 'error');
    } finally {
      busy = false;
      controls.disabled = false;
      controls.removeAttribute('aria-busy');
      if (nextFocus) nextFocus.focus();
      else if (document.activeElement === document.body && origin?.isConnected) origin.focus();
    }
  }

  function timestamp(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? String(value) : dateFormat.format(date);
  }

  function size(bytes) {
    for (const [unit, divisor] of [['GiB', 1024 ** 3], ['MiB', 1024 ** 2], ['KiB', 1024]]) {
      if (bytes >= divisor) return (bytes / divisor).toLocaleString('zh-CN', { maximumFractionDigits: 1 }) + ' ' + unit;
    }
    return bytes + ' B';
  }

  function clearPreview() {
    inspectedId = null;
    restoredName = null;
    byId('preview-result').hidden = true;
    byId('restored').hidden = true;
    byId('restore-form').hidden = false;
    byId('copy-name').value = '';
    byId('diff-groups').replaceChildren();
  }

  function select(checkpoint) {
    selected = checkpoint;
    clearPreview();
    byId('selection').hidden = !checkpoint;
    byId('detail-note').textContent = checkpoint
      ? checkpoint.label || '此还原点未填写备注。'
      : '选择还原点，查看当时记录的文件与当前作品的差异。';
    if (checkpoint) {
      byId('detail-game').textContent = checkpoint.gameName;
      byId('detail-time').textContent = timestamp(checkpoint.createdAt);
      byId('detail-size').textContent = checkpoint.fileCount.toLocaleString('zh-CN') + ' 个 · ' + size(checkpoint.byteCount);
    }
  }

  function renderList(preferredId) {
    const current = checkpoints.find(item => item.id === preferredId) || checkpoints[0];
    const fragment = document.createDocumentFragment();
    for (const item of checkpoints) {
      const row = document.createElement('label');
      row.className = 'checkpoint';
      const radio = document.createElement('input');
      radio.type = 'radio';
      radio.name = 'checkpoint';
      radio.value = item.id;
      radio.checked = item === current;
      const copy = document.createElement('span');
      const title = document.createElement('strong');
      title.textContent = item.label || (gameName ? '未填写备注' : item.gameName);
      const meta = document.createElement('small');
      meta.textContent = (!gameName && item.label ? item.gameName + ' · ' : '') + timestamp(item.createdAt);
      copy.append(title, meta);
      row.append(radio, copy);
      fragment.append(row);
    }
    byId('checkpoints').replaceChildren(fragment);
    byId('list-note').textContent = checkpoints.length
      ? '共 ' + checkpoints.length.toLocaleString('zh-CN') + ' 个还原点'
      : gameName ? '此作品还没有还原点。' : '作品库中还没有还原点。在编辑器中打开作品后即可创建。';
    select(current || null);
  }

  function refresh() {
    return perform('正在读取还原点…', async () => {
      const list = await api.list();
      gameName = list.gameName;
      checkpoints = list.checkpoints;
      byId('scope').textContent = gameName ? '当前作品 · ' + gameName : '本地作品库 · 全部作品';
      byId('create-form').hidden = !gameName;
      renderList(selected?.id);
      notify('已读取本地还原点。');
    });
  }

  function pathGroup(title, paths) {
    const group = document.createElement('details');
    const summary = document.createElement('summary');
    summary.textContent = title + ' · ' + paths.length.toLocaleString('zh-CN') + ' 个文件';
    group.append(summary);
    const pageSize = 50;
    const pages = Math.ceil(paths.length / pageSize);
    let page = 0;
    const list = document.createElement('ul');
    list.className = 'paths';
    list.tabIndex = 0;
    list.setAttribute('aria-label', title + '的文件路径');
    const pager = document.createElement('div');
    pager.className = 'paging';
    const previous = document.createElement('button');
    const next = document.createElement('button');
    const position = document.createElement('span');
    position.setAttribute('aria-live', 'polite');
    previous.type = next.type = 'button';
    previous.textContent = '上一页';
    next.textContent = '下一页';
    pager.append(previous, position, next);
    group.append(list);
    if (pages > 1) group.append(pager);

    function displayPage(index) {
      page = index;
      const fragment = document.createDocumentFragment();
      for (const path of paths.slice(page * pageSize, (page + 1) * pageSize)) {
        const row = document.createElement('li');
        row.textContent = path;
        fragment.append(row);
      }
      list.replaceChildren(fragment);
      list.scrollTop = 0;
      position.textContent = '第 ' + (page + 1) + ' / ' + pages + ' 页';
      previous.disabled = page === 0;
      next.disabled = page + 1 === pages;
    }
    previous.addEventListener('click', () => {
      if (!busy && page > 0) {
        displayPage(page - 1);
        if (previous.disabled) next.focus();
      }
    });
    next.addEventListener('click', () => {
      if (!busy && page + 1 < pages) {
        displayPage(page + 1);
        if (next.disabled) previous.focus();
      }
    });
    group.addEventListener('toggle', () => {
      if (group.open && !list.childElementCount) displayPage(0);
    });
    return group;
  }

  byId('checkpoints').addEventListener('change', event => {
    if (busy || event.target.name !== 'checkpoint') return;
    select(checkpoints.find(item => item.id === event.target.value));
    notify('可预检所选还原点的文件差异。');
  });

  byId('refresh').addEventListener('click', refresh);

  byId('create-form').addEventListener('submit', event => {
    event.preventDefault();
    if (!gameName) return;
    const label = byId('checkpoint-label');
    perform('正在记录已保存的作品文件…', async () => {
      const created = await api.create(label.value.trim());
      checkpoints = [created, ...checkpoints.filter(item => item.id !== created.id)];
      renderList(created.id);
      label.value = '';
      notify('已创建还原点。', 'success');
      return byId('preview');
    });
  });

  byId('preview').addEventListener('click', () => {
    if (!selected) return;
    perform('正在校验还原点并比较文件…', async () => {
      clearPreview();
      const result = await api.preview(selected.id);
      if (result.checkpoint.id !== selected.id) throw new Error('预检结果与所选还原点不一致，请刷新列表后重试。');
      inspectedId = selected.id;
      const note = byId('diff-note');
      if (result.sourceMissing) {
        note.textContent = '作品库中已找不到原作。仍可从此还原点恢复副本。';
      } else if (result.comparisonWarning) {
        note.textContent = result.comparisonWarning;
      } else {
        const groups = [['新增', result.added], ['修改', result.changed], ['移除', result.removed]];
        const differences = groups.filter(([, paths]) => paths.length > 0);
        note.textContent = differences.length
          ? '以下为创建还原点后，原作中新增、修改或移除的文件。展开可查看路径。'
          : '当前原作与还原点中的文件一致。';
        byId('diff-groups').replaceChildren(...differences.map(([title, paths]) => pathGroup(title, paths)));
      }
      if (result.archiveWarning) note.textContent += ' ' + result.archiveWarning;
      byId('copy-name').value = result.suggestedName;
      byId('preview-result').hidden = false;
      notify('预检完成。可确认副本名称后恢复。');
      return byId('diff-heading');
    });
  });

  byId('restore-form').addEventListener('submit', event => {
    event.preventDefault();
    if (!inspectedId || inspectedId !== selected?.id || restoredName || busy) return;
    const name = byId('copy-name').value.trim();
    if (!name) {
      notify('请填写副本名称。', 'error');
      byId('copy-name').focus();
      return;
    }
    perform('正在从还原点创建副本…', async () => {
      const copy = await api.restore(inspectedId, name);
      restoredName = copy.name;
      byId('restore-form').hidden = true;
      byId('restored-name').textContent = copy.name;
      byId('restored').hidden = false;
      notify('已将副本加入本地作品库。', 'success');
      return byId('open-copy');
    });
  });

  byId('open-copy').addEventListener('click', () => {
    if (!restoredName) return;
    perform('正在打开副本…', async () => {
      await api.open(restoredName);
      notify('已打开副本「' + restoredName + '」。', 'success');
    });
  });

  refresh();
})();

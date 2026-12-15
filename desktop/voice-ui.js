'use strict';
const el = id => document.getElementById(id);
const labels = {ready:'可交付',missing:'待录音',unknown:'未识别录音',unstable:'需核对身份',removed:'台词已移除',changed:'台词已修改',dynamic:'动态配音',ambiguous:'配音参数重复',duplicate:'多份候选',invalid:'录音不可用',conflict:'目标冲突',new:'新增台词'};
let tab = 'script', sheet, report, busy = false, limit = 80;
let playbackUrl = '', playbackRequest = 0;
const editionSelection = new Map();
let bindableIds = new Set();
function updateEditionCount() {
  const scenes = new Set(editionSelection.values());
  el('edition-count').textContent = `已选 ${editionSelection.size} 句 · ${scenes.size} 个场景`;
  el('create-edition').disabled = editionSelection.size === 0;
}
function showEditionPlan() {
  stopListening();
  editionSelection.clear();
  const groups = new Map();
  for (const row of report.rows) {
    if (!bindableIds.has(row.id)) continue;
    if (!groups.has(row.scene)) groups.set(row.scene, []);
    groups.get(row.scene).push(row);
  }
  const content = document.createDocumentFragment();
  for (const [scene, lines] of groups) {
    const group = document.createElement('fieldset');
    const title = document.createElement('legend');
    title.textContent = scene;
    group.append(title);
    for (const row of lines) {
      const label = document.createElement('label');
      const box = document.createElement('input');
      box.type = 'checkbox'; box.checked = true; box.value = row.id;
      editionSelection.set(row.id, scene);
      box.onchange = () => {
        if (box.checked) editionSelection.set(row.id, scene);
        else editionSelection.delete(row.id);
        updateEditionCount();
      };
      const line = document.createElement('span');
      line.textContent = `第 ${row.line} 行 · ${row.speaker}　${row.text}`;
      const change = document.createElement('small');
      change.textContent = row.voice ? `替换对白绑定 · 原配音 ${row.voice}` : '为这句对白添加配音';
      line.append(change); label.append(box, line); group.append(label);
    }
    content.append(group);
  }
  el('edition-lines').replaceChildren(content);
  updateEditionCount();
  el('edition-plan').showModal();
}
function selectEditionLines(checked) {
  for (const box of el('edition-lines').querySelectorAll('input')) {
    box.checked = checked;
    if (checked) editionSelection.set(box.value, box.closest('fieldset').querySelector('legend').textContent);
  }
  if (!checked) editionSelection.clear();
  updateEditionCount();
}
function stopListening() {
  playbackRequest++;
  const player = el('player');
  player.pause(); player.removeAttribute('src'); player.load();
  if (playbackUrl) URL.revokeObjectURL(playbackUrl);
  playbackUrl = ''; el('audition').hidden = true;
}
async function listen(row) {
  stopListening();
  const request = playbackRequest;
  el('error').hidden = true;
  try {
    const { bytes, type } = await window.voiceDesk.invoke('listen', row.id);
    if (request !== playbackRequest) return;
    playbackUrl = URL.createObjectURL(new Blob([bytes], {type}));
    el('playing').textContent = row.filename; el('audition').hidden = false;
    el('player').src = playbackUrl;
    await el('player').play();
  } catch (error) {
    if (request === playbackRequest) {
      stopListening(); el('error').textContent = '无法试听：' + error.message; el('error').hidden = false;
    }
  }
}
const rows = () => (tab === 'script' ? sheet : report)?.rows || [];
function refreshFilters() {
  for (const [id, values, all] of [
    ['role', [...new Set(rows().map(row => row.speaker).filter(Boolean))].sort(), '全部角色'],
    ['state', [...new Set(rows().map(row => row.status).filter(Boolean))], '全部结果'],
  ]) {
    const select = el(id), previous = select.value;
    select.replaceChildren(new Option(all, ''), ...values.map(value => new Option(id === 'state' ? labels[value] || value : value, value)));
    select.value = values.includes(previous) ? previous : '';
  }
}
function cell(tr, title, detail) {
  const td = tr.insertCell(), line = document.createElement('div'), sub = document.createElement('div');
  line.textContent = title; sub.className = 'meta'; sub.textContent = detail || ''; td.append(line, sub);
}
function render() {
  const script = tab === 'script', query = el('query').value.trim().toLocaleLowerCase();
  el('script-actions').hidden = !script; el('review-actions').hidden = script; el('state-filter').hidden = script;
  el('script-tab').setAttribute('aria-pressed', String(script)); el('review-tab').setAttribute('aria-pressed', String(!script));
  el('guide').textContent = script ? '导出后，将台本交给配音人员。按录音编号命名文件，放入任务的 recordings 文件夹。' :
    '选择原录音任务，与当前已保存剧本对照。导出的交付目录包含通过核对的音频和逐句映射清单。';
  el('last-heading').textContent = script ? '录音信息' : '核对结果';
  const list = rows().filter(r => (!el('role').value || r.speaker === el('role').value) &&
    (script || !el('state').value || r.status === el('state').value) &&
    (!query || [r.scene,r.speaker,r.text,r.id,r.filename,r.voice].filter(Boolean).join(' ').toLocaleLowerCase().includes(query)));
  el('count').textContent = script ? `显示 ${list.length} / ${rows().length} 条台词` : report ?
    `显示 ${list.length} 条 · 可交付 ${report.readyCount} 条 · 可绑定 ${bindableIds.size} 条` : '';
  el('rows').replaceChildren(...list.slice(0, limit).map(r => {
    const tr = document.createElement('tr');
    cell(tr, r.scene || '任务外文件', r.line ? '第 ' + r.line + ' 行' : '');
    cell(tr, r.speaker || '—', r.text);
    if (!script && r.status === 'changed') {
      const prior = document.createElement('small');
      prior.textContent = `发单时：${r.priorSpeaker || '—'} · ${r.priorText || ''} · ${r.priorVoice || '未指定配音'}`;
      tr.lastElementChild.append(prior);
    }
    const recording = r.filename || r.id;
    const destination = r.status === 'changed' ? '当前配音：' + (r.voice || '未指定配音') : r.target;
    const detail = script ? r.reason || r.voice || '待分配配音路径' : [r.reason,recording,destination].filter(Boolean).join('\n');
    cell(tr, script ? r.id : labels[r.status] || r.status, detail);
    if (!script && bindableIds.has(r.id)) {
      const button = document.createElement('button');
      button.type = 'button'; button.textContent = '试听'; button.disabled = busy;
      button.onclick = () => listen(r); tr.lastElementChild.append(button);
    }
    return tr;
  }));
  el('empty').hidden = !!list.length;
  el('empty').textContent = !script && !report ? '打开录音任务后，这里会列出逐句核对结果。' : busy ? '正在读取…' : '没有匹配的条目。';
  el('more').hidden = list.length <= limit; el('more').textContent = '显示更多（剩余 ' + (list.length-limit) + ' 条）';
  for (const id of ['reload','review','script-tab','review-tab','open-output']) el(id).disabled = busy;
  el('job').disabled = busy || !sheet?.rows.length;
  el('refresh-review').disabled = busy || !report;
  el('deliver').disabled = busy || !report?.readyCount;
  el('plan-edition').disabled = busy || !report || !bindableIds.size;
  el('open-edition').disabled = busy;
}
function switchTab(next) {
  stopListening();
  tab = next; limit = 80; el('query').value = ''; el('role').value = ''; el('state').value = '';
  refreshFilters(); render();
}
async function run(action, payload) {
  if (busy) return;
  stopListening();
  busy = true; el('error').hidden = true;
  el('notice').textContent = action === 'create-edition' ? '正在复制作品并绑定录音…' : '处理中…';
  render();
  try {
    const result = await window.voiceDesk.invoke(action, payload);
    el('notice').textContent = '';
    if (action === 'scan') { sheet = result; el('game').textContent = sheet.gameName; }
    if (result && ['review','refresh-review'].includes(action)) {
      report = result;
      bindableIds = new Set(result.bindableIds);
    }
    if (action === 'create-edition') {
      el('edition-receipt').textContent = `${result.name} · 已绑定 ${result.count} 句，涉及 ${result.sceneCount} 个场景。`;
      el('edition-result').hidden = false;
    }
    if (result?.directory) {
      el('notice').textContent = `已导出 ${result.count} 条 · ${result.directory}`;
      el('open-output').hidden = false;
    }
    limit = 80; refreshFilters();
  } catch (error) {
    if (action === 'scan') sheet = null;
    if (action === 'review' || action === 'refresh-review') report = null;
    el('notice').textContent = ''; el('error').textContent = error.message; el('error').hidden = false;
  } finally { busy = false; render(); }
}
for (const [id, action] of Object.entries({reload:'scan',job:'job',review:'review','refresh-review':'refresh-review',deliver:'deliver','open-output':'open-output'}))
  el(id).onclick = () => run(action);
el('script-tab').onclick = () => switchTab('script'); el('review-tab').onclick = () => switchTab('review');
for (const id of ['query','role','state']) el(id).oninput = () => { limit = 80; render(); };
el('more').onclick = () => { limit += 80; render(); };
el('stop').onclick = stopListening;
el('plan-edition').onclick = showEditionPlan;
el('choose-all').onclick = () => selectEditionLines(true);
el('choose-none').onclick = () => selectEditionLines(false);
el('cancel-edition').onclick = () => el('edition-plan').close();
el('create-edition').onclick = () => {
  el('edition-plan').close();
  run('create-edition', [...editionSelection.keys()]);
};
el('open-edition').onclick = () => run('open-edition');
window.addEventListener('pagehide', stopListening);
run('scan');

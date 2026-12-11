import { createHash } from 'node:crypto';

const digest = values => createHash('sha256').update(JSON.stringify(values)).digest('hex');
const flowBoundaries = new Set(['label', 'jumpLabel', 'chooseLabel', 'choose', 'if', 'changeScene', 'callScene', 'return', 'end']);
const audioExtension = /\.(?:wav|ogg|mp3|opus|flac|m4a|aac|webm)$/i;
const variables = /[{}]/;

function vocalTarget(value) {
  if (value == null || value === '' || value === 'none') return { voice: '', voiceDynamic: false };
  // The returned location is relative to game/vocal and may become a Windows delivery path.
  const safe = typeof value === 'string' && audioExtension.test(value) && value.split('/').every(segment =>
    segment && !segment.startsWith('.') && !/[ .]$/.test(segment) &&
    !/[\u0000-\u001f<>:"|?*\\%#{}]/.test(segment) &&
    !/^(?:CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|COM[1-9¹²³]|LPT[1-9¹²³])(?:\.|$)/i.test(segment));
  return safe ? { voice: value, voiceDynamic: false } : { voice: '', voiceDynamic: true };
}

function trueArgument(value) {
  return value === true || (typeof value === 'number' && value !== 0) ||
    (typeof value === 'string' && value.trim().toLowerCase() === 'true');
}

// References are playback URLs. A local effect can also spell an existing
// filename using ./, percent encoding or a fragment.
function localVocalReference(value) {
  if (typeof value !== 'string' || !value || value === 'none' || variables.test(value) || /https?:\/\//i.test(value)) return;
  try {
    const url = new URL('./game/vocal/' + value, 'https://project.invalid/');
    const pathname = decodeURIComponent(url.pathname);
    if (pathname.startsWith('/game/vocal/')) return pathname.slice('/game/vocal/'.length);
  } catch { /* Malformed URL, no static local target. */ }
}

export function sceneVoiceData(native, snapshot, scene) {
  const sentences = native.parseNative(snapshot.text);
  const { nodes, diagnostics } = native.inspectSceneIdentity(snapshot.text, sentences);
  const byLine = new Map(nodes.map(node => [node.startLine, node]));
  const badIds = new Set(diagnostics.filter(d => d.severity === 'error').map(d => d.nodeId));
  const badLines = new Set(diagnostics.filter(d => d.severity === 'error').map(d => d.line));
  const say = native.nativeCommands.find(command => command.name === 'say').command;
  const playEffect = native.nativeCommands.find(command => command.name === 'playEffect').command;
  let previousSpeaker = null;
  const rows = [];
  const otherVocalTargets = new Set();
  for (const sentence of sentences) {
    if (sentence.isLineBreakHolder) continue;
    if (sentence.command !== say) {
      if (sentence.command === playEffect) {
        const target = localVocalReference(sentence.content);
        if (target) otherVocalTargets.add(target);
      }
      if (flowBoundaries.has(sentence.commandRaw)) previousSpeaker = null;
      continue;
    }
    const arg = key => sentence.args.find(item => item.key === key)?.value;
    const supplied = arg('speaker');
    const clear = arg('clear');
    let name = supplied == null ? previousSpeaker : String(supplied);
    if (trueArgument(clear)) name = '';
    if (typeof clear === 'string' && variables.test(clear)) name = null;
    if (arg('when') == null || previousSpeaker === name) previousSpeaker = name;
    else previousSpeaker = null;
    const line = sentence.startLine + 1;
    const node = byLine.get(sentence.startLine);
    const nodeId = node?.nodeId ?? '';
    const identified = !!nodeId && !badIds.has(nodeId) && !badLines.has(sentence.startLine);
    const text = sentence.content;
    const speaker = name === null ? '待确认（继承前文）' : name || '旁白';
    const rawVocal = arg('vocal');
    const { voice, voiceDynamic } = vocalTarget(rawVocal);
    if (voiceDynamic) {
      const target = localVocalReference(rawVocal);
      if (target) otherVocalTargets.add(target);
    }
    const reasons = [];
    if (!identified) reasons.push('台词缺少唯一节点 ID');
    if (name === null || variables.test(name)) reasons.push('角色依赖运行时上下文');
    if (variables.test(text)) reasons.push('台词含运行时变量');
    if (!text.trim()) reasons.push('台词为空');
    if (voiceDynamic) reasons.push('配音目标不是可交付的本地音频路径');
    const id = identified ? 'v-' + digest([scene, nodeId]).slice(0, 24) : 'u-' + digest([scene, line]).slice(0, 24);
    rows.push({ id, nodeId, scene, line, speaker, text, voice, voiceDynamic, stable: reasons.length === 0,
      reason: reasons.join('；'), fingerprint: digest([name, text, rawVocal ?? null]) });
  }
  return { rows, otherVocalTargets };
}

export function sceneRows(native, snapshot, scene) {
  return sceneVoiceData(native, snapshot, scene).rows;
}

export async function collectVoiceScript({ client, gameName, tools, native }) {
  const { workspaceId } = await tools.getWorkspace(client);
  const { scenes } = await tools.listScenes(client, { gameName });
  const rows = [];
  const otherVocalTargets = new Set();
  for (const { path: scene } of scenes) {
    const snapshot = await tools.readScene(client, { gameName, path: scene });
    if (snapshot.workspaceId !== workspaceId) throw new Error('作品库在读取期间已切换，请重新生成配音台本。');
    const data = sceneVoiceData(native, snapshot, scene);
    for (const row of data.rows) rows.push(row);
    for (const target of data.otherVocalTargets) otherVocalTargets.add(target);
  }
  return { schemaVersion: 1, gameName, workspaceId, rows, otherVocalTargets: [...otherVocalTargets] };
}

function csvCell(value) {
  const raw = String(value);
  const escaped = /^[\s\uFEFF]*[=+@\-＝＋＠－]/u.test(raw) || /^[\t\r\n]/.test(raw) ? "'" + raw : raw;
  return '"' + escaped.replaceAll('"', '""') + '"';
}

export function scriptCsv(rows) {
  const header = ['录音文件名（不含扩展名）', '场景', '行号', '台词节点 ID', '角色', '台词', '已指定配音', '交接说明'];
  const cells = rows.map(row => [row.id, row.scene, row.line, row.nodeId, row.speaker, row.text, row.voice,
    row.stable ? '按录音文件名交付' : row.reason]);
  return '\uFEFF' + [header, ...cells].map(line => line.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

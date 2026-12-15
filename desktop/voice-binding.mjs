import { isDeepStrictEqual } from 'node:util';
import { recordingMimeType, sceneRows } from './voice-script.mjs';

function issue(scene, row, message) {
  throw Error(scene + ' · 第 ' + row.line + ' 行（' + row.nodeId + '）：' + message);
}

// Project onto the original bytes. Parsing a single candidate token with WebGAL
// also recognizes its legacy "-clip.ogg" shorthand without a second extension list.
function bindingEdit(native, source, node, sentence, row) {
  const raw = source.slice(node.start, node.end);
  const comment = raw.search(/(?<!\\);/);
  const code = comment < 0 ? raw : raw.slice(0, comment);
  const voices = sentence.args.filter(arg => arg.key === 'vocal');
  const replacement = ' -vocal=' + row.vocalPath;
  if (!voices.length) {
    const at = node.start + code.trimEnd().length;
    return { start: at, end: at, replacement };
  }
  if (voices.length !== 1) issue(row.scene, row, '对白含多个配音参数，请先确定要使用哪一个。');
  const colon = code.indexOf(':');
  const args = code.slice(colon + 1);
  for (const token of args.matchAll(/ -[^\r\n]*?(?= -|\r|\n|$)/g)) {
    // An explicit continuation backslash belongs to the source layout.
    const spelling = token[0].replace(/\\$/, '').trimEnd();
    const parsed = native.parseNative('say:x' + spelling)[0].args;
    if (parsed.length !== 1 || parsed[0].key !== 'vocal') continue;
    const start = node.start + colon + 1 + token.index;
    return { start, end: start + spelling.length, replacement };
  }
  issue(row.scene, row, '无法在保留原句格式的同时定位配音参数，请在源码中检查。');
}

function verifySentence(before, after, row) {
  if (!after) return false;
  const vocal = after.args.filter(arg => arg.key === 'vocal');
  if (vocal.length !== 1 || vocal[0].value !== row.vocalPath) return false;
  // For a dialogue without a colon the parser's commandRaw contains its
  // entire source including arguments; execution uses command, content and args.
  const semantics = ({ commandRaw, args, ...rest }) => ({
    ...rest, args: args.filter(arg => arg.key !== 'vocal'),
  });
  return isDeepStrictEqual(semantics(before), semantics(after));
}

export function bindSceneVoices(native, source, scene, bindings) {
  if (!bindings.length) return source;
  const before = native.parseNative(source);
  const { nodes } = native.inspectSceneIdentity(source, before);
  const nodesById = new Map(nodes.map(node => [node.nodeId, node]));
  const rowsById = new Map(sceneRows(native, { text: source }, scene).map(row => [row.id, row]));
  const targets = new Map();
  const continuations = new Set();
  const edits = [];
  for (const row of bindings) {
    const current = rowsById.get(row.id);
    if (current?.voiceAmbiguous) issue(scene, current, current.reason);
    if (!current?.stable || ['scene', 'nodeId', 'speaker', 'text', 'voice', 'fingerprint'].some(key => current[key] !== row[key])) {
      issue(scene, row, '台词身份、角色、正文或原配音已改变，请重新核对。');
    }
    const node = nodesById.get(row.nodeId);
    if (targets.has(node.startLine)) issue(scene, row, '同一台词重复提交了录音。');
    if (!/^(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_.-]+$/.test(row.vocalPath) || !recordingMimeType(row.vocalPath)) {
      issue(scene, row, '录音目标必须为生成的作品相对路径。');
    }
    targets.set(node.startLine, row);
    for (let line = node.startLine + 1; line <= node.endLine; line++) continuations.add(line);
    edits.push(bindingEdit(native, source, node, before[node.startLine], row));
  }
  // Each range belongs to a distinct node. Join original slices once even for
  // a full recording session with thousands of lines.
  const pieces = [];
  let cursor = 0;
  for (const edit of edits.sort((a, b) => a.start - b.start)) {
    pieces.push(source.slice(cursor, edit.start), edit.replacement);
    cursor = edit.end;
  }
  const revised = pieces.join('') + source.slice(cursor);
  const after = native.parseNative(revised);
  if (before.length !== after.length) throw Error(scene + '：配音修改改变了剧本行数。');
  for (const [index, sentence] of before.entries()) {
    const row = targets.get(index);
    if (row) {
      if (!verifySentence(sentence, after[index], row)) issue(scene, row, '无法只修改配音而保留原句语义，请在源码中检查。');
    } else if (continuations.has(index) && sentence.isLineBreakHolder && after[index].isLineBreakHolder) {
      // WebGAL echoes the physical continuation line in its non-executing placeholder.
      continue;
    } else if (!isDeepStrictEqual(sentence, after[index])) {
      throw Error(scene + ' · 第 ' + (index + 1) + ' 行：配音修改影响了其他语句。');
    }
  }
  return revised;
}

import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { assertPlainDirectory, nativeGameParser, reviewSavedGame } from './manifest.mjs';

const start = 'game/scene/start.txt';
function staticContent(text) {
  const open = text.search(/(?<!\\)\{/);
  if (open !== -1 && text.includes('}', open + 1)) return null;
  return text.replace(/\\([{}])/g, '$1');
}

// Never evaluate author expressions in a packaging process. Unknown conditions
// have to be tried in the actual game, with the player's state and route.
function condition(value) {
  if (value === undefined) return true;
  const text = String(value).trim();
  if (text === 'true' || text === '1') return true;
  if (text === 'false' || text === '0') return false;
  return null;
}

function scenePath(target) {
  // Mirror the scene asset prefix and Player's URL checks. In particular,
  // opening a text asset elsewhere in the package is not a valid scene jump.
  if (/https?:\/\//.test(target)) return null;
  try {
    const url = new URL('./game/scene/' + target, 'mnplay://pack/');
    if (!url.pathname.startsWith('/game/scene/') || !url.pathname.endsWith('.txt')) return null;
    const parts = url.pathname.slice(1).split('/').map(part => decodeURIComponent(part.replace(/%(?![\da-f]{2})/gi, '%25')));
    return parts.some(part => /[\\/\0]/.test(part)) ? null : parts.join('/');
  } catch { return null; }
}

function inspectChoice(line, labels, paths) {
  // Interpolation happens before the engine splits options. It can even
  // introduce separators, so a static guess cannot block these scenes.
  const content = staticContent(line.content);
  if (content === null) return { note: '选项含动态内容，需试玩', uncertain: true };
  const counts = { fixed: 0, conditional: 0, hidden: 0, disabled: 0, invalid: 0 };
  for (const raw of content.split(/(?<!\\)\|/)) {
    const parts = raw.trim().split('->');
    const prefix = parts.length > 1 ? parts[0] : '';
    const target = (parts[1] ?? parts[0]).split(/(?<!\\):/)[1];
    const show = condition(prefix.match(/\((.*)\)/)?.[1]);
    const enable = condition(prefix.match(/\[(.*)\]/)?.[1]);
    if (show === false) counts.hidden++;
    else if (enable === false) counts.disabled++;
    else {
      // The native content parser prefixes targets containing a dot with
      // ./game/scene/ before the runtime checks jumpToScene.
      const valid = target && (target.includes('.') ? paths.has(scenePath(target)) : labels.get(target) >= 0);
      if (!valid) counts.invalid++;
      else if (show === null || enable === null) counts.conditional++;
      else counts.fixed++;
    }
  }
  const gate = condition(line.args.find(arg => arg.key === 'when')?.value);
  const note = [
    counts.fixed && '固定可选 ' + counts.fixed,
    counts.conditional && '条件或路径待试玩 ' + counts.conditional,
    counts.hidden && '隐藏 ' + counts.hidden,
    counts.disabled && '禁用 ' + counts.disabled,
    counts.invalid && '目标缺失、无效或重名 ' + counts.invalid,
    gate === null && '需试玩分支出现条件',
    gate === false && '该语句的执行条件为假',
  ].filter(Boolean).join('，');
  const uncertain = gate === null || !counts.fixed || !!counts.invalid || !!counts.conditional;
  return { note, empty: counts.fixed + counts.conditional === 0, uncertain };
}

// Follow only an unconditional path up to the first decision. A draft, a
// conditional jump, a cycle or any earlier choice cannot prove a blocker.
function firstDecision(lines, labels, choices, commands) {
  const transfer = new Set([commands.choose, commands.changeScene, commands.callScene, commands.jumpLabel,
    commands.return, commands.end, commands.if, commands.chooseLabel]);
  const jumped = new Set();
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (!transfer.has(line.command)) continue;
    const gate = condition(line.args.find(arg => arg.key === 'when')?.value);
    if (gate === false) continue;
    if (gate === null) return;
    if (line.command === commands.choose) return choices.get(line);
    const target = staticContent(line.content);
    if (target === null) return;
    if (line.command === commands.changeScene || line.command === commands.callScene) return scenePath(target);
    if (line.command !== commands.jumpLabel) return;
    const destination = labels.get(target);
    if (!(destination >= 0) || jumped.has(destination)) return;
    jumped.add(destination);
    index = destination;
  }
}

async function readScene(root, file) {
  const filename = path.join(root, file.path);
  await assertPlainDirectory(path.dirname(filename));
  const stat = await fs.lstat(filename);
  if (!stat.isFile() || stat.size !== file.size) throw new Error('预检期间剧本已变化，请重新制作。');
  const bytes = await fs.readFile(filename);
  if (bytes.length !== file.size || createHash('sha256').update(bytes).digest('hex') !== file.sha256) {
    throw new Error('预检期间剧本已变化，请重新制作。');
  }
  return new TextDecoder().decode(bytes);
}

/** Summarise locations, never the author's prompts, dialogue or input data. */
export async function reviewOfflineBranches(root, { onLocation, snapshot } = {}) {
  const { files, ...revision } = snapshot ?? await reviewSavedGame(root);
  const { parser, commands } = nativeGameParser();
  const paths = new Set(files.map(item => item.path));
  const firstSteps = new Map();
  const warnings = [];
  const normal = [];
  let total = 0;
  let uncertain = 0;
  let count = 0;
  function record(row) {
    count++;
    if (row.line !== null) total++;
    if (row.uncertain) uncertain++;
    const rows = row.uncertain ? warnings : normal;
    if (rows.length < 4096) rows.push(row);
  }

  for (const file of files) {
    if (!file.path.startsWith('game/scene/') || !file.path.endsWith('.txt')) continue;
    const name = file.path.slice('game/scene/'.length);
    // Keep inspection bounded without rejecting an otherwise usable large work.
    const source = file.size <= 16 * 1024 * 1024 ? await readScene(root, file) : null;
    if (source === null || source.split('\n', 100001).length > 100000) {
      record({ path: name, line: null, note: '剧本超过 16 MiB 或 10 万行，需手动核对离线选项', uncertain: true });
      continue;
    }
    const lines = parser.parse(source, name, file.path).sentenceList;
    const labels = new Map();
    const choices = new Map();
    for (const [index, line] of lines.entries()) {
      if (line.command === commands.label) labels.set(line.content, labels.has(line.content) ? -1 : index);
    }
    for (const line of lines) {
      if (line.command === commands.choose && line.args.some(arg => arg.key === 'aiBranch')) {
        const row = { path: name, line: line.startLine + 1, ...inspectChoice(line, labels, paths) };
        choices.set(line, row);
        record(row);
      }
    }
    firstSteps.set(file.path, firstDecision(lines, labels, choices, commands));
  }

  const visited = new Set();
  let step = start;
  while (typeof step === 'string' && !visited.has(step)) {
    visited.add(step);
    step = firstSteps.get(step);
  }
  if (step?.empty) {
    const message = '离线作品包无法继续。开场必经的自由表达分支没有可用的固定选项。';
    const error = new Error(message + '\n' + step.path + ' 第 ' + step.line + ' 行 · ' + step.note
      + '\n请先补充一条可进入的固定路线，保存后再制作。');
    throw Object.assign(error, { code: 'OFFLINE_NO_EXIT', scene: 'game/scene/' + step.path, line: step.line,
      summary: message + '请先补充固定路线。' });
  }

  // Priority for uncertain locations, even when a very large inventory has
  // to be abbreviated for the bounded desktop command response.
  let bytes = 0;
  const locations = [];
  for (const row of [...warnings, ...normal]) {
    const where = row.line ? `${row.path} 第 ${row.line} 行` : row.path;
    const message = `${where} · ${row.empty ? '未找到可用出口，' : ''}${row.note}`;
    bytes += Buffer.byteLength(JSON.stringify(message)) + 1;
    if (bytes > 1024 * 1024) break;
    locations.push(message);
    // Give Studio a source anchor without parsing translated text or repeating
    // large path lists in the bounded command-line review response.
    onLocation?.({ scene: 'game/scene/' + row.path, line: row.line, note: row.note, empty: row.empty });
  }
  return { ...revision, total, uncertain, locations, omitted: count - locations.length };
}

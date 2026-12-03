import { STORY_INSPECTION_LIMITS, STORY_SEARCH_LIMITS } from './story-inspection.mjs';

const HASH = /^[0-9a-f]{64}$/;
const MAX_SCENE_BYTES = 2 * 1024 * 1024;
const MAX_ROWS = 10000;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const variables = text => text.match(/(?<!\\)\{.*?\}/g) ?? [];
const isDigest = value => typeof value === 'string' && HASH.test(value);

function inspectDialogue(native, text) {
  const analysis = native.analyzeScene(text);
  const sentences = native.parseNative(text).filter(sentence => !sentence.isLineBreakHolder);
  const blocks = new Map(analysis.blocks.map(block => [block.startLine, block]));
  const nodes = analysis.valid ? native.inspectSceneIdentity(text, sentences).nodes : [];
  const byLine = new Map(nodes.map(node => [node.startLine, node]));
  const say = native.nativeCommands.find(command => command.name === 'say').command;
  return { analysis, statements: sentences.filter(sentence => sentence.command === say).map(sentence => ({
    sentence, block: blocks.get(sentence.startLine + 1), node: byLine.get(sentence.startLine),
  })) };
}

function unavailable(analysis, { block, node }) {
  if (!analysis.valid) return '场景检查有错误，请先修复再替换。';
  if (block?.kind !== 'dialogue' || block.command !== 'say') return '此行可能是角色名前缀或高级指令，请先在编辑器确认对白。';
  if (!node?.nodeId) return '对白尚未登记节点身份。';
  if (node.startLine !== node.endLine) return '多行对白请在源码编辑器中处理。';
  return null;
}

// Ask the same native editor to change the registered statement, including any
// attached legacy marker. Extract only its body edit in full-file coordinates.
function dialogueChange(native, source, { sentence, node }, after) {
  if (!same(variables(sentence.content), variables(after))) throw new Error('替换将改变运行时变量占位符，请在源码中处理。');
  const original = source.slice(node.blockStart, node.end);
  const localRanges = native.parseNative(original);
  const patched = native.patchNodeDialogue(original, localRanges, { nodeId: node.nodeId, text: after, allowImplicitDialogue: true });
  const change = patched.changes[0];
  if (change.before !== sentence.content.replace(/;/g, '\\;')) {
    throw new Error('正文含原生解析后无法逐字还原的写法，请在源码编辑器中处理。');
  }
  const parsed = native.parseNative(patched.source);
  const line = node.markerKind === 'standalone' ? node.startLine - node.markerLine : 0;
  const updated = parsed.find(item => !item.isLineBreakHolder && item.startLine === line);
  if (!updated || updated.content !== after || updated.command !== sentence.command || !same(updated.args, sentence.args)
    || updated.inlineComment !== sentence.inlineComment || !native.analyzeScene(patched.source).blocks.some(block =>
      block.startLine === updated.startLine + 1 && block.kind === 'dialogue' && block.command === 'say')) {
    throw new Error('替换将改变原生命令、参数或对白边界。');
  }
  return { start: node.blockStart + change.start, end: node.blockStart + change.end, after: change.after };
}

function replaceLiteral(before, pattern, replacement) {
  let count = 0, units = before.length;
  for (const match of before.matchAll(pattern)) {
    count++;
    units += replacement.length - match[0].length;
  }
  if (!count) return null;
  if (units > MAX_SCENE_BYTES) return { count, reason: '替换后这一句将超过场景大小上限。' };
  const after = before.replace(pattern, () => replacement);
  return { count, after, reason: after === before ? '替换前后文字相同。' : null };
}

export function createDialogueReplacer({ withSavedScenes, getWorkspace, request, checkedSnapshot, checkedText, target, fail, sha256, loadNative }) {
  function checkWorkspace(workspaceId) {
    if (!isDigest(workspaceId)) fail('INVALID_ARGUMENT', '请先确认当前作品的资料库身份。');
  }

  async function previewDialogueReplace(client, { gameName, query, replacement, caseSensitive = false, expectedWorkspaceId } = {}) {
    checkWorkspace(expectedWorkspaceId);
    if (typeof query !== 'string' || !query.length || query.length > STORY_SEARCH_LIMITS.maxQueryLength || /[\r\n]/.test(query)
      || typeof replacement !== 'string' || replacement.length > 4096 || /[\r\n\0]/.test(replacement) || typeof caseSensitive !== 'boolean') {
      fail('INVALID_ARGUMENT', '请输入 1–256 字符的单行查询，替换文字最多 4096 字符。');
    }
    const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), caseSensitive ? 'gu' : 'giu');
    return withSavedScenes(client, gameName, async ({ snapshots, workspaceId }) => {
      const observed = workspaceId ?? (await getWorkspace(client)).workspaceId;
      if (observed !== expectedWorkspaceId) fail('WORKSPACE_CHANGED', '工作区已切换，请刷新作品。');
      const native = await loadNative();
      const matches = [], skipped = [];
      let bytes = 0;
      for (const snapshot of snapshots) {
        const { analysis, statements } = inspectDialogue(native, snapshot.text);
        for (const statement of statements) {
          const { sentence, node } = statement;
          const before = sentence.content;
          const result = replaceLiteral(before, pattern, replacement);
          if (!result) continue;
          const common = { path: snapshot.path, revision: snapshot.revision, line: sentence.startLine + 1, nodeId: node?.nodeId ?? null,
            speaker: String(sentence.args.find(arg => arg.key === 'speaker')?.value ?? ''), before, count: result.count };
          let reason = unavailable(analysis, statement) ?? result.reason;
          if (!reason) {
            try { dialogueChange(native, snapshot.text, statement, result.after); }
            catch (error) { reason = error.message; }
          }
          const row = reason ? { ...common, reason } : { ...common, after: result.after };
          (reason ? skipped : matches).push(row);
          bytes += Buffer.byteLength(JSON.stringify(row), 'utf8') + 1;
          if (bytes > STORY_INSPECTION_LIMITS.maxReportBytes || matches.length + skipped.length > MAX_ROWS) {
            fail('INSPECTION_LIMIT', '命中超过 10000 句或预览超过 4 MiB，请缩小查找范围。');
          }
        }
      }
      return { schemaVersion: 1, gameName, workspaceId: observed, query, replacement, caseSensitive, scannedScenes: snapshots.length, matches, skipped };
    });
  }

  async function prepareDialogueReplace(client, { gameName, workspaceId, matches } = {}) {
    checkWorkspace(workspaceId);
    if (!Array.isArray(matches) || !matches.length || matches.length > MAX_ROWS) fail('INVALID_ARGUMENT', '请选择预览中的对白。');
    const groups = new Map();
    for (const match of matches) {
      if (!match || typeof match.path !== 'string' || typeof match.nodeId !== 'string' || !match.nodeId || typeof match.before !== 'string' || typeof match.after !== 'string'
        || match.before === match.after || !Number.isSafeInteger(match.line) || match.line < 1 || !isDigest(match.revision)) {
        fail('INVALID_ARGUMENT', '选中的对白记录无效，请重新预览。');
      }
      target({ gameName, path: match.path });
      const rows = groups.get(match.path) ?? new Map();
      if (rows.has(match.nodeId)) fail('INVALID_ARGUMENT', '同一句对白不能重复提交。');
      rows.set(match.nodeId, { ...match });
      groups.set(match.path, rows);
    }
    const native = await loadNative();
    const scenes = [];
    let bytesBefore = 0, bytesAfter = 0;
    for (const path of [...groups.keys()].sort()) {
      const rows = groups.get(path);
      const snapshot = checkedSnapshot(await request(client, 'textSnapshot', { gameName, path }));
      if (snapshot.workspaceId !== workspaceId) fail('WORKSPACE_CHANGED', '准备替换时工作区已切换。');
      if ([...rows.values()].some(row => row.revision !== snapshot.revision)) fail('REVISION_CONFLICT', '剧本已被修改，请重新预览。', { path });
      const { analysis, statements } = inspectDialogue(native, snapshot.text);
      const changes = [];
      for (const statement of statements) {
        const row = rows.get(statement.node?.nodeId);
        if (!row) continue;
        if (row.line !== statement.sentence.startLine + 1 || row.before !== statement.sentence.content || unavailable(analysis, statement)) {
          fail('DIALOGUE_CHANGED', '无法按原身份和正文定位对白，请重新预览。', { path, line: row.line });
        }
        try { changes.push(dialogueChange(native, snapshot.text, statement, row.after)); }
        catch (error) { fail('DIALOGUE_CHANGED', error.message, { path, line: row.line }); }
      }
      if (changes.length !== rows.size) fail('DIALOGUE_CHANGED', '找不到已选对白身份，请重新预览。', { path });
      let cursor = 0;
      const fragments = [];
      for (const change of changes) {
        fragments.push(snapshot.text.slice(cursor, change.start), change.after);
        cursor = change.end;
      }
      const after = checkedText(fragments.join('') + snapshot.text.slice(cursor));
      const final = inspectDialogue(native, after);
      const located = final.statements.filter(item => rows.has(item.node?.nodeId));
      if (!final.analysis.valid || located.length !== rows.size || native.hasUnreviewedAdvancedChanges(analysis, final.analysis)
        || located.some(item => item.sentence.content !== rows.get(item.node.nodeId).after || item.sentence.startLine + 1 !== rows.get(item.node.nodeId).line)) {
        fail('DIALOGUE_CHANGED', '更改组合后无法保持对白边界或身份，请重新预览。', { path });
      }
      bytesBefore += Buffer.byteLength(snapshot.text); bytesAfter += Buffer.byteLength(after);
      if (Math.max(bytesBefore, bytesAfter) > STORY_INSPECTION_LIMITS.maxTotalSourceBytes) fail('INSPECTION_LIMIT', '本批源码超过 16 MiB，请减少所选场景。');
      scenes.push({ path, before: snapshot.text, after, baseRevision: snapshot.revision, proposedRevision: sha256(after) });
    }
    return { gameName, workspaceId, scenes };
  }

  async function writeDialogueScene(client, { gameName, workspaceId, path, expectedRevision, text } = {}) {
    target({ gameName, path: path ?? '' });
    checkWorkspace(workspaceId);
    if (!isDigest(expectedRevision)) fail('INVALID_ARGUMENT', '缺少场景的预期修订。');
    checkedText(text);
    const saved = checkedSnapshot(await request(client, 'saveTextSnapshot', { gameName, path, text, expectedRevision, expectedWorkspaceId: workspaceId }));
    if (saved.workspaceId !== workspaceId || saved.text !== text || saved.revision !== sha256(text)) {
      fail('COMMIT_UNCONFIRMED', '写盘回执与预期不同，请重新读取场景确认结果。', { path });
    }
    return { revision: saved.revision };
  }
  return { previewDialogueReplace, prepareDialogueReplace, writeDialogueScene };
}

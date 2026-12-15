/** Read-only adapters over saved Terre snapshots and the locked native parser. */
import { posix } from 'node:path';

export const STORY_INSPECTION_LIMITS = Object.freeze({
  maxDirectories: 256, maxDepth: 16, maxScenes: 512, maxEntries: 10000,
  maxTotalSourceBytes: 16 * 1024 * 1024, maxSourceLines: 100000,
  maxRoutes: 10000, maxDiagnostics: 10000, maxReportBytes: 4 * 1024 * 1024, concurrency: 4, timeoutMs: 30000,
});

export const STORY_SEARCH_LIMITS = Object.freeze({ maxQueryLength: 256, defaultPageSize: 50, maxPageSize: 100, excerptLength: 320 });
const physicalNewline = /\r\n|\r|\n/;

function makeSearchRow(snapshot, line, lineText, firstColumn) {
  const width = STORY_SEARCH_LIMITS.excerptLength;
  let start = Math.max(0, Math.min(firstColumn - 48, lineText.length - width));
  let end = Math.min(lineText.length, start + width);
  // Cropping between UTF-16 surrogate halves would display a broken character.
  if (/[\uDC00-\uDFFF]/.test(lineText.charAt(start))) start++;
  if (/[\uDC00-\uDFFF]/.test(lineText.charAt(end))) end--;
  return { path: snapshot.path, revision: snapshot.revision, line, column: firstColumn + 1, matchCount: 0,
    lineLength: lineText.length, excerpt: lineText.slice(start, end), excerptStart: start, ranges: [] };
}

export function createStoryInspector({ request, checkedSnapshot, validLiteralSegment, existingGame, target, fail, AuthorToolError, loadNative, sha256 }) {
  const limits = STORY_INSPECTION_LIMITS;
  const plainSegment = value => validLiteralSegment(value) && !value.includes('%');
  const checkBudget = context => {
    if (context.signal.aborted) throw context.signal.reason;
  };
  async function bounded(work, { signal } = {}) {
    const controller = new AbortController();
    let timer, abort;
    const cancelled = new Promise((_, reject) => {
      abort = () => { const error = signal.reason ?? new AuthorToolError('INSPECTION_CANCELLED', '作品读取已取消。'); controller.abort(error); reject(error); };
      if (signal?.aborted) abort(); else signal?.addEventListener('abort', abort, { once: true });
    });
    const deadline = new Promise((_, reject) => {
      timer = setTimeout(() => {
        const error = new AuthorToolError('INSPECTION_TIMEOUT', '作品检查超过 30 秒，未写入任何源码；请缩小作品或稍后重试。');
        controller.abort(error); reject(error);
      }, limits.timeoutMs);
    });
    try { return await Promise.race([work({ signal: controller.signal }), deadline, cancelled]); }
    finally { clearTimeout(timer); signal?.removeEventListener('abort', abort); controller.abort(new AuthorToolError('INSPECTION_FINISHED', '检查已结束。')); }
  }
  async function batchMap(items, worker, context) {
    const values = [];
    for (let index = 0; index < items.length; index += limits.concurrency) {
      checkBudget(context);
      values.push(...await Promise.all(items.slice(index, index + limits.concurrency).map(worker)));
    }
    return values;
  }
  async function catalog(client, gameName, context) {
    const queue = [[]], scenes = [], folded = new Set();
    let directories = 0, entries = 0;
    while (queue.length) {
      checkBudget(context);
      const batch = queue.splice(0, limits.concurrency);
      directories += batch.length;
      if (directories > limits.maxDirectories) fail('INSPECTION_LIMIT', '场景目录超过 256 个。');
      const responses = await Promise.all(batch.map(async segments => {
        const route = 'readGameAssets/' + [gameName, 'game', 'scene', ...segments].map(encodeURIComponent).join('/');
        const value = await request(client, route, undefined, context);
        if (!value || typeof value !== 'object' || !Array.isArray(value.dirInfo)) fail('INVALID_SERVER_RESPONSE', '场景目录响应格式无效。');
        return { segments, values: value.dirInfo };
      }));
      for (const { segments, values } of responses) {
        entries += values.length;
        if (entries > limits.maxEntries) fail('INSPECTION_LIMIT', '场景目录条目超过 10000 个。');
        for (const item of values) {
          if (!item || typeof item !== 'object' || !validLiteralSegment(item.name) || typeof item.isDir !== 'boolean') fail('INVALID_SERVER_RESPONSE', '场景目录包含无效文件名或条目。');
          const parts = [...segments, item.name], relativePath = parts.join('/');
          const key = relativePath.toLowerCase();
          if (folded.has(key)) fail('INVALID_SERVER_RESPONSE', '场景目录含重复或大小写冲突的条目。');
          folded.add(key);
          // The native file server does not serve dotfiles; do not offer them as scenes.
          if (item.name.startsWith('.')) continue;
          if (item.isDir) {
            if (parts.length > limits.maxDepth) fail('INSPECTION_LIMIT', '场景目录层级超过 16 层。');
            queue.push(parts);
          } else if (item.name.endsWith('.txt')) {
            const path = `game/scene/${relativePath}`;
            target({ gameName, path });
            scenes.push({ path, relativePath, name: item.name });
            if (scenes.length > limits.maxScenes) fail('INSPECTION_LIMIT', '场景数量超过 512 个。');
          }
        }
      }
    }
    return scenes.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  }
  function listScenes(client, { gameName } = {}, options = {}) {
    existingGame(gameName);
    return bounded(async context => ({ schemaVersion: 1, gameName, scenes: await catalog(client, gameName, context),
      coverage: 'recursive-saved-scene-catalog', executed: false }), options);
  }
  async function readSavedScenes(client, gameName, context) {
    const files = await catalog(client, gameName, context);
    let workspaceId = null, bytes = 0, sourceLines = 0;
    const snapshots = await batchMap(files, async file => {
      const value = checkedSnapshot(await request(client, 'textSnapshot', { gameName, path: file.path }, context));
      if (workspaceId === null) workspaceId = value.workspaceId;
      if (workspaceId !== value.workspaceId) fail('WORKSPACE_CHANGED', '读取期间作品工作区发生变化，请重新检查。');
      bytes += Buffer.byteLength(value.text, 'utf8'); sourceLines += value.text.split(physicalNewline).length;
      if (bytes > limits.maxTotalSourceBytes || sourceLines > limits.maxSourceLines) fail('INSPECTION_LIMIT', '作品源码超过 16 MiB 或 100000 行检查上限。');
      return { ...file, ...value };
    }, context);
    return { files, snapshots, workspaceId };
  }

  // Terre provides per-file reads. Verify the catalog and the observed revisions
  // again before exposing any multi-file inspection or search results.
  async function recheckSavedScenes(client, gameName, { files, snapshots, workspaceId }, context) {
    const afterFiles = await catalog(client, gameName, context);
    if (JSON.stringify(afterFiles) !== JSON.stringify(files)) fail('SCENE_CATALOG_CHANGED', '读取期间场景目录发生变化，请重新检查。');
    await batchMap(snapshots, async snapshot => {
      const current = checkedSnapshot(await request(client, 'textSnapshot', { gameName, path: snapshot.path }, context));
      if (current.workspaceId !== workspaceId) fail('WORKSPACE_CHANGED', '复核时工作区已变化，请重新检查。');
      if (current.revision !== snapshot.revision) fail('SCENE_CHANGED', '读取期间场景源码发生变化，请重新检查。', { path: snapshot.path });
    }, context);
    checkBudget(context);
  }

  function withSavedScenes(client, gameName, read, options = {}) {
    existingGame(gameName);
    return bounded(async context => {
      const sources = await readSavedScenes(client, gameName, context);
      const result = await read(sources);
      await recheckSavedScenes(client, gameName, sources, context);
      return result;
    }, options);
  }

  function searchStory(client, { gameName, query, caseSensitive = false, offset = 0, limit = STORY_SEARCH_LIMITS.defaultPageSize, expectedSearchRevision } = {}, options = {}) {
    existingGame(gameName);
    if (typeof query !== 'string' || !query.length || query.length > STORY_SEARCH_LIMITS.maxQueryLength || /[\r\n]/.test(query)) {
      fail('INVALID_ARGUMENT', '请输入 1–256 个 UTF-16 单元的单行查找文字。');
    }
    if (typeof caseSensitive !== 'boolean' || !Number.isSafeInteger(offset) || offset < 0
      || !Number.isInteger(limit) || limit < 1 || limit > STORY_SEARCH_LIMITS.maxPageSize) {
      fail('INVALID_ARGUMENT', '大小写选项须为布尔值，offset 须为非负整数，limit 须为 1–100 的整数。');
    }
    if (expectedSearchRevision !== undefined && (typeof expectedSearchRevision !== 'string' || !/^[a-f0-9]{64}$/.test(expectedSearchRevision))) {
      fail('INVALID_ARGUMENT', '查找版本须为上一页返回的 searchRevision。');
    }
    const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), caseSensitive ? 'gu' : 'giu');
    return bounded(async context => {
      const sources = await readSavedScenes(client, gameName, context);
      const searchRevision = sha256(JSON.stringify([gameName, sources.workspaceId, query, caseSensitive,
        sources.snapshots.map(({ path, revision }) => [path, revision])]));
      if (expectedSearchRevision !== undefined && expectedSearchRevision !== searchRevision) {
        fail('SEARCH_CHANGED', '作品或查找条件已变化，请重新查找。');
      }
      const matches = [];
      let totalLines = 0, totalMatches = 0;
      for (const snapshot of sources.snapshots) {
        checkBudget(context);
        // Monaco hides the encoding signature and line terminators.
        const lines = snapshot.text.replace(/^\uFEFF/, '').split(physicalNewline);
        for (const [index, line] of lines.entries()) {
          let match = pattern.exec(line);
          if (!match) continue;
          const row = totalLines >= offset && matches.length < limit ? makeSearchRow(snapshot, index + 1, line, match.index) : null;
          totalLines++;
          let count = 0;
          do {
            count++;
            if (row) {
              const start = match.index - row.excerptStart;
              if (start < row.excerpt.length) row.ranges.push({ start, end: Math.min(start + match[0].length, row.excerpt.length) });
            }
            match = pattern.exec(line);
          } while (match);
          totalMatches += count;
          if (row) { row.matchCount = count; matches.push(row); }
        }
      }
      await recheckSavedScenes(client, gameName, sources, context);
      return { schemaVersion: 1, workspaceId: sources.workspaceId, gameName, query, caseSensitive, searchRevision, totalLines, totalMatches,
        scannedScenes: sources.snapshots.length, offset, limit, matches };
    }, options);
  }

  function inspectStory(client, { gameName, entryPath = 'game/scene/start.txt' } = {}) {
    existingGame(gameName); target({ gameName, path: entryPath });
    return bounded(async context => {
      const native = await loadNative(); checkBudget(context);
      const sources = await readSavedScenes(client, gameName, context);
      const { files, snapshots, workspaceId } = sources;
      const fileSet = new Set(files.map(file => file.path));
      const diagnostics = [], routes = [], scenes = [];
      const addDiagnostic = (severity, code, message, path, line = 1) => {
        if (diagnostics.length >= limits.maxDiagnostics) fail('INSPECTION_LIMIT', '诊断条目超过 10000 个。');
        diagnostics.push({ severity, code, message, path, line });
      };
      if (!fileSet.has(entryPath)) addDiagnostic('error', 'ENTRY_SCENE_MISSING', '指定入口场景不存在。', entryPath);
      for (const snapshot of snapshots) {
        checkBudget(context);
        const analysis = native.analyzeScene(snapshot.text);
        const sentences = native.parseNative(snapshot.text).filter(item => !item.isLineBreakHolder && item.commandRaw !== 'comment');
        for (const issue of analysis.diagnostics) addDiagnostic(issue.severity, issue.code, issue.message, snapshot.path, issue.range.start.line);
        for (const block of analysis.blocks.filter(item => item.kind === 'advanced')) {
          if (!analysis.diagnostics.some(issue => issue.severity === 'warning' && issue.range.start.line <= block.endLine && issue.range.end.line >= block.startLine)) {
            addDiagnostic('warning', 'UNKNOWN_COMMAND', '未登记的高级源码已保留；本检查无法确定它是否改变路线。', snapshot.path, block.startLine);
          }
        }
        const labels = new Map(); let dynamicLabels = false;
        const scene = { path: snapshot.path, relativePath: snapshot.relativePath, name: snapshot.name, revision: snapshot.revision,
          lineCount: snapshot.text.split('\n').length, statementCount: analysis.blocks.filter(item => ['command', 'dialogue', 'advanced'].includes(item.kind)).length,
          dialogueCount: analysis.blocks.filter(item => item.kind === 'dialogue').length,
          choiceCount: sentences.filter(item => item.commandRaw === 'choose').length, labelCount: 0, labels: [] };
        for (const sentence of sentences.filter(item => item.commandRaw === 'label')) {
          const name = sentence.content, line = sentence.startLine + 1;
          scene.labelCount++; scene.labels.push({ name, line });
          if (/[{}]/.test(name)) { dynamicLabels = true; addDiagnostic('warning', 'DYNAMIC_LABEL', '标签由变量生成，无法静态确定目标。', snapshot.path, line); }
          else if (!name) addDiagnostic('error', 'EMPTY_LABEL', '标签名称为空。', snapshot.path, line);
          else {
            const occurrences = labels.get(name) ?? []; occurrences.push(line); labels.set(name, occurrences);
            if (occurrences.length > 1) addDiagnostic('error', 'DUPLICATE_LABEL', `标签重复：${name}。原生跳转可能选中较早的同名标签。`, snapshot.path, line);
          }
        }
        scenes.push(scene);
        const addRoute = (sentence, destination, extra = {}, forcedInvalid = false) => {
          if (routes.length >= limits.maxRoutes) fail('INSPECTION_LIMIT', '路线引用超过 10000 条。');
          const line = sentence.startLine + 1, kind = sentence.commandRaw;
          const route = { sourcePath: snapshot.path, line, kind, ...extra, rawTarget: destination ?? '', resolution: 'resolved' };
          routes.push(route);
          const condition = sentence.args.find(arg => arg.key === 'when');
          if (condition !== undefined) route.condition = [extra.condition, `-when=${String(condition.value)}`].filter(Boolean).join(' ');
          if (route.condition) addDiagnostic('warning', 'CONDITION_NOT_EVALUATED', '条件仅展示原文，检查未计算条件真假或证明路线可达。', snapshot.path, line);
          if (forcedInvalid || typeof destination !== 'string' || !destination || destination !== destination.trim()) {
            route.resolution = 'invalid'; addDiagnostic('error', 'INVALID_ROUTE_TARGET', '路线目标为空、含边缘空白或无法按原生分隔符确定。', snapshot.path, line); return;
          }
          if (/[{}]/.test(destination)) {
            route.resolution = 'dynamic'; addDiagnostic('warning', 'DYNAMIC_ROUTE_TARGET', '目标包含运行时变量，未猜测目标或执行脚本。', snapshot.path, line); return;
          }
          const isScene = kind === 'callScene' || kind === 'changeScene' || (kind === 'choose' && /(?<!\\)\./.test(destination));
          if (!isScene) {
            route.targetLabel = destination;
            const matches = labels.get(destination) ?? [];
            if (matches.length > 1) { route.resolution = 'ambiguous'; addDiagnostic('error', 'AMBIGUOUS_LABEL_TARGET', `目标标签重复：${destination}。`, snapshot.path, line); }
            else if (!matches.length) {
              route.resolution = dynamicLabels ? 'unknown' : 'missing';
              addDiagnostic(dynamicLabels ? 'warning' : 'error', dynamicLabels ? 'LABEL_TARGET_UNCERTAIN' : 'LABEL_TARGET_MISSING', dynamicLabels ? `未找到静态标签 ${destination}，但场景含动态标签，结果未确定。` : `找不到本场景标签：${destination}。`, snapshot.path, line);
            } else route.targetLine = matches[0];
            return;
          }
          if (/https?:\/\//i.test(destination)) {
            route.resolution = 'unknown'; addDiagnostic('warning', 'EXTERNAL_SCENE_TARGET', '外部场景链接未请求，无法在当前作品目录验证。', snapshot.path, line); return;
          }
          // WebGAL resolves every scene URL from game/scene, including calls from nested scenes.
          const relativePath = posix.normalize(destination);
          if (!destination.endsWith('.txt') || relativePath.startsWith('../') || /[?#]/.test(destination) ||
              destination.split('/').some(part => part !== '.' && part !== '..' && (!plainSegment(part) || part.startsWith('.')))) {
            route.resolution = 'invalid'; addDiagnostic('error', 'INVALID_SCENE_TARGET', '目标必须是场景目录内可检查的本地 .txt 路径。', snapshot.path, line); return;
          }
          route.targetPath = `game/scene/${relativePath}`;
          if (!fileSet.has(route.targetPath)) { route.resolution = 'missing'; addDiagnostic('error', 'SCENE_TARGET_MISSING', `找不到场景文件：${relativePath}。`, snapshot.path, line); }
          else route.targetLine = 1;
        };
        for (const sentence of sentences) {
          if (['callScene', 'changeScene', 'jumpLabel'].includes(sentence.commandRaw)) addRoute(sentence, sentence.content);
          else if (sentence.commandRaw === 'choose') {
            // Interpret the production parser's content with the locked runtime's
            // ChooseOption delimiters. This is reference extraction, never evaluation.
            for (const option of sentence.content.split(/(?<!\\)\|/)) {
              const arrows = option.trim().split('->');
              const main = arrows.length > 1 ? arrows[1] : arrows[0];
              const parts = main.split(/(?<!\\):/);
              const extra = { label: parts[0], ...(arrows.length > 1 ? { condition: arrows[0] } : {}) };
              if (arrows.length > 2) addDiagnostic('warning', 'CHOICE_SUFFIX_IGNORED', '选项含多个箭头；原生运行时仅使用第一个箭头后的片段，其余后缀被忽略。', snapshot.path, sentence.startLine + 1);
              if (arrows.length > 1 && !/\(.*\)|\[.*\]/.test(arrows[0])) addDiagnostic('warning', 'CHOICE_CONDITION_IGNORED', '箭头前没有原生可识别的隐藏或禁用条件，运行时会忽略该前缀。', snapshot.path, sentence.startLine + 1);
              addRoute(sentence, parts[1], extra, parts.length < 2);
            }
          }
        }
      }
      await recheckSavedScenes(client, gameName, sources, context);
      const report = { schemaVersion: 1, gameName, entryPath, workspaceId, scenes, routes, diagnostics,
        summary: { sceneCount: scenes.length, routeCount: routes.length, dialogueCount: scenes.reduce((sum, scene) => sum + scene.dialogueCount, 0), errorCount: diagnostics.filter(item => item.severity === 'error').length, warningCount: diagnostics.filter(item => item.severity === 'warning').length },
        executed: false, coverage: 'static-saved-source-references', consistency: 'rechecked-snapshots-and-catalog-not-atomic' };
      if (Buffer.byteLength(JSON.stringify(report), 'utf8') > limits.maxReportBytes) fail('INSPECTION_LIMIT', '检查报告超过 4 MiB，请拆分过大的场景。');
      return report;
    });
  }
  return { listScenes, inspectStory, searchStory, withSavedScenes };
}

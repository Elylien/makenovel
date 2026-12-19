'use strict';

const RouteCases = (() => {
  const maxCases = 64;
  const maxRecordLength = 256 * 1024;
  const maxPoints = 32;
  const scopes = { variables: '剧情变量', globals: '全局变量', locals: '局部变量' };
  const isWorkspace = id => typeof id === 'string' && /^[a-f0-9]{64}$/.test(id);
  const isMap = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const isScene = path => typeof path === 'string' && path.startsWith('game/scene/') && path.endsWith('.txt');
  const isScalar = value => typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value);
  const variableMap = values => isMap(values) && Object.values(values).every(isScalar);
  const ordered = values => Object.fromEntries(Object.keys(values).sort().map(key => [key, values[key]]));
  const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const statuses = { completed: '剧情结束', 'completed-with-omissions': '剧情结束（已省略演出）', 'choice-required': '等待选择',
    blocked: '执行受阻', 'limit-reached': '达到步数上限' };
  const reasons = { end: '执行结束指令', 'scene-exhausted': '场景自然结束', 'choice-required': '等待下一次选择',
    'invalid-choice': '选择不存在或已禁用', 'no-visible-choice': '当前条件下没有可见选项', 'all-choices-disabled': '当前可见选项全部被禁用',
    'missing-scene': '场景缺失', 'missing-label': '标签缺失', 'unknown-statement': '遇到未知语句',
    'unsupported-presentation': '遇到演出指令', 'unsupported-command': '遇到未支持的指令', 'runtime-error': '执行出错', 'step-limit': '超过步数上限' };

  function validInput(input) {
    return isMap(input) && typeof input.gameName === 'string' && isScene(input.entryPath)
      && variableMap(input.initialVariables) && variableMap(input.initialGlobals)
      && Array.isArray(input.choices) && input.choices.every(index => Number.isSafeInteger(index) && index > 0)
      && Number.isInteger(input.maxSteps) && input.maxSteps >= 1 && input.maxSteps <= 1000
      && Number.isInteger(input.seed) && input.seed >= 0 && input.seed <= 0xffffffff
      && ['stop', 'record-and-skip'].includes(input.presentation);
  }

  // run-story returns its fully normalized input. Preserve the exact replay plan.
  function copyInput(input) {
    return { gameName: input.gameName, entryPath: input.entryPath, initialVariables: ordered(input.initialVariables),
      initialGlobals: ordered(input.initialGlobals), choices: [...input.choices], maxSteps: input.maxSteps,
      presentation: input.presentation, seed: input.seed };
  }

  const validLocation = value => isMap(value) && isScene(value.path) && (value.nodeId === null || typeof value.nodeId === 'string');
  const location = value => ({ path: value.path, nodeId: value.nodeId ?? null });
  const validOption = option => isMap(option) && Number.isSafeInteger(option.index) && option.index > 0
    && typeof option.text === 'string' && typeof option.enabled === 'boolean';
  const validCaller = frame => isMap(frame) && isScene(frame.path) && variableMap(frame.locals)
    && (frame.writeReturnTo === null || typeof frame.writeReturnTo === 'string');
  const positive = n => Number.isSafeInteger(n) && n > 0;
  function validPoint(point) {
    return isMap(point) && isScene(point.path) && isWorkspace(point.revision) && positive(point.line) &&
      positive(point.visit) && positive(point.step) && Number.isSafeInteger(point.depth) && point.depth >= 0 &&
      (point.context === '' || isWorkspace(point.context)) && typeof point.label === 'string' &&
      (!Object.hasOwn(point, 'duplicate') || typeof point.duplicate === 'boolean') &&
      typeof point.visual === 'string' && point.visual.length <= 160 &&
      Array.isArray(point.variables) && point.variables.every(v => isMap(v) && Object.hasOwn(scopes, v.scope)
        && typeof v.name === 'string' && isScalar(v.value)) &&
      (point.kind === 'scene' ? point.anchor === null :
        point.kind === 'dialogue' && typeof point.anchor === 'string' && /^(id:.+|raw:[a-f0-9]{64})$/.test(point.anchor) &&
        (!Object.hasOwn(point, 'text') || typeof point.text === 'string') &&
        (!Object.hasOwn(point, 'speaker') || typeof point.speaker === 'string'));
  }
  function validExpected(expected) {
    if (!isMap(expected) || !isWorkspace(expected.workspaceId) || typeof expected.gameName !== 'string' || !isScene(expected.path)
      || (Object.hasOwn(expected, 'checkpoints') && !(Array.isArray(expected.checkpoints) &&
        expected.checkpoints.length <= maxPoints && expected.checkpoints.every(validPoint)))
      || !Array.isArray(expected.visitedScenes) || !expected.visitedScenes.every(isScene)
      || !Array.isArray(expected.choices) || !expected.choices.every(choice => validLocation(choice) && Number.isSafeInteger(choice.index)
        && choice.index > 0 && typeof choice.text === 'string')
      || !variableMap(expected.variables) || !variableMap(expected.globals)
      || (Object.hasOwn(expected, 'locals') && !variableMap(expected.locals))
      || (Object.hasOwn(expected, 'callerFrames') && !(Array.isArray(expected.callerFrames) && expected.callerFrames.every(validCaller)))) return false;
    if (expected.lastDialogue !== null && (!validLocation(expected.lastDialogue) || typeof expected.lastDialogue.text !== 'string'
      || typeof expected.lastDialogue.speaker !== 'string')) return false;
    if (expected.status === 'choice-required') return expected.reason === 'choice-required' && validLocation(expected.pending)
      && Array.isArray(expected.pending.options) && expected.pending.options.length > 0 && expected.pending.options.every(validOption);
    return ['completed', 'completed-with-omissions'].includes(expected.status)
      && ['end', 'scene-exhausted'].includes(expected.reason) && expected.pending === null;
  }

  function observe(report) {
    if (report?.executed !== true || !validInput(report.input) || report.input.gameName !== report.gameName
      || !Array.isArray(report.choices) || !Array.isArray(report.dialogues) || !isMap(report.finalState)) {
      throw new Error('路线执行记录不完整，无法建立预期。');
    }
    const choices = [];
    for (const choice of report.choices) {
      if (choice.selectedIndex === null) continue; // The kernel also records the pending choice in this list.
      const selected = choice.options.find(option => option.index === choice.selectedIndex);
      if (!selected?.enabled) throw new Error('路线记录中的选择无效。');
      choices.push({ ...location(choice), index: selected.index, text: selected.text });
    }
    const last = report.dialogues.at(-1);
    const pending = report.pendingChoice;
    if (pending && !pending.options.some(option => option.enabled)) throw new Error('当前分支没有可选项，无法建立预期。');
    const visitedScenes = [];
    for (const step of report.trace ?? []) {
      if (step.path !== visitedScenes.at(-1)) visitedScenes.push(step.path);
    }
    const expected = { workspaceId: report.workspaceId, gameName: report.gameName, status: report.status, reason: report.reason,
      path: report.finalState.path, visitedScenes, choices, lastDialogue: last ? { ...location(last), speaker: last.speaker, text: last.text } : null,
      pending: pending ? { ...location(pending), options: pending.options.map(({ index, text, enabled }) => ({ index, text, enabled })) } : null,
      variables: report.finalState.variables, globals: report.finalState.globals, locals: report.finalState.locals, callerFrames: report.finalState.callerFrames };
    if (!validExpected(expected)) throw new Error('仅能将已结束或已到达选择的有效路线保存为用例。');
    return { ...expected, variables: ordered(expected.variables), globals: ordered(expected.globals), locals: ordered(expected.locals),
      callerFrames: expected.callerFrames.map(frame => ({ path: frame.path, writeReturnTo: frame.writeReturnTo, locals: ordered(frame.locals) })) };
  }

  function canSave(report) {
    try { observe(report); return true; } catch { return false; }
  }

  const relative = path => path.replace(/^game\/scene\//, '');
  const short = value => value.length > 100 ? value.slice(0, 99) + '…' : value;

  // Both runStory and inspectStory return the full catalog, rechecked after
  // reading. The first successful replay pins a batch to one such version.
  function sourceKey(report) {
    const files = report?.sources ?? report?.scenes;
    if (!isWorkspace(report?.workspaceId) || !report.gameName || !Array.isArray(files) || !files.length ||
      files.some(file => !isScene(file?.path) || !isWorkspace(file.revision)) ||
      new Set(files.map(file => file.path)).size !== files.length) {
      throw new Error('无法确认整部作品的源码版本，请重新试走。');
    }
    return JSON.stringify([report.workspaceId, report.gameName,
      files.map(file => [file.path, file.revision]).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)]);
  }

  function moments(report) {
    const trace = report?.checkpointTrace;
    if (trace?.version !== 1) return [];
    const dialogue = new Map(report.dialogues.map(d => [d.step, d]));
    const revisions = new Map(report.sources.map(file => [file.path, file.revision]));
    return trace.events.map((event, index) => {
      const line = event.kind === 'dialogue' ? dialogue.get(event.step) : null;
      const label = line ? short((line.speaker ? line.speaker + '：' : '') + line.text) : '进入场景';
      return { ...event, index, revision: revisions.get(event.path), label,
        text: line?.text, speaker: line?.speaker, values: trace.states[event.state] };
    });
  }
  const pointName = point => relative(point.path) + ' 第 ' + point.line + ' 行 · 第 ' + point.visit + ' 次' +
    (point.depth ? ' · 调用 ' + point.depth + ' 层' : '');
  const displayValue = value => value === undefined ? '未设置' : JSON.stringify(value);

  function capture(report, selected) {
    if (!Array.isArray(selected) || selected.length > maxPoints) throw new Error('一条用例最多设置 32 个检查点。');
    if (!selected.length) return [];
    sourceKey(report);
    const events = moments(report);
    const indices = new Set();
    return [...selected].sort((a, b) => a.index - b.index).map(selection => {
      const event = events[selection.index];
      if (!event || indices.has(event.index)) throw new Error('检查位置重复或已失效，请重新选择。');
      indices.add(event.index);
      const { kind, step, path, line, visit, anchor, context, depth, revision, label } = event;
      if (kind === 'dialogue' && (!anchor || (anchor.startsWith('id:') && report.checkpointTrace.anchors[path]?.[anchor] === -1))) {
        throw new Error('节点身份重复或索引超出限制，请先核对源码。');
      }
      const variables = (selection.variables ?? []).map(({ scope, name }) => {
        const values = event.values?.[scope];
        if (!Object.hasOwn(scopes, scope) || !values || !Object.hasOwn(values, name) || !isScalar(values[name])) {
          throw new Error('检查点的变量已不可用，请重新选择。');
        }
        return { scope, name, value: values[name] };
      });
      const point = { kind, step, path, line, visit, anchor, context, depth, revision, label, variables,
        visual: selection.visual?.trim() ?? '' };
      if (kind === 'dialogue') {
        if (report.checkpointTrace.anchors[path]?.[anchor] === -1) point.duplicate = true;
        if (selection.text) point.text = event.text;
        if (selection.speaker) point.speaker = event.speaker;
      }
      if (!validPoint(point)) throw new Error('检查点记录不完整，画面复核说明最多 160 个字符。');
      return point;
    });
  }

  function matchPoint(point, report, events) {
    const source = report.sources?.find(file => file.path === point.path);
    if (!source) return { issue: '找不到原场景' };
    const candidates = events.filter(event => event.kind === point.kind && event.path === point.path);
    let line;
    if (point.kind === 'dialogue') {
      const anchors = report.checkpointTrace.anchors[point.path];
      if (!anchors) return { issue: '源码索引超出限制，无法确认节点' };
      line = anchors[point.anchor];
      if (point.duplicate && line && source.revision !== point.revision) {
        return { issue: '原稿有多个候选，改稿后请重新绑定' };
      }
      if (line === -1) {
        if (source.revision !== point.revision || point.anchor.startsWith('id:')) return { issue: '有多个候选，请重新绑定' };
        // An unmarked, repeated line is unambiguous only on the exact source
        // the author chose. A changed revision must not borrow the old line.
        line = point.line;
      }
      if (!line) {
        const near = candidates.find(event => event.line === point.line);
        return { issue: '找不到原对白，请重新绑定' + (near ? '。原行现为「' + near.label + '」' : ''), line: near?.line };
      }
    }
    const actual = candidates.find(event => event.visit === point.visit && (!line || event.line === line));
    if (!actual) return { issue: '本次未到达', line };
    if (actual.context !== point.context || actual.depth !== point.depth) return { issue: '调用来源改变，请重新绑定', line: actual.line };
    return { actual, line: actual.line };
  }

  function inspectPoints(expected, report) {
    const points = expected.checkpoints ?? [];
    const checks = [];
    if (!points.length) return checks;
    const events = moments(report);
    let previous = -1;
    for (const [index, point] of points.entries()) {
      const { actual, issue, line } = events.length ? matchPoint(point, report, events) : { issue: '没有可核对的检查点记录' };
      const messages = [];
      let change;
      const label = '检查点 ' + (index + 1) + ' · ' + pointName(actual || point);
      if (issue) messages.push(label + '：预期「' + point.label + '」，实际' + issue + '。');
      if (actual) {
        if (previous >= actual.index) messages.push(label + '：预期在上一个检查点之后，实际先到达。');
        previous = actual.index;
        const compareField = (field, before, after) => {
          if (before === after) return;
          const left = displayValue(before), right = displayValue(after);
          if (!messages.length) change = { label: label + ' · ' + field, before: left, after: right };
          messages.push(label + ' · ' + difference(field, left, right));
        };
        if (Object.hasOwn(point, 'text')) compareField('对白', point.text, actual.text);
        if (Object.hasOwn(point, 'speaker')) compareField('说话人', point.speaker, actual.speaker);
        if (!actual.values && point.variables.length) {
          messages.push(label + '：没有可用变量快照，无法核对这里的变量。');
        } else for (const { scope, name, value } of point.variables) {
          const values = actual.values[scope];
          compareField(scopes[scope] + ' ' + name, value, values && Object.hasOwn(values, name) ? values[name] : undefined);
        }
      }
      checks.push({ point, actual, messages, change, location: line ? { path: point.path, line } : null });
    }
    return checks;
  }

  function difference(label, previous, next) {
    let firstChange = 0;
    while (firstChange < previous.length && previous[firstChange] === next[firstChange]) firstChange++;
    const start = firstChange > 75 ? firstChange - 30 : 0;
    const excerpt = text => (start ? '…' : '') + short(text.slice(start));
    return label + '：预期「' + excerpt(previous) + '」，实际「' + excerpt(next) + '」。';
  }
  function describe(expected) {
    const last = expected.lastDialogue;
    const detail = expected.pending ? expected.pending.options.length + ' 个待选项' : last ? '「' + short(last.text) + '」' : '无对白';
    return statuses[expected.status] + ' · ' + relative(expected.path) + ' · ' + expected.choices.length + ' 次选择 · ' + detail;
  }

  function compare(expected, report, pointChecks) {
    if (expected.workspaceId !== report?.workspaceId || expected.gameName !== report?.gameName) return ['执行记录来自不同的资料库或作品。'];
    const differences = (pointChecks ?? inspectPoints(expected, report)).flatMap(check => check.messages);
    if (!['completed', 'completed-with-omissions', 'choice-required'].includes(report.status)) {
      return ['复跑未到达预期终点：' + (statuses[report.status] ?? report.status ?? '未知状态') + '（' + (reasons[report.reason] ?? report.reason ?? '未知原因') + '）。', ...differences.slice(0, 19)];
    }
    let actual;
    try { actual = observe(report); } catch (error) { return ['复跑记录无效：' + error.message]; }
    let count = differences.length;
    differences.length = Math.min(count, 20);
    const check = (label, before, after, format = String) => {
      if (equal(before, after)) return;
      count++;
      if (differences.length >= 20) return;
      differences.push(difference(label, format(before), format(after)));
    };
    const place = value => relative(value.path) + (value.nodeId ? ' [' + value.nodeId + ']' : '');
    const formatChoice = value => value ? place(value) + ' #' + value.index + '「' + value.text + '」' : '无';
    const formatDialogue = value => value ? place(value) + ' ' + (value.speaker ? value.speaker + '：' : '') + value.text : '无对白';
    const formatOption = value => value ? value.index + '. ' + value.text + (value.enabled ? '（可选）' : '（禁用）') : '无';
    check('执行状态', expected.status, actual.status, key => statuses[key]);
    check('停止原因', expected.reason, actual.reason, key => reasons[key]);
    check('终点场景', expected.path, actual.path, relative);
    for (let i = 0; i < Math.max(expected.visitedScenes.length, actual.visitedScenes.length); i++) {
      if (expected.visitedScenes[i] !== actual.visitedScenes[i]) {
        check('首个不同的途经场景（第 ' + (i + 1) + ' 站）', expected.visitedScenes[i], actual.visitedScenes[i], path => path ? relative(path) : '无');
        break;
      }
    }
    for (let i = 0; i < Math.max(expected.choices.length, actual.choices.length); i++) {
      check('第 ' + (i + 1) + ' 次选择', expected.choices[i], actual.choices[i], formatChoice);
    }
    check('最后对白', expected.lastDialogue, actual.lastDialogue, formatDialogue);
    check('待选位置', expected.pending && location(expected.pending), actual.pending && location(actual.pending), value => value ? place(value) : '无');
    const oldOptions = expected.pending?.options ?? [], newOptions = actual.pending?.options ?? [];
    for (let i = 0; i < Math.max(oldOptions.length, newOptions.length); i++) {
      check('待选项 ' + (i + 1), oldOptions[i], newOptions[i], formatOption);
    }
    function compareVariables(label, previous, next) {
      for (const name of [...new Set([...Object.keys(previous), ...Object.keys(next)])].sort()) {
        check(label + ' ' + name, Object.hasOwn(previous, name) ? previous[name] : undefined,
          Object.hasOwn(next, name) ? next[name] : undefined, value => value === undefined ? '未设置' : JSON.stringify(value));
      }
    }
    for (const [key, label] of [['variables', '剧情变量'], ['globals', '全局变量'], ['locals', '局部变量']]) {
      if (Object.hasOwn(expected, key)) compareVariables(label, expected[key], actual[key]);
    }
    if (expected.callerFrames) {
      const before = expected.callerFrames, after = actual.callerFrames;
      check('调用层数', before.length, after.length);
      for (let i = 0; i < Math.min(before.length, after.length); i++) {
        const label = '第 ' + (i + 1) + ' 层调用场景';
        check(label, before[i].path, after[i].path, relative);
        if (before[i].path !== after[i].path) continue;
        const caller = label + ' ' + relative(before[i].path);
        check(caller + ' 的返回变量', before[i].writeReturnTo, after[i].writeReturnTo, value => value ?? '无');
        compareVariables(caller + ' 的局部变量', before[i].locals, after[i].locals);
      }
    }
    if (count > differences.length) differences.push('另有 ' + (count - differences.length) + ' 项差异。');
    return differences;
  }

  function create(storage, workspaceId, gameName) {
    if (!isWorkspace(workspaceId) || typeof gameName !== 'string' || !gameName) throw new Error('请先读取作品，确认资料库身份。');
    const prefix = 'makenovel.route-cases.v1:' + JSON.stringify([workspaceId, gameName]) + ':';
    const keyFor = name => prefix + name;
    const observed = new Map();
    const checkedName = value => {
      const name = typeof value === 'string' ? value.trim().normalize('NFC') : '';
      if (!name || name.length > 80 || /[\r\n]/.test(name)) throw new Error('用例名称须为 1–80 个字符的单行文字。');
      return name;
    };

    function readRecords() {
      const records = [];
      try {
        for (let i = 0; i < storage.length; i++) {
          const key = storage.key(i);
          if (key?.startsWith(prefix)) {
            const raw = storage.getItem(key);
            if (raw === null) continue;
            const record = JSON.parse(raw);
            const item = record?.item;
            if (record?.version !== 1 || !item || typeof item.id !== 'string' || !item.id || key !== keyFor(checkedName(item.name))
              || !validInput(item.input) || item.input.gameName !== gameName || !validExpected(item.expected)
              || item.expected.workspaceId !== workspaceId || item.expected.gameName !== gameName) throw new Error('记录格式不符');
            records.push({ key, raw, item });
          }
        }
      } catch (error) { throw new Error('读取本机路线用例失败：' + error.message); }
      return records;
    }

    function list() {
      const records = readRecords();
      observed.clear();
      for (const record of records) observed.set(record.item.id, record.raw);
      return records.map(record => record.item).sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
    }
    function findObserved(id) {
      const record = readRecords().find(entry => entry.item.id === id);
      if (!record || record.raw !== observed.get(id)) throw new Error('该用例已变更或删除，请刷新用例库后重试。');
      return record;
    }
    function unchanged(items) {
      return items.every(item => storage.getItem(keyFor(item.name)) === observed.get(item.id));
    }
    function recordFromReport(id, name, report) {
      if (report?.workspaceId !== workspaceId || report?.gameName !== gameName) throw new Error('运行记录属于其他资料库或作品。');
      const expected = observe(report);
      return { id, name, input: copyInput(report.input), expected };
    }
    function write(item) {
      const raw = JSON.stringify({ version: 1, item });
      if (raw.length > maxRecordLength) throw new Error('本条路线输入和预期超过 256 Ki 字符，请缩短用例。');
      try { storage.setItem(keyFor(item.name), raw); }
      catch (error) { throw new Error('保存本机路线用例失败：' + error.message); }
      observed.set(item.id, raw);
      return item;
    }
    function save(value, report, selected = []) {
      const name = checkedName(value);
      const records = readRecords();
      if (records.some(record => record.item.name === name)) throw new Error('已有同名用例，请换一个名称。');
      if (records.length >= maxCases) throw new Error('每部作品最多保存 64 条路线用例。');
      const id = globalThis.crypto.randomUUID();
      const item = recordFromReport(id, name, report);
      if (selected.length) item.expected.checkpoints = capture(report, selected);
      return write(item);
    }
    function sameRoute(id, report) {
      const record = findObserved(id);
      const item = recordFromReport(id, record.item.name, report);
      if (!equal(record.item.input, item.input)) throw new Error('运行输入已改变。请复跑原用例，或另存为新用例。');
      return { previous: record.item, item };
    }
    function update(id, report) {
      const { previous, item } = sameRoute(id, report);
      if (previous.expected.checkpoints) {
        if (inspectPoints(previous.expected, report).some(check => check.messages.length)) {
          throw new Error('检查点有差异。请先在「编辑检查点」中核对并重新绑定。');
        }
        item.expected.checkpoints = previous.expected.checkpoints;
      }
      return write(item);
    }
    function setPoints(id, report, selected) {
      const { previous } = sameRoute(id, report);
      const points = capture(report, selected);
      if (points.length) previous.expected.checkpoints = points;
      else delete previous.expected.checkpoints;
      // Do not adopt a changed ending, a newly introduced variable or any
      // other baseline simply because a checkpoint was added to an old case.
      return write(previous);
    }
    function remove(id) {
      const record = findObserved(id);
      try { storage.removeItem(record.key); }
      catch (error) { throw new Error('删除本机路线用例失败：' + error.message); }
      observed.delete(id);
      return true;
    }
    // Store a small, disposable verification receipt separately from the
    // author's expectations. No dialogue, initial state or run trace is copied.
    const checkKey = 'makenovel.route-checks.v1:' + JSON.stringify([workspaceId, gameName]);
    const sha = async raw => {
      const bytes = new TextEncoder().encode(raw);
      const hash = await globalThis.crypto.subtle.digest('SHA-256', bytes);
      return [...new Uint8Array(hash)].map(value => value.toString(16).padStart(2, '0')).join('');
    };
    function readChecks() {
      try {
        const list = JSON.parse(storage.getItem(checkKey));
        if (Array.isArray(list) && list.length <= maxCases && list.every(entry => entry &&
          typeof entry.id === 'string' && isWorkspace(entry.source) && isWorkspace(entry.caseHash)
          && ['pass', 'fail', 'diff'].includes(entry.category))) return list;
      } catch { /* Invalid receipts never make a route appear checked. */ }
      return [];
    }
    function forgetChecks(items) {
      const ids = new Set(items.map(item => item.id));
      const prior = readChecks(), left = prior.filter(entry => !ids.has(entry.id));
      if (prior.length !== left.length) {
        try { storage.setItem(checkKey, JSON.stringify(left)); }
        catch { storage.removeItem(checkKey); }
      }
    }
    async function recordChecks(reference, results) {
      if (!reference || reference.workspaceId !== workspaceId || reference.gameName !== gameName) return;
      const source = await sha(sourceKey(reference));
      const verified = [];
      for (const [item, outcome] of results) {
        const raw = observed.get(item.id);
        if (!raw || !['pass', 'fail', 'diff'].includes(outcome.category)) return;
        verified.push({ id: item.id, source, category: outcome.category, caseHash: await sha(raw) });
      }
      if (!unchanged([...results.keys()])) return;
      const ids = new Set(verified.map(item => item.id));
      const prior = readChecks().filter(item => !ids.has(item.id) && observed.has(item.id));
      storage.setItem(checkKey, JSON.stringify([...prior, ...verified]));
    }
    async function coverage(source) {
      const records = readRecords();
      const receipts = readChecks().filter(entry => entry.source === source);
      const summary = { total: records.length, pass: 0, diff: 0, fail: 0, pending: 0, visual: 0 };
      for (const { raw, item } of records) {
        const receipt = receipts.find(entry => entry.id === item.id);
        if (receipt && receipt.caseHash === await sha(raw)) {
          summary[receipt.category]++;
          if (item.expected.checkpoints?.some(point => point.visual)) summary.visual++;
        } else summary.pending++;
      }
      return summary;
    }
    return { list, save, update, setPoints, remove, unchanged, forgetChecks, recordChecks, coverage };
  }

  return { create, canSave, describe, compare, sourceKey, moments, pointName, inspectPoints, scopes, maxPoints };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = RouteCases;
else window.RouteCases = RouteCases;

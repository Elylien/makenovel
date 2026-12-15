'use strict';

const RouteCases = (() => {
  const maxCases = 64;
  const maxRecordLength = 256 * 1024;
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
  function validExpected(expected) {
    if (!isMap(expected) || !isWorkspace(expected.workspaceId) || typeof expected.gameName !== 'string' || !isScene(expected.path)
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
  function describe(expected) {
    const last = expected.lastDialogue;
    const detail = expected.pending ? expected.pending.options.length + ' 个待选项' : last ? '「' + short(last.text) + '」' : '无对白';
    return statuses[expected.status] + ' · ' + relative(expected.path) + ' · ' + expected.choices.length + ' 次选择 · ' + detail;
  }

  function compare(expected, report) {
    if (expected.workspaceId !== report?.workspaceId || expected.gameName !== report?.gameName) return ['执行记录来自不同的资料库或作品。'];
    if (!['completed', 'completed-with-omissions', 'choice-required'].includes(report.status)) {
      return ['复跑未到达预期终点：' + (statuses[report.status] ?? report.status ?? '未知状态') + '（' + (reasons[report.reason] ?? report.reason ?? '未知原因') + '）。'];
    }
    let actual;
    try { actual = observe(report); } catch (error) { return ['复跑记录无效：' + error.message]; }
    const differences = [];
    let count = 0;
    const check = (label, before, after, format = String) => {
      if (equal(before, after)) return;
      count++;
      if (differences.length >= 20) return;
      const previous = format(before), next = format(after);
      let firstChange = 0;
      while (firstChange < previous.length && previous[firstChange] === next[firstChange]) firstChange++;
      const start = firstChange > 75 ? firstChange - 30 : 0;
      const excerpt = text => (start ? '…' : '') + short(text.slice(start));
      differences.push(label + '：预期「' + excerpt(previous) + '」，实际「' + excerpt(next) + '」。');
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
    function save(value, report) {
      const name = checkedName(value);
      const records = readRecords();
      if (records.some(record => record.item.name === name)) throw new Error('已有同名用例，请换一个名称。');
      if (records.length >= maxCases) throw new Error('每部作品最多保存 64 条路线用例。');
      const id = globalThis.crypto.randomUUID();
      return write(recordFromReport(id, name, report));
    }
    function update(id, report) {
      const record = findObserved(id);
      const item = recordFromReport(id, record.item.name, report);
      if (!equal(record.item.input, item.input)) throw new Error('运行输入已改变。请复跑原用例，或另存为新用例。');
      return write(item);
    }
    function remove(id) {
      const record = findObserved(id);
      try { storage.removeItem(record.key); }
      catch (error) { throw new Error('删除本机路线用例失败：' + error.message); }
      observed.delete(id);
      return true;
    }
    return { list, save, update, remove };
  }

  return { create, canSave, describe, compare };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = RouteCases;
else window.RouteCases = RouteCases;

import { loadRuntime } from './load-runtime.mjs';
import path from 'node:path';
import { createHash } from 'node:crypto';

const digest = value => createHash('sha256').update(value).digest('hex');

// Checkpoints observe what was actually executed. The source index also includes
// untouched nodes so a deleted sentence is distinguishable from a skipped one.
// Neither the input nor the old route-case contract stores a second full trace.
function checkpointRecorder(scenes) {
  const data = { version: 1, events: [], states: [], anchors: Object.create(null) };
  const visits = new Map(), stateIndexes = new Map(), locations = new Map();
  const revisions = new Map(scenes.map(scene => [scene.path, scene.revision]));
  let budget = 768 * 1024;
  for (const scene of scenes) {
    const anchors = Object.create(null), lines = scene.text.replace(/^\uFEFF/, '').split(/\r\n?|\n/);
    const locationsByLine = new Map();
    let size = 0;
    for (const node of scene.nodes ?? []) {
      const line = node.startLine + 1;
      const anchor = node.nodeId ? 'id:' + node.nodeId
        : 'raw:' + digest(lines.slice(node.startLine, (node.endLine ?? node.startLine) + 1).join('\n'));
      locationsByLine.set(line, anchor);
      anchors[anchor] = Object.hasOwn(anchors, anchor) ? -1 : line;
      size += anchor.length + 12;
      if (size > budget) break;
    }
    // Large scripts can still use scene checkpoints. Never call a partial
    // source index unique, or try to preserve it by dropping duplicate keys.
    if (size <= budget) {
      budget -= size;
      data.anchors[scene.path] = anchors;
      locations.set(scene.path, locationsByLine);
    }
  }
  let stateBudget = 768 * 1024;
  function snapshot(variables, globals, locals) {
    if (stateBudget <= 0) return null;
    const raw = JSON.stringify({ variables, globals, locals });
    if (stateIndexes.has(raw)) return stateIndexes.get(raw);
    stateBudget -= Buffer.byteLength(raw);
    if (stateBudget < 0) return null;
    const index = data.states.push(JSON.parse(raw)) - 1;
    stateIndexes.set(raw, index);
    return index;
  }
  let scene, prior, context = '', state;
  const callers = [];
  function record(kind, step) {
    const { path, line } = step;
    const key = JSON.stringify([kind, path, kind === 'dialogue' ? line : null]);
    const visit = (visits.get(key) || 0) + 1;
    visits.set(key, visit);
    data.events.push({ kind, step: step.step, path, line, visit, depth: callers.length, context, state,
      anchor: kind === 'dialogue' ? locations.get(path)?.get(line) ?? null : null });
  }
  return {
    data,
    before(step, current, variables, globals) {
      const depth = current.sceneStack.length;
      if (depth !== callers.length) {
        while (callers.length < depth) {
          const frame = current.sceneStack[callers.length];
          const call = prior && locations.get(prior.path)?.get(prior.line);
          const unique = call && data.anchors[prior.path][call] === prior.line;
          callers.push([frame.sceneUrl, unique ? call : [revisions.get(prior?.path), frame.continueLine]]);
        }
        callers.length = depth;
        context = depth ? digest(JSON.stringify(callers)) : '';
      }
      if (scene !== current.currentScene) {
        scene = current.currentScene;
        state = snapshot(variables, globals, current.currentLocals);
        record('scene', step);
      }
      prior = step;
    },
    dialogue(step, variables, globals, locals) {
      state = snapshot(variables, globals, locals);
      record('dialogue', step);
    },
  };
}

// No DOM, media, persistent storage or network is available in this worker host.
// Production functions own parsing, interpolation, conditions, variable scope and
// control flow. The adapters below observe text and explicitly stop/omit presentation.
export async function executeSnapshots({ input, scenes }) {
  let randomState = input.seed >>> 0;
  Math.random = () => ((randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0) / 4294967296);
  const runtime = await loadRuntime(), h = runtime.host;
  const files = new Map(scenes.map(scene => [scene.path, scene]));
  const checkpoints = checkpointRecorder(scenes);
  const result = { schemaVersion: 1, status: '', reason: '', executed: true, coverage: 'headless-native-control-flow', input,
    summary: { steps: 0, dialogues: 0, choicesUsed: 0, omissions: 0, sourceScenes: scenes.length, maxDepth: 0 },
    dialogues: [], choices: [], pendingChoice: null, trace: [], omissions: [], diagnostics: [], finalState: null,
    sources: scenes.map(({ path, revision }) => ({ path, revision })), checkpointTrace: checkpoints.data,
    boundaries: ['No rendering, audio, asset decoding, timing, save/load or player data.', 'End is an observed command; title-screen and persistence side effects are not executed.',
      'Every request starts from the stated initial variables and choices; choice-required is not a persistent session.'] };
  const stopped = Object.assign(new Error('Route stopped at an explicit execution boundary.'), { code: 'ROUTE_STOP' });
  const manager = h.WebGAL.sceneManager = new runtime.SceneManager();
  const scenePath = url => {
    if (typeof url !== 'string' || !/^(?:\.\/)?game\/scene\//.test(url) || /[%?#\\]/.test(url)) return null;
    const normalized = path.posix.normalize(url.replace(/^\.\//, ''));
    return normalized.startsWith('game/scene/') && normalized.endsWith('.txt') ? normalized : null;
  };
  const position = () => {
    const data = manager.sceneData, path = scenePath(data.currentScene.sceneUrl) || data.currentScene.sceneUrl;
    const sentence = data.currentScene.sentenceList[data.currentSentenceId];
    const node = files.get(path)?.nodes?.find(node => node.startLine === sentence?.startLine);
    return { path, line: sentence ? sentence.startLine + 1 : null, endLine: sentence ? sentence.endLine + 1 : null, nodeId: node?.nodeId || null };
  };
  function halt(status, reason, details) {
    if (!result.status) { result.status = status; result.reason = reason; if (details) result.stop = { ...position(), ...details }; }
    throw stopped;
  }
  function omitted(sentence, reason) {
    if (input.presentation !== 'record-and-skip') halt('blocked', 'unsupported-presentation', { command: sentence.commandRaw, message: reason });
    result.omissions.push({ ...position(), command: sentence.commandRaw, reason });
  }
  h.assertVariableAccess = key => {
    if (typeof key === 'string' && key.startsWith('$')) halt('blocked', 'unsupported-state-access', {
      key, message: 'Rendering or profile-derived state is outside the explicit initial-variable contract.' });
  };
  h.stage = structuredClone(runtime.initState); h.stage.GameVar = { ...input.initialVariables };
  h.storeState = { userData: { globalGameVar: { ...input.initialGlobals }, optionData: { voiceInterruption: 0 } }, GUI: {} };
  h.dispatch = action => { if (action.type !== 'global') throw new Error('Unexpected headless store mutation.'); h.storeState.userData.globalGameVar[action.payload.key] = action.payload.value; };
  Object.assign(h.stageManager, { getCalculationStageState: () => h.stage, setStage: (key, value) => { h.stage[key] = value; },
    setStageVar: ({ key, value }) => { h.stage.GameVar[key] = value; } });
  h.choice = null; h.tree = null;
  h.WebGAL.gameplay = { isFastPreview: false, performController: {
    hasPendingBlockingStateCalculationPerform: () => Boolean(h.choice),
    arrangeNewPerform(perform) {
      if (perform.performName === 'choose') { h.choice = perform; perform.startFunction(); }
    },
    unmountPerform(name) {
      if (name === 'vocal-play') return;
      if (name !== 'choose' || !h.choice) throw new Error('Unexpected headless perform unmount.');
      const previous = h.choice; h.choice = null; previous.stopFunction();
    },
  } };
  h.WebGAL.readHistoryManager = { checkIsRead() {} };
  h.WebGAL.backlogManager = { saveCurrentStateToBacklog() {} };
  h.WebGAL.flowchartManager = { waitForCurrentSceneDialog() {}, requestUnlockCurrentScene() {} };
  globalThis.document = { getElementById: id => ({ id }) };
  h.render = node => {
    if (Array.isArray(node)) return node.map(h.render);
    if (!node || typeof node !== 'object') return node;
    if (typeof node.type === 'function') return h.render(node.type(node.props));
    return { ...node, props: { ...node.props, children: h.render(node.props.children) } };
  };
  const parser = new runtime.SceneParser(() => {}, runtime.assetSetter, runtime.ADD_NEXT_ARG_LIST, runtime.SCRIPT_CONFIG);
  h.parse = (raw, name, url) => parser.parse(raw.replace(/^\uFEFF/, ''), name, url);
  h.fetchScene = async url => {
    // The browser normalizes harmless ./ and in-root ../ before a real request.
    // Only the resulting exact key in our checked snapshot is ever accessible.
    const key = scenePath(url);
    if (!files.has(key)) halt('blocked', 'missing-scene', { target: url, message: 'Target is not in the checked saved-source snapshot. External paths are never fetched.' });
    return files.get(key).text;
  };
  h.log = (severity, values) => {
    if (result.status) return;
    const message = values.map(value => value instanceof Error ? value.message : typeof value === 'string' ? value : JSON.stringify(value)).join(' ').slice(0, 2000);
    if (result.diagnostics.length < 100) result.diagnostics.push({ ...position(), severity, message });
    if (/未找到标签/.test(message)) halt('blocked', 'missing-label', { message });
    if (severity === 'error') halt('blocked', 'runtime-error', { message });
  };
  let currentTrace;
  const beforeSentenceExecute = () => {
    if (result.status) throw stopped;
    if (result.trace.length >= input.maxSteps) halt('limit-reached', 'step-limit', { maxSteps: input.maxSteps });
    const location = position(), sentence = manager.sceneData.currentScene.sentenceList[manager.sceneData.currentSentenceId];
    currentTrace = { step: result.trace.length + 1, ...location, command: sentence.commandRaw, content: sentence.content };
    result.trace.push(currentTrace);
    checkpoints.before(currentTrace, manager.sceneData, h.stage.GameVar, h.storeState.userData.globalGameVar);
    result.summary.maxDepth = Math.max(result.summary.maxDepth, manager.sceneData.sceneStack.length);
    const scene = files.get(location.path);
    if (scene.analysis?.blocks.some(block => block.kind === 'advanced' && block.startLine <= location.line && block.endLine >= location.line))
      halt('blocked', 'unknown-statement', { command: sentence.commandRaw, message: 'Advanced/unknown source is preserved; no substitute execution is guessed.' });
    if (scene.analysis?.diagnostics.some(issue => issue.severity === 'error' && issue.range.start.line <= location.line && issue.range.end.line >= location.line))
      halt('blocked', 'invalid-source', { command: sentence.commandRaw });
  };
  let currentChoice;
  const beforeScriptRun = sentence => {
    currentTrace.ran = true;
    currentTrace.content = sentence.content;
    if (sentence.command === runtime.commandType.choose) currentChoice = sentence;
  };
  runtime.setScriptDrawHook((args, draw) => {
    const value = draw();
    (checkpoints.data.draws ??= []).push({ step: currentTrace.step, args: JSON.stringify(args), value });
    return value;
  });
  h.continue = () => { if (!result.status) runtime.scriptExecutor(0, { beforeSentenceExecute, beforeScriptRun }); };
  const presentation = new Set(['changeBg', 'changeFigure', 'bgm', 'playEffect', 'wait', 'setAnimation', 'setTransition', 'setTransform',
    'setTempAnimation', 'setFilter', 'changeVocal', 'showVars', 'setTextbox', 'setFontSize', 'miniAvatar', 'filmMode', 'setVolume']);
  const core = { setVar: runtime.setVar, callScene: runtime.callSceneScript, changeScene: runtime.changeSceneScript,
    return: runtime.returnScript, comment: runtime.comment, choose: runtime.choose, label: runtime.createNonePerform };
  h.say = sentence => {
    if (sentence.args.some(arg => arg.key === 'vocal' && arg.value && arg.value !== 'none')) omitted(sentence, 'Dialogue vocal playback is not performed.');
    const perform = runtime.say(sentence);
    result.dialogues.push({ step: currentTrace.step, ...position(), text: h.stage.showText, speaker: h.stage.showName });
    checkpoints.dialogue(currentTrace, h.stage.GameVar, h.storeState.userData.globalGameVar, manager.sceneData.currentLocals);
    return perform;
  };
  for (const config of runtime.SCRIPT_CONFIG) {
    h.scriptRegistry[config.scriptType] = { ...config, scriptFunction(sentence) {
      if (result.status) throw stopped;
      currentTrace.content = sentence.content; // Actual executor interpolation, not a second formatter.
      if (config.scriptString === 'say') return h.say(sentence);
      if (config.scriptString === 'end') halt(result.omissions.length ? 'completed-with-omissions' : 'completed', 'end');
      if (Object.hasOwn(core, config.scriptString)) return core[config.scriptString](sentence);
      if (presentation.has(config.scriptString)) { omitted(sentence, `Presentation command ${config.scriptString} was recorded without rendering or timing.`); return runtime.createNonePerform(); }
      halt('blocked', 'unsupported-command', { command: config.scriptString });
    } };
  }
  // Comments are parser-generated commands, absent from parser SCRIPT_CONFIG.
  // Register their real handler so production runScript's say fallback cannot turn
  // comments/continuation holders into fictional dialogue.
  h.scriptRegistry[runtime.commandType.comment] = { scriptFunction: runtime.comment };
  function visibleChoices() {
    const options = [];
    const visit = node => {
      if (Array.isArray(node)) { node.forEach(visit); return; }
      if (!node || typeof node !== 'object') return;
      if (typeof node.props?.onClick === 'function') options.push({ index: options.length + 1, text: String(node.props.children), enabled: node.props.className === 'Choose_item', rawIndex: node.props['data-mn-choice'], click: node.props.onClick });
      visit(node.props?.children);
    };
    visit(h.tree); return options;
  }
  async function settle() {
    while (manager.sceneWritePromise) { await manager.sceneWritePromise; if (result.status) throw stopped; }
  }
  try {
    const entry = files.get(input.entryPath);
    if (!entry) halt('blocked', 'missing-scene', { target: input.entryPath });
    manager.sceneData.currentScene = h.parse(entry.text, input.entryPath.split('/').at(-1), './' + input.entryPath);
    while (!result.status) {
      const previousSteps = result.trace.length;
      if (h.choice) {
        const options = visibleChoices(), exposed = options.map(({ click, rawIndex, ...option }) => option);
        const { step, path, line, endLine, nodeId } = result.trace.at(-1);
        const location = { path, line, endLine, nodeId };
        const choice = { step, path, line, nodeId, options: exposed, selectedIndex: null };
        result.choices.push(choice);
        if (!options.some(option => option.enabled)) {
          halt('blocked', options.length ? 'all-choices-disabled' : 'no-visible-choice', { ...location, options: exposed });
        }
        if (result.summary.choicesUsed >= input.choices.length) {
          result.pendingChoice = { path: choice.path, line: choice.line, nodeId: choice.nodeId, sequenceIndex: result.summary.choicesUsed + 1, options: exposed };
          halt('choice-required', 'choice-required');
        }
        const requested = input.choices[result.summary.choicesUsed], selected = options[requested - 1];
        if (!selected || !selected.enabled) halt('blocked', 'invalid-choice', { ...location, requested, options: exposed });
        choice.selectedIndex = requested; result.summary.choicesUsed++;
        const resolved = runtime.describeRouteChoices(currentChoice)[requested - 1];
        if (resolved?.enabled && resolved.text === selected.text && resolved.rawIndex === selected.rawIndex && resolved.unambiguous) {
          (checkpoints.data.picks ??= []).push({ step, rawIndex: resolved.rawIndex, target: resolved.target });
        }
        selected.click(); await settle();
        if (result.trace.length === previousSteps && !h.choice && !result.status) halt('blocked', 'missing-label', { message: 'The production choice callback did not reach a target.' });
      } else {
        const data = manager.sceneData;
        if (data.currentSentenceId >= data.currentScene.sentenceList.length && !data.sceneStack.length)
          halt(result.omissions.length ? 'completed-with-omissions' : 'completed', 'scene-exhausted');
        h.continue(); await settle();
        if (result.trace.length === previousSteps && !result.status) halt('blocked', 'runtime-stalled');
      }
    }
  } catch (error) {
    if (error !== stopped && !result.status) { result.status = 'blocked'; result.reason = 'runtime-error'; result.stop = { ...position(), message: String(error.message || error).slice(0, 2000) }; }
  }
  runtime.setScriptDrawHook();
  result.summary.steps = result.trace.length; result.summary.dialogues = result.dialogues.length; result.summary.omissions = result.omissions.length;
  result.finalState = { variables: h.stage.GameVar, globals: h.storeState.userData.globalGameVar, locals: manager.sceneData.currentLocals,
    callerFrames: manager.sceneData.sceneStack.map(frame => ({
      path: scenePath(frame.sceneUrl), locals: frame.locals ?? {}, writeReturnTo: frame.writeReturnTo ?? null,
    })),
    stackDepth: manager.sceneData.sceneStack.length, path: scenePath(manager.sceneData.currentScene.sceneUrl) || manager.sceneData.currentScene.sceneUrl, sentenceId: manager.sceneData.currentSentenceId };
  result.unusedChoices = input.choices.length - result.summary.choicesUsed;
  return result;
}

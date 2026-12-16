'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { validProjectName } = require('./config.cjs');
const { themeName } = require('./help-window.cjs');
const { inspectLessonProject } = require('./lesson-project.cjs');

const fingerprint = text => createHash('sha256').update(text).digest('hex');
const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value) ? value : '';
const validStep = step => Number.isInteger(step) && step > 0 && step <= 7;
const address = gamesRoot => fingerprint(path.resolve(gamesRoot).toLowerCase());
const validLesson = lesson => lesson && validProjectName(lesson.gameName) && digest(lesson.library) &&
  typeof lesson.gameKey === 'string' && /^makenovel-lesson-[a-f0-9-]{36}$/.test(lesson.gameKey);
function readState(file) {
  let raw = {};
  try {
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.size > 32768) throw new Error('偏好文件异常');
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (raw?.version !== 1) throw new Error('不支持的偏好版本');
  } catch (error) {
    if (error.code !== 'ENOENT') return { readOnly: true, seen: true };
  }
  const saved = raw.lesson;
  return {
    seen: raw.seen === true,
    theme: ['light', 'dark', 'system'].includes(raw.theme) ? raw.theme : undefined,
    list: raw.list === true,
    recent: digest(raw.recent?.library) && validProjectName(raw.recent?.gameName)
      ? { library: raw.recent.library, gameName: raw.recent.gameName } : undefined,
    lesson: validLesson(saved) ? {
      library: saved.library, gameKey: saved.gameKey, gameName: saved.gameName,
      mode: ['active', 'paused', 'closed', 'completed'].includes(saved.mode) ? saved.mode : 'paused',
      step: validStep(saved.step) ? saved.step : 2,
      skipped: Array.isArray(saved.skipped) ? [...new Set(saved.skipped.filter(validStep))] : [],
      preview: digest(saved.preview), packed: digest(saved.packed), tried: digest(saved.tried),
    } : undefined,
  };
}

/** Only preferences, identities and revision hashes are stored. Never save a line of the story here. */
function createStudioExperience({ dataRoot, manifestCli, notify = () => {}, inspect = inspectLessonProject }) {
  const file = path.join(dataRoot, 'studio-experience.json');
  const data = readState(file);
  let unsaved = !!data.readOnly;
  function persist(event = 'update') {
    if (!data.readOnly) {
      const temp = file + '.' + randomUUID() + '.tmp';
      try {
        fs.writeFileSync(temp, JSON.stringify({ version: 1, ...data }, null, 2) + '\n', { flag: 'wx' });
        fs.renameSync(temp, file);
        unsaved = false;
      } catch {
        unsaved = true;
        try { fs.unlinkSync(temp); } catch { /* No partial settings file to clean up. */ }
      }
    }
    notify(event);
  }
  function current(gamesRoot) {
    return data.lesson?.library === address(gamesRoot) ? data.lesson : null;
  }
  function describe(gamesRoot, gameName) {
    const lesson = current(gamesRoot);
    const same = !gameName || lesson?.gameName === gameName;
    return {
      theme: data.theme, unsaved, list: !!data.list, first: !data.seen,
      recent: data.recent?.library === address(gamesRoot) ? data.recent.gameName : '',
      lesson: same && lesson ? { gameName: lesson.gameName, step: lesson.step, mode: lesson.mode,
        skipped: [...lesson.skipped] } : null,
    };
  }
  function visit(gamesRoot, gameName) {
    if (!validProjectName(gameName)) return;
    data.seen = true;
    data.recent = { gameName, library: address(gamesRoot) };
    persist('visit');
  }
  function start(gamesRoot, { gameName, gameKey }) {
    const lesson = { gameName, gameKey, library: address(gamesRoot), mode: 'active', step: 2,
      preview: '', packed: '', tried: '', skipped: [] };
    if (!validLesson(lesson)) throw new Error('请重新核对练习身份。');
    data.lesson = lesson;
    data.seen = true;
    persist('lesson');
  }
  async function verify(gamesRoot, lesson, gameName = lesson.gameName, scriptOnly = false) {
    const original = lesson.gameName;
    const status = await inspect({ gamesRoot, gameName, gameKey: lesson.gameKey, manifestCli, scriptOnly });
    if (data.lesson !== lesson || original !== lesson.gameName) throw new Error('当前练习已变化，请重新打开。');
    return status;
  }
  async function resume(gamesRoot, name) {
    const lesson = current(gamesRoot);
    if (!lesson) throw new Error('请回到原作品库或建立新练习。');
    const target = name ?? lesson.gameName;
    await verify(gamesRoot, lesson, target);
    lesson.gameName = target;
    lesson.mode = 'active';
    persist('lesson');
    return target;
  }
  function match(gamesRoot, gameName) {
    const lesson = current(gamesRoot);
    return lesson && lesson.gameName === gameName && lesson.mode === 'active' ? lesson : null;
  }
  async function progress(gamesRoot, gameName) {
    const state = describe(gamesRoot, gameName);
    const lesson = match(gamesRoot, gameName);
    if (!lesson) return state;
    try {
      const check = await verify(gamesRoot, lesson);
      const packed = check.sealed && !!lesson.packed && check.manifestHash === lesson.packed;
      const preview = check.revision === lesson.preview;
      const tried = packed && lesson.tried === lesson.packed;
      state.lesson.checks = [true, check.dialogue, check.stage, check.choice, preview, packed, tried];
    } catch {
      state.lesson.problem = '无法核对练习项目，请在作品库重新定位。';
    }
    return state;
  }
  // Only a completed navigation with matching script bytes on both sides counts.
  // Never let a delayed read finish a newer reload or a different lesson.
  function watchPreview(contents, gamesRoot, gameName, url) {
    let loading;
    contents.on('did-start-loading', () => {
      const lesson = match(gamesRoot, gameName);
      loading = lesson && {
        lesson, revision: verify(gamesRoot, lesson, gameName, true).then(value => digest(value.revision), () => ''),
      };
    });
    contents.on('did-fail-load', () => { loading = null; });
    contents.once('destroyed', () => { loading = null; });
    contents.on('did-finish-load', async () => {
      const ticket = loading;
      if (!ticket || ticket.done || contents.getURL() !== url) return;
      ticket.done = true;
      const revision = await ticket.revision;
      if (!revision || ticket !== loading) return;
      try {
        const check = await verify(gamesRoot, ticket.lesson, gameName, true);
        if (ticket !== loading || match(gamesRoot, gameName) !== ticket.lesson ||
            check.revision !== revision || contents.getURL() !== url) return;
        ticket.lesson.preview = revision;
        persist('lesson');
      } catch { /* A preview must still open if tutorial checks cannot read the project. */ }
    });
  }
  async function observedPack(gamesRoot, gameName, hash) {
    const lesson = match(gamesRoot, gameName);
    if (!lesson) return;
    const check = await verify(gamesRoot, lesson);
    if (match(gamesRoot, gameName) !== lesson || !check.sealed || !digest(hash) || check.manifestHash !== hash) return;
    lesson.packed = hash;
    persist('lesson');
  }
  async function change(gamesRoot, gameName, action, step) {
    const lesson = match(gamesRoot, gameName);
    if (!lesson || lesson.step !== step) throw new Error('步骤已变化，请重新核对练习。');
    if (action === 'pause') lesson.mode = 'paused';
    else if (action === 'dismiss') lesson.mode = 'closed';
    else if (action === 'back') lesson.step = Math.max(1, step - 1);
    else if (action === 'skip' || action === 'next' || action === 'finish') {
      if (action === 'skip') {
        if (!lesson.skipped.includes(step)) lesson.skipped.push(step);
      } else {
        const view = await progress(gamesRoot, gameName);
        if (match(gamesRoot, gameName) !== lesson || lesson.step !== step) throw new Error('步骤已变化，请重新核对练习。');
        const checks = view.lesson.checks;
        if (!checks || (step < 7 && !checks[step - 1])) throw new Error('尚未完成此步。请保存后再核对。');
        if (step === 7) {
          if (action !== 'finish' || !checks[5]) throw new Error('请先核对最新的作品包，并亲自打开成品试玩。');
          lesson.tried = lesson.packed;
          lesson.skipped = checks.slice(0, 6).flatMap((done, i) => done ? [] : [i + 1]);
        }
        lesson.skipped = lesson.skipped.filter(n => n !== step);
      }
      if (step < 7) lesson.step++;
      else lesson.mode = action === 'finish' && !lesson.skipped.length ? 'completed' : 'closed';
    } else throw new Error('未知的练习操作。');
    persist('lesson');
  }
  function theme(value, initial = false) {
    if (value !== undefined && (!initial || !data.theme) && value === themeName(value) && value !== data.theme) {
      data.theme = value;
      persist('theme');
    }
    return data.theme || 'system';
  }
  function seen() { if (!data.seen) { data.seen = true; persist(); } }
  function list(value) { data.list = !!value; persist(); }
  return { describe, visit, start, resume, match, progress, watchPreview, observedPack, change, theme, seen, list };
}

module.exports = { createStudioExperience };

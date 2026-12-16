'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { EventEmitter } = require('node:events');
const { createStudioExperience } = require('./studio-experience.cjs');

async function fixture(t) {
  const dataRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'mn-experience-'));
  t.after(() => fs.rm(dataRoot, { recursive: true, force: true }));
  const root = path.join(dataRoot, 'games');
  const lesson = { gameName: '末班船', gameKey: 'makenovel-lesson-' + randomUUID() };
  const check = { dialogue: false, stage: false, choice: false, revision: 'a'.repeat(64), sealed: false };
  const events = [];
  function open() {
    return createStudioExperience({
      dataRoot, notify: message => events.push(message),
      inspect: async ({ gameKey, gameName }) => {
        if (gameKey !== lesson.gameKey || !['末班船', '新名'].includes(gameName)) throw new Error('身份不符');
        return { ...check };
      },
    });
  }
  return { dataRoot, publicFile: path.join(dataRoot, 'studio-experience.json'), root, lesson, check, open, events };
}

test('preferences survive restart, earlier theme can seed once, recent titles never cross libraries', async t => {
  const { open, root, events } = await fixture(t);
  const experience = open();
  assert.equal(experience.describe(root).first, true);
  assert.equal(experience.theme('dark', true), 'dark');
  assert.equal(experience.theme('light', true), 'dark');
  experience.theme('system');
  experience.list(true);
  experience.seen();
  experience.visit(root, '星夜');
  const after = open().describe(root);
  assert.equal(after.first, false);
  assert.equal(after.theme, 'system');
  assert.equal(after.list, true);
  assert.equal(after.recent, '星夜');
  assert.equal(open().describe(root + '-second').recent, '');
  assert.equal(events.filter(event => event === 'theme').length, 2);
});

test('tutorial binds to both project identity and library, remains recoverable after pause or dismissal', async t => {
  const { open, root, lesson } = await fixture(t);
  let model = open();
  model.start(root, lesson);
  const name = lesson.gameName;
  assert.equal(model.describe(root, '另一部作品').lesson, null);
  assert.equal(model.describe(root + '2').lesson, null);
  await assert.rejects(model.resume(root, '错的工程'), /身份/);
  await assert.rejects(model.change(root, name, 'next', 2), /核对/);
  await model.change(root, name, 'skip', 2);
  await model.change(root, name, 'pause', 3);
  model = open();
  assert.equal(model.describe(root).lesson.mode, 'paused');
  assert.deepEqual(model.describe(root).lesson.skipped, [2]);
  await assert.rejects(model.change(root, name, 'next', 3), /步骤/);
  assert.equal(await model.resume(root, '新名'), '新名');
  await model.change(root, '新名', 'dismiss', 3);
  assert.equal(open().describe(root).lesson.mode, 'closed');
  await model.resume(root);
  assert.equal(model.describe(root).lesson.step, 3);
});

function preview(model, root, name) {
  const contents = new EventEmitter();
  const url = 'http://127.0.0.1:3011/games/test/';
  contents.getURL = () => url;
  model.watchPreview(contents, root, name, url);
  const load = () => contents.emit('did-start-loading');
  const finish = async () => {
    contents.emit('did-finish-load');
    await new Promise(resolve => setImmediate(resolve));
  };
  return { contents, load, finish };
}

test('a changed, aborted, superseded or foreign preview cannot mark the latest script as played', async t => {
  const { open, root, lesson, check } = await fixture(t);
  const model = open(), name = lesson.gameName;
  model.start(root, lesson);
  const { contents, load, finish } = preview(model, root, name);
  const played = async () => (await model.progress(root, name)).lesson.checks[4];
  load();
  check.revision = 'c'.repeat(64);
  await finish();
  assert.equal(await played(), false);
  load(); contents.emit('did-fail-load'); await finish();
  assert.equal(await played(), false);
  load(); const old = finish(); load(); await old;
  assert.equal(await played(), false);
  await finish();
  assert.equal(await played(), true);
  check.revision = 'd'.repeat(64);
  load(); const original = contents.getURL; contents.getURL = () => 'about:blank'; await finish();
  assert.equal(await played(), false);
  contents.getURL = original;
  load(); contents.emit('destroyed'); await finish();
  assert.equal(await played(), false);
});

test('preview, completed steps, packaging and personal play check are separate and version bound', async t => {
  const { open, root, lesson, check, publicFile } = await fixture(t);
  const model = open();
  const name = lesson.gameName;
  model.start(root, lesson);
  Object.assign(check, { dialogue: true, stage: true, choice: true, text: 'do not persist story lines' });
  for (const step of [2, 3, 4]) await model.change(root, name, 'next', step);
  const { load, finish } = preview(model, root, name);
  load(); await finish();
  check.revision = 'b'.repeat(64);
  await assert.rejects(model.change(root, name, 'next', 5), /核对/);
  load(); await finish();
  await model.change(root, name, 'next', 5);
  check.sealed = true;
  check.manifestHash = 'c'.repeat(64);
  await model.observedPack(root, name, 'd'.repeat(64));
  await assert.rejects(model.change(root, name, 'next', 6), /核对/);
  await model.observedPack(root, name, check.manifestHash);
  await model.change(root, name, 'next', 6);
  assert.deepEqual((await model.progress(root, name)).lesson.checks, [true, true, true, true, true, true, false]);
  await assert.rejects(model.change(root, name, 'next', 7), /亲自/);
  await model.change(root, name, 'finish', 7);
  assert.equal(open().describe(root).lesson.mode, 'completed');
  assert.doesNotMatch(await fs.readFile(publicFile, 'utf8'), /do not persist story lines/);
  await model.resume(root);
  check.sealed = false;
  assert.deepEqual((await model.progress(root, name)).lesson.checks.slice(-2), [false, false]);
});

test('an unknown preferences version is left untouched and can be dismissed for the session', async t => {
  const { open, root, publicFile } = await fixture(t);
  const old = '{"version":23,"data":"future"}';
  await fs.writeFile(publicFile, old);
  const model = open();
  model.theme('dark');
  assert.equal(model.describe(root).unsaved, true);
  assert.equal(model.describe(root).theme, 'dark');
  assert.equal(await fs.readFile(publicFile, 'utf8'), old);
});

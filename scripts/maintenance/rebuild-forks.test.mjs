import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { checkReference, compareHashes, compareBuildTime, environment, onlyLineEndings } from './rebuild-forks.mjs';
import { linkWorkspaces } from './link-fork-workspaces.mjs';
import { scratch, validatedReport } from './prepare-fork-build.mjs';
import { plain, samePath } from './rehearse-forks.mjs';

async function temporary(t) {
  await fs.mkdir(scratch, { recursive: true });
  await plain(scratch);
  const folder = await fs.mkdtemp(path.join(scratch, 'offline-build-test-'));
  t.after(async () => {
    await plain(folder);
    assert.ok(samePath(path.dirname(folder), scratch));
    assert.ok(path.basename(folder).startsWith('offline-build-test-'));
    await fs.rm(folder, { recursive: true, force: false });
  });
  return folder;
}

test('the offline build profile confines Node writes and directs temp, caches and home into scratch', {
  skip: process.platform !== 'win32' && 'Windows offline toolchain only',
}, async t => {
  const work = await temporary(t);
  const { env } = await environment(work);
  for (const name of ['TEMP', 'TMP', 'USERPROFILE', 'APPDATA', 'YARN_CACHE_FOLDER', 'npm_config_cache']) {
    assert.ok(env[name].startsWith(work + path.sep), name);
  }
  assert.equal(env.COREPACK_ENABLE_NETWORK, '0');
  assert.equal(env.YARN_OFFLINE, 'true');
  assert.equal(env.NODE_PATH, undefined);
  const result = spawnSync(process.execPath, ['-e', `
    const path = require('node:path');
    const assert = require('node:assert/strict');
    const folder = process.cwd();
    const fs = require('node:fs');
    fs.writeFileSync(path.join(folder, 'local'), 'here');
    assert.throws(() => fs.writeFileSync(path.dirname(folder), ''), /outside the isolated build/);
    // The synthetic argument is invalid even without the guard. Never contact a host.
    assert.throws(() => fetch('not a URL'), /Network access is disabled/);
    assert.throws(() => new (require('node:net').Socket)().connect({ port: -1 }), /Network access is disabled/);
  `], { env, cwd: work, encoding: 'utf8', windowsHide: true });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(await fs.readFile(path.join(work, 'outside-write-attempts.txt'), 'utf8'), 'blocked\n');
  assert.equal(await fs.readFile(path.join(work, 'network-attempts.txt'), 'utf8'), 'blocked\nblocked\n');
});

test('artifacts are compared by name and content, with renames and actual byte changes visible', () => {
  const expected = { 'one.js': 'a', 'two.css': 'b', 'three.json': 'c' };
  assert.equal(compareHashes({ 'two.css': 'b', 'three.json': 'c', 'one.js': 'a' }, expected).exact, true);
  assert.deepEqual(compareHashes({ 'one-new.js': 'a', 'two.css': 'different', 'three.json': 'c' }, expected), {
    exact: false, matches: 1, added: ['one-new.js'], missing: ['one.js'], changed: ['two.css'],
  });
});

test('only a successful local rehearsal can be used to prepare another build', async t => {
  const folder = await temporary(t);
  const filename = path.join(folder, 'rehearsal.json');
  await fs.writeFile(filename, JSON.stringify({ schemaVersion: 1, status: 'failed', offline: true }));
  await assert.rejects(validatedReport(filename, 'fork-rehearsal', 'rehearsal.json'), /beneath .scratch/);
  await assert.rejects(validatedReport(filename, 'offline-build-test', 'rehearsal.json'), /did not pass/);
});

test('line-ending differences require valid UTF-8 and preserve every other byte', () => {
  const pair = (a, b) => onlyLineEndings(Buffer.from(a), Buffer.from(b));
  assert.ok(pair('正文\r\n第二行\n', '正文\n第二行\n'));
  assert.ok(!pair('same', 'same'));
  assert.ok(!pair('text\r\n', 'text\n\n'));
  assert.ok(!pair('text\r\n', 'text \n'));
  assert.ok(!pair([255, 13, 10], [255, 10]));
});

test('strict rebuild accepts exact or verified differences, refuses missing receipts and unexplained changes', () => {
  const exact = compareHashes({ main: 'a' }, { main: 'a' });
  const reference = {
    runtime: { manifestSha256: 'patches', outputs: exact },
    editor: { inputs: { ...exact, lineEndingsOnly: [] }, outputs: exact },
  };
  const verify = (data = reference) => checkReference(data, 'patches');
  verify();
  assert.throws(() => verify({ editor: reference.editor }), /receipts/);
  assert.throws(() => verify({ runtime: reference.runtime }), /receipts/);
  assert.throws(() => checkReference(reference, 'other'), /manifest/);
  const engine = { ...reference.runtime, outputs: { ...exact, exact: false } };
  assert.throws(() => verify({ ...reference, runtime: engine }), /engine/);
  const { inputs } = reference.editor;
  inputs.exact = false;
  inputs.changed = ['scene.ts'];
  assert.throws(() => verify(), /inputs/);
  inputs.lineEndingsOnly = ['scene.ts'];
  verify();
  inputs.missing = ['index.ts'];
  assert.throws(() => verify(), /inputs/);
  inputs.missing = [];
  reference.editor.outputs = { ...exact, exact: false };
  assert.throws(() => verify(), /outputs/);
  reference.editor.outputs.buildTimeOnly = { normalizedScriptSha256: 'verified' };
  verify();
});

test('clock comparison accepts one timestamp in the build window and checks HTML, JS and both gzip copies', () => {
  function entry(time, name, extra = '') {
    const js = Buffer.from('const now = new Date(' + time + ');' + extra);
    return {
      js, name, html: Buffer.from('<script src="./assets/' + name + '"></script>'), gz: gzipSync(js),
      start: new Date(time - 100).toISOString(), end: new Date(time + 100).toISOString(),
    };
  }
  const before = entry(1797405637522, 'index-01.js');
  const after = entry(1797406000000, 'index-02.js');
  assert.equal(compareBuildTime(before, after).referenceTime, '2026-12-16T07:20:37.522Z');
  for (const changed of [
    { ...after, start: after.end }, { ...after, gz: before.gz }, { ...after, html: before.html },
    entry(1797406000000, 'index-02.js', 'main()'), entry(1797406000000, 'index-02.js', 'new Date(1797406000001);'),
  ]) assert.equal(compareBuildTime(before, changed), undefined);
});

test('workspace linking refuses a redirected package name before writing anything', {
  skip: process.platform !== 'win32' && 'Windows offline toolchain only',
}, async t => {
  await fs.mkdir(scratch, { recursive: true });
  await plain(scratch);
  const folder = await fs.mkdtemp(path.join(scratch, 'clone-build-'));
  t.after(async () => {
    await plain(folder);
    assert.ok(samePath(path.dirname(folder), scratch) && /^clone-build-[\w-]{6}$/.test(path.basename(folder)));
    await fs.rm(folder, { recursive: true, force: false });
  });
  const workspace = path.join(folder, 'webgal/packages/parser');
  await fs.mkdir(workspace, { recursive: true });
  await fs.writeFile(path.join(workspace, 'package.json'), JSON.stringify({ name: '../other' }));
  const filename = path.join(folder, 'clone-inputs.json');
  await fs.writeFile(filename, JSON.stringify({
    status: 'passed', schemaVersion: 1, offline: true,
    sources: [{ slug: 'webgal', dependencies: { linked: { 'node_modules/../other': 'packages/parser', a: 'x', b: 'y' } } }],
  }));
  await assert.rejects(linkWorkspaces(filename), /Workspace name or path differs/);
  assert.deepEqual(await fs.readdir(path.join(folder, 'webgal')), ['packages']);
});

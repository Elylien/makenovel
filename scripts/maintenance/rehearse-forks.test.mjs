import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { rehearse, plain, samePath } from './rehearse-forks.mjs';

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const runtime = 'packages/webgal/src/Core/controller/storage/makenovelCompatibility.ts';
const tool = 'integrations/game-manifest/manifest.mjs';
const id = 'makenovel-webgal-save-v1:' + '1'.repeat(40);
const declaration = `export const RUNTIME_COMPATIBILITY_ID = '${id}';\n`;
const secret = 'PRIVATE FIXTURE CONTENT: must never enter the clone';

// Only this temporary fixture contains synthetic source repositories. No
// existing root, submodule or network endpoint is used by these tests.
async function fixture(t) {
  const scratch = fileURLToPath(new URL('../../.scratch', import.meta.url));
  await fs.mkdir(scratch, { recursive: true });
  await plain(scratch);
  const root = await fs.mkdtemp(path.join(scratch, 'mn-rehearsal-'));
  t.after(async () => {
    await plain(root);
    assert.ok(samePath(path.dirname(root), scratch));
    assert.ok(path.basename(root).startsWith('mn-rehearsal-'));
    await fs.rm(root, { recursive: true, force: true });
  });
  const empty = path.join(root, 'empty.config');
  const hooks = path.join(root, 'no-hooks');
  await fs.writeFile(empty, '');
  await fs.mkdir(hooks);
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)));
  Object.assign(env, {
    GIT_CONFIG_GLOBAL: empty, GIT_CONFIG_NOSYSTEM: '1', GIT_ALLOW_PROTOCOL: 'file',
    GIT_AUTHOR_NAME: 'Fixture', GIT_AUTHOR_EMAIL: 'fixture@makenovel.invalid',
    GIT_COMMITTER_NAME: 'Fixture', GIT_COMMITTER_EMAIL: 'fixture@makenovel.invalid',
    GIT_AUTHOR_DATE: '1777780000 +0000', GIT_COMMITTER_DATE: '1777780000 +0000',
  });
  function bytes(cwd, args, input) {
    return execFileSync('git', ['-c', 'core.hooksPath=' + hooks, '-c', 'init.templateDir=' + hooks, ...args], {
      cwd, env, windowsHide: true, input, stdio: ['pipe', 'pipe', 'pipe'],
    });
  }
  const git = (...args) => bytes(...args).toString('utf8').trimEnd();
  const put = async (directory, relative, data) => {
    const file = path.join(directory, relative);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, data);
  };
  const init = ['init', '--initial-branch=codex/fixture'];
  git(root, init);
  await put(root, tool, declaration);
  const sources = [];
  const lock = { schemaVersion: 1, upstreams: [] };
  let modules = '';
  for (const [name, slug] of Object.entries({ WebGAL: 'webgal', WebGAL_Terre: 'terre' })) {
    const relative = 'vendor/' + name;
    const repository = `https://github.com/OpenWebGAL/${name}.git`;
    const directory = path.join(root, relative);
    const patches = path.join(root, 'patches', slug);
    await fs.mkdir(directory, { recursive: true });
    await fs.mkdir(patches, { recursive: true });
    git(directory, init);
    git(directory, ['config', '--local', 'remote.origin.url', repository]);
    await put(directory, 'old.txt', 'only in history');
    git(directory, ['add', '--', 'old.txt']);
    git(directory, ['commit', '-m', 'unrelated history']);
    const ancestor = git(directory, ['rev-parse', 'HEAD']);
    await fs.unlink(path.join(directory, 'old.txt'));
    await put(directory, '.gitattributes', '* text=auto eol=lf\n');
    await put(directory, '.gitignore', 'ignored/\n.env\n');
    await put(directory, 'yarn.lock', 'base\n');
    await put(directory, 'subject.txt', 'old\n');
    await put(directory, 'deleted.txt', 'to be removed\n');
    git(directory, ['add', '--all']);
    git(directory, ['commit', '-m', 'fixture base ' + name]);
    const commit = git(directory, ['rev-parse', 'HEAD']);
    const manifest = { baseCommit: commit, patches: [] };
    const addPatch = async (file, from) => {
      git(directory, ['add', '--all']);
      const patch = bytes(directory, ['diff', '--binary', '--cached', '--no-ext-diff', from, '--']);
      await put(patches, file, patch);
      manifest.patches.push({ file, sha256: hash(patch) });
      return git(directory, ['write-tree']);
    };
    await put(directory, 'subject.txt', 'first\n');
    await put(directory, '新增.txt', '临时\n');
    await put(directory, 'icon.bin', Buffer.from([0, 1, 2, 255, 0]));
    if (name === 'WebGAL') await put(directory, runtime, declaration);
    const first = await addPatch('0001-first.patch', commit);
    await put(directory, '新增.txt', '重叠修改\n');
    await put(directory, 'subject.txt', 'first\nsecond\n');
    await put(directory, 'yarn.lock', 'updated\n');
    await fs.unlink(path.join(directory, 'deleted.txt'));
    const last = await addPatch('0002-next.patch', first);
    // Keep the reviewed working files, but mirror the real unmodified index.
    git(directory, ['read-tree', 'HEAD']);
    await put(patches, 'manifest.json', JSON.stringify(manifest));
    await put(directory, 'ignored/notes.txt', secret);
    await put(directory, '.env', secret);
    const unrelated = git(directory, ['hash-object', '-w', '--stdin'], secret);
    sources.push({ name, directory, patches, unrelated, ancestor, first, last, manifest });
    lock.upstreams.push({ name, path: relative, repository, commit,
      baseLockSha256: hash('base\n'), lockSha256: hash('updated\n') });
    modules += `[submodule "${relative}"]\n\tpath = ${relative}\n\turl = ${repository}\n`;
    git(root, ['update-index', '--add', '--cacheinfo', '160000,' + commit + ',' + relative]);
    git(root, ['add', '--', 'patches/' + slug + '/0001-first.patch', 'patches/' + slug + '/manifest.json']);
  }
  await put(root, 'upstream.lock.json', JSON.stringify(lock));
  await put(root, '.gitmodules', modules);
  git(root, ['add', '--', 'upstream.lock.json', '.gitmodules', tool]);
  git(root, ['commit', '-m', 'synthetic root']);
  return { root, git, put, sources, lock };
}

test('both offline forks map every binary/overlapping patch to a reproducible commit and roll back a fresh, independent clone', async t => {
  const { root, sources, git } = await fixture(t);
  const fingerprint = async () => Promise.all([root, ...sources.map(item => item.directory)].map(async dir => ({
    index: hash(await fs.readFile(path.join(dir, '.git/index'))),
    config: hash(await fs.readFile(path.join(dir, '.git/config'))),
    refs: git(dir, ['show-ref']), objects: git(dir, ['count-objects', '-v']),
  })));
  const before = await fingerprint();
  const { report, evidence } = await rehearse(root);
  assert.equal(report.status, 'passed');
  assert.equal(report.runtimeCompatibilityId, id);
  assert.equal(report.sources.length, 2);
  const json = await fs.readFile(evidence, 'utf8');
  assert.deepEqual(JSON.parse(json), report);
  assert.ok(!json.includes(secret) && !json.includes('notes.txt') && !json.includes(root));
  for (const [i, item] of report.sources.entries()) {
    const expected = sources[i];
    assert.equal(item.name, expected.name);
    assert.deepEqual(item.patches.map(patch => patch.tree), [expected.first, expected.last]);
    assert.deepEqual(item.patches.map(patch => patch.untracked), [false, true]);
    assert.deepEqual(item.patches.map(patch => patch.sha256), expected.manifest.patches.map(patch => patch.sha256));
    assert.equal(item.patches[0].parent, item.baseCommit);
    assert.equal(item.patches[1].parent, item.patches[0].commit);
    assert.equal(item.cloned.tree, expected.last);
    assert.equal(item.reversedTree, item.baseTree);
    assert.equal(item.rollback.tree, item.baseTree);
    assert.deepEqual(item.sourceAfter, item.sourceBefore);
    const clone = path.join(path.dirname(evidence), item.slug + '-clone');
    const repo = path.join(path.dirname(evidence), item.slug + '.git');
    assert.equal(item.bundleSha256, hash(await fs.readFile(path.join(path.dirname(evidence), item.slug + '.bundle'))));
    assert.ok(item.baseObjects > 2);
    assert.equal(git(clone, ['rev-parse', 'HEAD']), item.baseCommit);
    assert.equal(git(repo, ['rev-parse', 'HEAD']), item.tip);
    assert.equal(git(repo, ['remote']), '');
    assert.equal(git(repo, ['show', item.tip + ':新增.txt']), '重叠修改');
    for (const local of [clone, repo]) {
      assert.throws(() => git(local, ['cat-file', '-e', expected.ancestor]));
      assert.throws(() => git(local, ['cat-file', '-e', expected.unrelated]));
      assert.throws(() => git(local, ['cat-file', '-e', item.tip + ':.env']));
    }
  }
  const second = await rehearse(root);
  assert.notEqual(second.evidence, evidence);
  assert.deepEqual(second.report.sources.map(s => s.tip), report.sources.map(s => s.tip));
  assert.deepEqual(await fingerprint(), before);
});

test('unknown files, unexpected byte edits and staged vendor changes are refused, never committed or restored', async t => {
  const { root, sources, put, git } = await fixture(t);
  const { directory } = sources[0];
  await put(directory, 'personal.txt', secret);
  await assert.rejects(rehearse(root), /untracked vendor files/);
  assert.equal(await fs.readFile(path.join(directory, 'personal.txt'), 'utf8'), secret);
  await fs.unlink(path.join(directory, 'personal.txt'));
  await put(directory, '新增.txt', secret);
  await assert.rejects(rehearse(root), /working files differ/);
  assert.equal(await fs.readFile(path.join(directory, '新增.txt'), 'utf8'), secret);
  git(directory, ['add', '--', '新增.txt']);
  await assert.rejects(rehearse(root), /staged vendor changes/);
  assert.match(git(directory, ['diff', '--cached', '--stat']), /1 file changed/);
});

test('manifest bytes, file inventory, locked identity and compatibility are validated before use', async t => {
  const { root, sources, put, lock } = await fixture(t);
  const { patches, manifest } = sources[0];
  await put(patches, '0003-other.patch', secret);
  await assert.rejects(rehearse(root), /unregistered patch/);
  await fs.unlink(path.join(patches, '0003-other.patch'));
  await put(patches, 'manifest.json', JSON.stringify({ ...manifest, patches: [...manifest.patches, manifest.patches[0]] }));
  await assert.rejects(rehearse(root), /Unsafe or duplicate/);
  await put(patches, 'manifest.json', JSON.stringify({ ...manifest, patches: [{ file: '../private.patch', sha256: hash(secret) }] }));
  await assert.rejects(rehearse(root), /Unsafe or duplicate/);
  await put(patches, 'manifest.json', JSON.stringify(manifest));
  await put(patches, '0002-next.patch', secret);
  await assert.rejects(rehearse(root), /Patch SHA-256 mismatch/);
  lock.upstreams[0].commit = 'a'.repeat(40);
  await put(root, 'upstream.lock.json', JSON.stringify(lock));
  await assert.rejects(rehearse(root), /gitlink differs/);
  await put(root, tool, declaration.replace(id, 'makenovel-webgal-save-v1:' + '2'.repeat(40)));
  await assert.rejects(rehearse(root), /Compatibility ID changed/);
});

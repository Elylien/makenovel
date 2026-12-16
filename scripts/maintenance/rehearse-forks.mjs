import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const targets = { WebGAL: 'webgal', WebGAL_Terre: 'terre' };
const sha = data => createHash('sha256').update(data).digest('hex');
const split = bytes => bytes.toString('utf8').split('\0').filter(Boolean);
const readJSON = bytes => JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
const validHash = /^[0-9a-f]{64}$/i;
const validId = /^[0-9a-f]{40}$/;
const check = (ok, message) => { if (!ok) throw new Error(message); };
const samePath = (a, b) => path.relative(path.resolve(a), path.resolve(b)) === '';
const runtimePath = 'packages/webgal/src/Core/controller/storage/makenovelCompatibility.ts';
const manifestSource = 'integrations/game-manifest/manifest.mjs';

// The optional build rehearsal uses the same read-only identity checks.
export { inputs, compareSource, independent, localGit, plain, file, stat, sha, check, samePath };

async function stat(filename) {
  try { return await fs.lstat(filename); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
}

async function plain(directory) {
  check((await stat(directory))?.isDirectory() && samePath(await fs.realpath(directory), directory),
    'Expected an ordinary directory without redirection.');
}

async function file(filename) {
  check((await stat(filename))?.isFile() && samePath(await fs.realpath(filename), filename),
    'Expected an ordinary file without redirection.');
  return fs.readFile(filename);
}

// Deliberately avoid inherited indexes, object databases, filter drivers,
// identities, URL rewrites and credential helpers. The only transport is file.
function localGit(emptyConfig, emptyHooks) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^GIT_/i.test(name)));
  Object.assign(env, {
    GIT_CONFIG_GLOBAL: emptyConfig, GIT_CONFIG_NOSYSTEM: '1', GIT_ATTR_NOSYSTEM: '1',
    GIT_NO_LAZY_FETCH: '1', GIT_NO_REPLACE_OBJECTS: '1', GIT_ALLOW_PROTOCOL: 'file',
    GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C',
  });
  function bytes(cwd, args, input, extra) {
    const result = spawnSync('git', [
      '-c', 'core.hooksPath=' + emptyHooks, '-c', 'core.fsmonitor=false', '-c', 'core.longpaths=true',
      '-c', 'core.attributesFile=' + emptyConfig, '-c', 'core.autocrlf=false', '-c', 'gc.auto=0',
      '-c', 'maintenance.auto=false', '-c', 'init.templateDir=' + emptyHooks, ...args,
    ], {
      cwd, env: { ...env, ...extra }, input, windowsHide: true, timeout: 120000, maxBuffer: 32 * 1024 * 1024,
    });
    if (result.error) throw result.error;
    if (result.status !== 0) {
      // Avoid recording author paths, unknown filenames or patch contents.
      if (process.env.MAKENOVEL_REHEARSAL_GIT_DIAGNOSTICS === '1') console.error(result.stderr.toString('utf8').trimEnd());
      throw new Error(`git ${args.find(arg => !arg.startsWith('-'))} failed (${result.status ?? result.signal})`);
    }
    return result.stdout;
  }
  const git = (...args) => bytes(...args).toString('utf8').trimEnd();
  git.bytes = bytes;
  return git;
}

function compatibility(bytes) {
  const matches = [...bytes.toString('utf8').matchAll(/^export const RUNTIME_COMPATIBILITY_ID = '([^']+)';\r?$/gm)];
  check(matches.length === 1 && /^makenovel-webgal-save-v1:[0-9a-f]{40}$/.test(matches[0][1]), 'Missing compatibility ID.');
  return matches[0][1];
}

async function inputs(root, git) {
  await plain(root);
  check(samePath(git(root, ['rev-parse', '--show-toplevel']), root), 'The project must be its own Git checkout.');
  const lock = await file(path.join(root, 'upstream.lock.json'));
  const modules = await file(path.join(root, '.gitmodules'));
  const data = readJSON(lock);
  check(data.schemaVersion === 1 && Array.isArray(data.upstreams) && data.upstreams.length === 2,
    'Expected two locked source repositories.');
  const runtimeCompatibilityId = compatibility(await file(path.join(root, manifestSource)));
  check(compatibility(git.bytes(root, ['show', 'HEAD:' + manifestSource])) === runtimeCompatibilityId,
    'Compatibility ID changed in the main repository.');
  const sources = [];
  for (const [name, slug] of Object.entries(targets)) {
    const item = data.upstreams.find(entry => entry.name === name);
    const relative = `vendor/${name}`;
    check(item?.path === relative && item.repository === `https://github.com/OpenWebGAL/${name}.git` &&
      validId.test(item.commit) && validHash.test(item.baseLockSha256) && validHash.test(item.lockSha256),
    `${name}: invalid upstream identity or dependency lock.`);
    const base = item.commit;
    const source = path.join(root, relative);
    await plain(source);
    const moduleValue = key => git(root, ['config', '--no-includes', '--file', '.gitmodules', '--get', `submodule.${relative}.${key}`]);
    check(moduleValue('path') === relative && moduleValue('url') === item.repository &&
      git(root, ['ls-tree', 'HEAD', '--', relative]) === `160000 commit ${base}\t${relative}` &&
      git(root, ['ls-files', '--stage', '--', relative]) === `160000 ${base} 0\t${relative}`,
    `${name}: submodule path, URL or gitlink differs from the lock.`);
    check(samePath(git(source, ['rev-parse', '--show-toplevel']), source) &&
      git(source, ['rev-parse', 'HEAD']) === base &&
      git(source, ['config', '--local', '--no-includes', '--get', 'remote.origin.url']) === item.repository,
    `${name}: vendor checkout differs from locked source identity.`);
    const index = git(source, ['rev-parse', '--path-format=absolute', '--git-path', 'index']);
    const indexHash = sha(await file(index));
    check(!git(source, ['diff', '--cached', '--no-ext-diff', '--no-textconv', '--name-only', 'HEAD', '--']),
      `${name}: staged vendor changes are not part of this rehearsal.`);

    const folder = `patches/${slug}`;
    const directory = path.join(root, folder);
    await plain(directory);
    const bytes = await file(path.join(directory, 'manifest.json'));
    const manifest = readJSON(bytes);
    check(manifest.baseCommit === base && Array.isArray(manifest.patches) && manifest.patches.length > 0,
      `${name}: patch base or list is invalid.`);
    const names = new Set();
    const patches = [];
    const untracked = new Set(split(git.bytes(root, ['ls-files', '--others', '--exclude-standard', '-z', '--', folder])));
    for (const entry of manifest.patches) {
      const name = entry.file;
      check(typeof name === 'string' && /^[a-z0-9][\w.-]*\.patch$/i.test(name) &&
        !names.has(name.toLowerCase()) && validHash.test(entry.sha256), 'Unsafe or duplicate patch entry.');
      names.add(name.toLowerCase());
      const bytes = await file(path.join(directory, name));
      check(sha(bytes) === entry.sha256.toLowerCase(), `Patch SHA-256 mismatch: ${name}`);
      patches.push({ file: name, sha256: sha(bytes), untracked: untracked.has(folder + '/' + name), bytes });
    }
    const present = await fs.readdir(directory, { withFileTypes: true });
    check(present.every(entry => entry.isFile() && (entry.name === 'manifest.json' ||
      patches.some(item => item.file === entry.name))), `${name}: unregistered patch directory entry.`);
    sources.push({
      name, slug, path: relative, repository: item.repository, baseCommit: base,
      baseTree: git(source, ['rev-parse', base + '^{tree}']), indexHash,
      baseLockSha256: item.baseLockSha256.toLowerCase(), lockSha256: item.lockSha256.toLowerCase(),
      manifest: folder + '/manifest.json', manifestSha256: sha(bytes), patches,
    });
  }
  return {
    rootCommit: git(root, ['rev-parse', 'HEAD']), lockSha256: sha(lock), modulesSha256: sha(modules),
    runtimeCompatibilityId, sources,
  };
}

function entries(git, repo, tree) {
  const records = split(git.bytes(repo, ['ls-tree', '-r', '-z', tree]));
  const files = new Map();
  for (const record of records) {
    const match = /^(100644|100755) blob ([0-9a-f]{40})\t([^\r\n\t"\\]+)$/.exec(record);
    check(match && !match[3].split('/').some(part => !part || /^(?:\.{1,2}|\.git)$/i.test(part)),
      'Only ordinary, portable source files can be compared.');
    files.set(match[3], { mode: match[1], oid: match[2] });
  }
  return files;
}

// The actual vendor directory is never a source of objects. Enumerate
// non-ignored additions first, then hash *only* the reviewed inventory, using
// Git's text normalization. No git add, even with a temporary vendor index.
async function compareSource(git, root, repo, item, expectedTree) {
  const source = path.join(root, item.path);
  const base = entries(git, repo, item.baseTree);
  const expected = entries(git, repo, expectedTree);
  const extra = split(git.bytes(source, ['ls-files', '--others', '--exclude-standard', '-z', '--']));
  const additions = [...expected.keys()].filter(name => !base.has(name));
  const expectedAdded = new Set(additions);
  check(extra.length === additions.length && extra.every(name => expectedAdded.has(name)),
    `${item.name}: untracked vendor files differ from the reviewed additions.`);
  const dirs = new Set();
  const fileMode = git(source, ['config', '--type=bool', '--get', 'core.filemode']) === 'true';
  for (const name of new Set([...base.keys(), ...expected.keys()])) {
    const filename = path.join(source, name);
    const entry = await stat(filename);
    if (!expected.has(name)) {
      check(!entry, `${item.name}: deleted source paths are still present.`);
      continue;
    }
    const parent = path.dirname(filename);
    if (!dirs.has(parent)) { await plain(parent); dirs.add(parent); }
    check(entry?.isFile(), `${item.name}: missing or non-ordinary reviewed source file.`);
    const mode = fileMode ? ((entry.mode & 0o100) ? '100755' : '100644') : (base.get(name)?.mode ?? '100644');
    check(mode === expected.get(name).mode, `${item.name}: file mode differs from reviewed tree.`);
  }
  const names = [...expected.keys()];
  const hashes = git(source, [`--git-dir=${repo}`, `--work-tree=${source}`, 'hash-object', '--stdin-paths'],
    names.join('\n') + '\n').split(/\r?\n/);
  check(hashes.length === names.length && names.every((name, i) => hashes[i] === expected.get(name).oid),
    `${item.name}: working files differ from the reviewed tree.`);
  check(sha(await file(path.join(source, 'yarn.lock'))) === item.lockSha256,
    `${item.name}: vendor dependency lock bytes differ.`);
  return { tree: expectedTree, files: names.length, untrackedAdditions: additions.length };
}

function replay(git, repo, item) {
  const mapping = [];
  let parent = item.baseCommit;
  let previous = item.baseTree;
  git(repo, ['read-tree', parent]);
  const epoch = Number(git(repo, ['show', '-s', '--format=%ct', parent]));
  for (const { bytes, ...patch } of item.patches) {
    try {
      const apply = ['apply', '--cached', '--binary', '--whitespace=nowarn'];
      git(repo, [...apply, '--check', '-'], bytes);
      git(repo, [...apply, '-'], bytes);
      const tree = git(repo, ['write-tree']);
      check(validId.test(tree) && previous !== tree, 'A patch must change the tree.');
      const date = `${epoch + mapping.length + 1} +0000`;
      const message = `Rehearse ${item.name} / ${patch.file}\n\nPatch-SHA256: ${patch.sha256}\nUpstream: ${item.baseCommit}\n`;
      const commit = git(repo, ['commit-tree', tree, '-p', parent], message, {
        GIT_AUTHOR_NAME: 'MakeNovel Rehearsal', GIT_AUTHOR_EMAIL: 'rehearsal@makenovel.invalid', GIT_AUTHOR_DATE: date,
        GIT_COMMITTER_NAME: 'MakeNovel Rehearsal', GIT_COMMITTER_EMAIL: 'rehearsal@makenovel.invalid', GIT_COMMITTER_DATE: date,
      });
      check(validId.test(commit), 'Commit creation failed.');
      mapping.push({ ...patch, parent, commit, tree });
      parent = commit;
      previous = tree;
    } catch (error) { throw new Error(`${patch.file}: ${error.message}`); }
  }
  return mapping;
}

function reverse(git, repo, item, mapping) {
  let tree;
  for (let index = mapping.length - 1; index >= 0; index--) {
    const patch = item.patches[index];
    git(repo, ['apply', '--cached', '--reverse', '--binary', '--whitespace=nowarn', '-'], patch.bytes);
    tree = git(repo, ['write-tree']);
    check(tree === (mapping[index - 1]?.tree ?? item.baseTree), `Reverse tree mismatch: ${patch.file}`);
  }
  git(repo, ['read-tree', mapping.at(-1).tree]);
  return tree;
}

async function independent(git, repo) {
  const objects = git(repo, ['rev-parse', '--path-format=absolute', '--git-path', 'objects']);
  check(!await stat(path.join(objects, 'info/alternates')), 'Object alternates are not independent.');
  git(repo, ['fsck', '--connectivity-only', '--no-reflogs']);
}

// Import exactly one snapshot, including its original tree and commit IDs.
// pack-objects receives an explicit set of object IDs, never a local ref or
// a revision range. pack-objects writes only into the new bare repository.
async function seedSnapshot(git, source, repo, item) {
  const records = split(git.bytes(source, ['ls-tree', '-r', '-t', '-z', item.baseCommit]));
  const objects = new Set([item.baseCommit, item.baseTree]);
  for (const entry of records) {
    const match = /^(?:040000 tree|100(?:644|755) blob) ([0-9a-f]{40})\t/.exec(entry);
    check(match, 'Unexpected object in locked snapshot.');
    objects.add(match[1]);
  }
  await fs.writeFile(path.join(repo, 'shallow'), item.baseCommit + '\n', { flag: 'wx' });
  const prefix = path.join(repo, 'objects/pack/pack');
  const pack = git(source, ['pack-objects', '--quiet', '--no-reuse-delta', prefix], [...objects].join('\n') + '\n');
  check(validId.test(pack), 'Failed to pack the locked snapshot.');
  const copied = git(repo, ['cat-file', '--batch-all-objects', '--batch-check=%(objectname)']).split(/\r?\n/);
  check(copied.length === objects.size && copied.every(name => objects.has(name)), 'Unexpected snapshot object inventory.');
  return objects.size;
}

// A bundle carries the branch without Git's shell-based upload-pack or any
// remote endpoint. Bundles do not record shallow boundaries. Supply only the
// independently verified lock commit as the clone's boundary before fsck.
export async function cloneBundle(git, work, bundle, item, clone, checkout) {
  const template = await fs.mkdtemp(path.join(work, 'shallow-'));
  check(validId.test(item.baseCommit) && item.branch === 'codex/makenovel-' + item.slug, 'Unexpected bundle identity.');
  await fs.writeFile(path.join(template, 'shallow'), item.baseCommit + '\n', { flag: 'wx' });
  check(sha(await file(bundle)) === item.bundleSha256, 'Local Git bundle changed.');
  git(work, ['clone', '--template=' + template, ...(checkout ? [] : ['--no-checkout']),
    '--no-tags', '--single-branch', '--branch', item.branch, '--', bundle, clone]);
  await independent(git, clone);
  check((await file(path.join(clone, '.git/shallow'))).toString('ascii') === item.baseCommit + '\n' &&
    git(clone, ['rev-list', '--max-parents=0', 'HEAD']) === item.baseCommit, 'Unexpected cloned history boundary.');
}

async function restore(git, clone, commit, tree, lock) {
  git(clone, ['checkout', '--detach', '--quiet', commit]);
  check(git(clone, ['rev-parse', 'HEAD']) === commit && git(clone, ['write-tree']) === tree &&
    !git(clone, ['status', '--porcelain=v1', '--untracked-files=all']) &&
    sha(await file(path.join(clone, 'yarn.lock'))) === lock, 'Clone checkout or dependency lock differs.');
  return { commit, tree, lockSha256: lock, clean: true };
}

async function rehearseOne(git, root, work, item, compatibilityId) {
  const source = path.join(root, item.path);
  const repo = path.join(work, item.slug + '.git');
  const clone = path.join(work, item.slug + '-clone');
  const branch = 'codex/makenovel-' + item.slug;
  git(work, ['init', '--bare', '--initial-branch=' + branch, repo]);
  const baseObjects = await seedSnapshot(git, source, repo, item);
  check(git(repo, ['rev-parse', item.baseCommit + '^{tree}']) === item.baseTree &&
    sha(git.bytes(repo, ['show', item.baseCommit + ':yarn.lock'])) === item.baseLockSha256,
  `${item.name}: base tree or dependency lock differs.`);
  const mapping = replay(git, repo, item);
  const tip = mapping.at(-1);
  check(sha(git.bytes(repo, ['show', tip.commit + ':yarn.lock'])) === item.lockSha256,
    `${item.name}: replayed dependency lock differs.`);
  if (item.name === 'WebGAL') {
    check(compatibility(git.bytes(repo, ['show', tip.commit + ':' + runtimePath])) === compatibilityId,
      'Runtime and seal tool compatibility IDs differ.');
  }
  const sourceBefore = await compareSource(git, root, repo, item, tip.tree);
  const reversedTree = reverse(git, repo, item, mapping);
  git(repo, ['update-ref', 'refs/heads/' + branch, tip.commit]);
  await independent(git, repo);
  const bundle = path.join(work, item.slug + '.bundle');
  git(repo, ['bundle', 'create', bundle, 'refs/heads/' + branch]);
  const bundleSha256 = sha(await file(bundle));
  await cloneBundle(git, work, bundle, { ...item, branch, bundleSha256 }, clone, false);
  check(git(clone, ['rev-parse', 'HEAD']) === tip.commit &&
    git(clone, ['rev-list', '--reverse', item.baseCommit + '..HEAD']).split(/\r?\n/).join() === mapping.map(row => row.commit).join(),
  `${item.name}: clone history differs from the patch chain.`);
  const cloned = await restore(git, clone, tip.commit, tip.tree, item.lockSha256);
  const rollback = await restore(git, clone, item.baseCommit, item.baseTree, item.baseLockSha256);
  return {
    ...item, patches: mapping, baseObjects, bundleSha256, branch, tip: tip.commit, tree: tip.tree, reversedTree,
    independentObjects: true, sourceBefore, cloned, rollback,
  };
}

/** Callable with a synthetic fixture root for tests. The CLI has no destination override. */
export async function rehearse(root) {
  root = path.resolve(root);
  await plain(root);
  const scratch = path.join(root, '.scratch');
  if (!await stat(scratch)) await fs.mkdir(scratch);
  await plain(scratch);
  const work = await fs.mkdtemp(path.join(scratch, 'fork-rehearsal-'));
  const emptyConfig = path.join(work, 'empty.config');
  const emptyHooks = path.join(work, 'no-hooks');
  await fs.writeFile(emptyConfig, '', { flag: 'wx' });
  await fs.mkdir(emptyHooks);
  const git = localGit(emptyConfig, emptyHooks);
  const report = {
    schemaVersion: 1, status: 'failed', startedAt: new Date().toISOString(), git: git(root, ['--version']),
    offline: true, productBuildRun: false, sources: [],
  };
  const evidence = path.join(work, 'rehearsal.json');
  try {
    const { sources, ...meta } = await inputs(root, git);
    Object.assign(report, meta);
    for (const item of sources) {
      report.sources.push(await rehearseOne(git, root, work, item, meta.runtimeCompatibilityId));
    }
    for (const [index, item] of sources.entries()) {
      const result = report.sources[index];
      result.sourceAfter = await compareSource(git, root, path.join(work, item.slug + '.git'), item, result.tree);
    }
    const again = await inputs(root, git);
    const fingerprint = snapshot => sha(JSON.stringify(snapshot, (name, value) => name === 'bytes' ? undefined : value));
    check(fingerprint({ ...meta, sources }) === fingerprint(again), 'Sources, locks, indexes or patch bytes changed during rehearsal.');
    report.status = 'passed';
  } catch (error) {
    report.failure = error.code ? 'Local I/O failed: ' + error.code : error.message;
    throw new Error(`${report.failure}\nReport: ${evidence}`);
  } finally {
    report.finishedAt = new Date().toISOString();
    await fs.writeFile(evidence, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  }
  return { evidence, report };
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  try {
    check(process.argv.length === 2, 'Usage: node scripts/maintenance/rehearse-forks.mjs');
    const { evidence, report } = await rehearse(fileURLToPath(new URL('../../', import.meta.url)));
    for (const item of report.sources) console.log(`${item.name}: ${item.patches.length} patches, tree ${item.tree}, tip ${item.tip}`);
    console.log(`Offline rehearsal passed. Report: ${evidence}`);
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}

import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import fs from 'node:fs/promises';
import {
  inputs, compareSource, cloneBundle, localGit, plain, file, stat, sha, check, samePath,
} from './rehearse-forks.mjs';

export const root = fileURLToPath(new URL('../../', import.meta.url));
export const scratch = path.join(root, '.scratch');
export const workspaces = {
  webgal: ['parser', 'server', 'webgal'],
  terre: ['dev-server', 'editor-preview-protocol', 'origine2', 'terre2'],
};
const caches = new Set(['.cache', '.vite', '.vite-temp', '.vitest']);
const json = bytes => JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''));
export const readJSON = async filename => json(await file(filename));

export async function validatedReport(filename, prefix, expected) {
  const resolved = path.resolve(filename);
  const parent = path.dirname(resolved);
  check(path.basename(resolved) === expected && samePath(path.dirname(parent), scratch) &&
    new RegExp('^' + prefix + '-[A-Za-z0-9]{6}$').test(path.basename(parent)), 'Expected a rehearsal report beneath .scratch.');
  await plain(scratch);
  await plain(parent);
  const bytes = await file(resolved);
  const report = json(bytes);
  check(report.status === 'passed' && report.schemaVersion === 1 && report.offline === true, 'The previous phase did not pass.');
  return { report, parent, sha256: sha(bytes) };
}

export async function inspectDependencies(source, clone, slug, copy) {
  // Only workspace links declared by the reviewed checkout may be re-created.
  // Do not traverse links while walking the installed dependencies.
  const links = new Map();
  const directories = ['node_modules'];
  for (const folder of workspaces[slug]) {
    const relative = 'packages/' + folder;
    const pkg = await readJSON(path.join(clone, relative, 'package.json'));
    check(/^(@webgal\/)?[\w-]+$/.test(pkg.name), 'Invalid workspace package name.');
    links.set('node_modules/' + pkg.name, relative);
    if (await stat(path.join(source, relative, 'node_modules'))) directories.push(relative + '/node_modules');
  }
  const integrity = path.join(source, 'node_modules/.yarn-integrity');
  const marker = await file(integrity);
  const platform = [process.platform, process.arch, process.versions.modules].join('-');
  check(json(marker).systemParams === platform, 'Installed dependency architecture or Node ABI differs.');
  const digest = new Map();
  const pending = [];
  const linked = {};
  let size = 0;
  async function walk(relative) {
    const directory = path.join(source, relative);
    check((await stat(directory))?.isDirectory(), 'Unexpected dependency directory type.');
    if (copy) await fs.mkdir(path.join(clone, relative));
    for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
      if (caches.has(entry.name)) continue;
      const child = relative + '/' + entry.name;
      if (entry.isSymbolicLink()) {
        const workspace = links.get(child);
        check(workspace && samePath(await fs.realpath(path.join(source, child)), path.join(source, workspace)),
          'Unexpected dependency link. Only local Yarn workspaces can be linked.');
        const local = path.join(clone, workspace);
        await plain(local);
        // Create junctions in a separate, narrowly scoped step. A restricted
        // Windows environment may permit file copies but deny link creation.
        if (copy) check(!await stat(path.join(clone, child)), 'Unexpected dependency link destination.');
        else check(samePath(await fs.realpath(path.join(clone, child)), local), 'Dependency points outside the fresh clone.');
        linked[child] = workspace;
      } else if (entry.isDirectory()) await walk(child);
      else if (entry.isFile()) pending.push(child);
      else throw new Error('Unsupported dependency entry.');
    }
  }
  for (const directory of directories) {
    await plain(path.join(source, directory));
    await walk(directory);
  }
  check(Object.keys(linked).length === links.size, 'A Yarn workspace link is missing.');
  // Write brand-new ordinary files. No hardlinks, no package lifecycle hooks
  // and no borrowed build output from the original workspace.
  let next = 0;
  async function worker() {
    while (next < pending.length) {
      const relative = pending[next++];
      const src = path.join(source, relative);
      const dst = path.join(clone, relative);
      const info = await fs.lstat(src);
      check(info.isFile(), 'Dependency changed during inspection.');
      const data = await fs.readFile(src);
      check(data.length === info.size, 'Dependency size changed during inspection.');
      if (copy) await fs.writeFile(dst, data, { flag: 'wx', mode: info.mode & 0o777 });
      else check(info.nlink === 1, 'Linked dependency in the isolated build.');
      size += data.length;
      digest.set(relative, sha(data));
    }
  }
  await Promise.all(Array.from({ length: 8 }, worker));
  check(marker.equals(await file(integrity)), 'Yarn installation metadata changed during the copy.');
  return {
    platform, files: digest.size, bytes: size, linked, integritySha256: sha(marker),
    contentSha256: sha(JSON.stringify([...digest.keys()].sort().map(name => [name, digest.get(name)]))),
  };
}

async function copyYarn(work) {
  const cache = process.env.COREPACK_HOME || path.join(process.env.LOCALAPPDATA, 'node/corepack');
  const source = path.join(cache, 'v1/yarn/1.22.22');
  const dest = path.join(work, 'yarn');
  check((await readJSON(path.join(source, 'package.json'))).version === '1.22.22', 'Expected cached Yarn 1.22.22.');
  const hashes = {};
  for (const relative of ['package.json', 'bin/yarn.js', 'bin/yarn.cmd', 'lib/cli.js', 'lib/v8-compile-cache.js', 'LICENSE']) {
    const target = path.join(dest, relative);
    await fs.mkdir(path.dirname(target), { recursive: true });
    const bytes = await file(path.join(source, relative));
    await fs.writeFile(target, bytes, { flag: 'wx' });
    hashes[relative] = sha(bytes);
  }
  return { version: '1.22.22', hashes };
}

// Previous build outputs stay in the previous clone. Only the previously
// hashed installation is eligible for reuse, and only for the same lock,
// platform, Yarn, Node and complete set of workspace package manifests.
async function dependencySource(previous, source, clone) {
  if (!previous) return { sourceDir: path.join(root, source.path) };
  const record = previous.report.sources.find(item => item.slug === source.slug);
  const sourceDir = path.join(previous.parent, source.slug);
  await plain(sourceDir);
  check(record?.lockSha256 === source.lockSha256 && sha(await file(path.join(sourceDir, 'yarn.lock'))) === source.lockSha256,
    'Cannot reuse dependencies from a different lock file.');
  for (const relative of ['', ...workspaces[source.slug].map(dir => 'packages/' + dir)]) {
    const before = await file(path.join(sourceDir, relative, 'package.json'));
    check(before.equals(await file(path.join(clone, relative, 'package.json'))),
      'Cannot reuse dependencies with changed workspace package manifests.');
  }
  return { sourceDir, expected: record.dependencies };
}

export async function prepareBuild(filename, reuseFilename) {
  check(process.platform === 'win32' && process.versions.node.split('.')[0] === '22', 'Use Windows with Node.js 22.');
  const { report, parent, sha256 } = await validatedReport(filename, 'fork-rehearsal', 'rehearsal.json');
  const previous = reuseFilename && await validatedReport(reuseFilename, 'clone-build', 'clone-inputs.json');
  const work = await fs.mkdtemp(path.join(scratch, 'clone-build-'));
  console.log('Independent build workspace:', work);
  const empty = path.join(work, 'empty.config');
  const hooks = path.join(work, 'no-hooks');
  await fs.writeFile(empty, '', { flag: 'wx' });
  await fs.mkdir(hooks);
  const git = localGit(empty, hooks);
  const current = await inputs(root, git);
  for (const field of ['rootCommit', 'lockSha256', 'modulesSha256', 'runtimeCompatibilityId']) {
    check(report[field] === current[field], 'The source identity changed. Repeat the offline rehearsal.');
  }
  const plan = {
    schemaVersion: 1, status: 'failed', offline: true, dependenciesInstalled: false,
    rehearsal: path.basename(parent), rehearsalSha256: sha256, rootCommit: report.rootCommit,
    runtimeCompatibilityId: report.runtimeCompatibilityId, node: process.version, yarn: await copyYarn(work),
    sources: [], startedAt: new Date().toISOString(),
  };
  const output = path.join(work, 'clone-inputs.json');
  try {
    if (previous) {
      check(previous.report.node === plan.node && previous.report.runtimeCompatibilityId === plan.runtimeCompatibilityId &&
        JSON.stringify(previous.report.yarn) === JSON.stringify(plan.yarn), 'Dependency copy has incompatible tool identities.');
      plan.dependencySource = { clone: path.basename(previous.parent), inputsSha256: previous.sha256 };
    }
    for (const source of current.sources) {
      const item = report.sources.find(entry => entry.name === source.name);
      check(item?.slug === source.slug && item.manifestSha256 === source.manifestSha256 && item.baseCommit === source.baseCommit &&
        item.lockSha256 === source.lockSha256 && item.branch === 'codex/makenovel-' + source.slug &&
        item.patches.length === source.patches.length && item.patches.every((p, i) => p.sha256 === source.patches[i].sha256),
      'The reviewed patches changed. Repeat the offline rehearsal.');
      const clone = path.join(work, source.slug);
      await cloneBundle(git, work, path.join(parent, source.slug + '.bundle'), item, clone, true);
      check(git(clone, ['rev-parse', 'HEAD']) === item.tip && git(clone, ['write-tree']) === item.tree &&
        !git(clone, ['status', '--porcelain']) && sha(await file(path.join(clone, 'yarn.lock'))) === item.lockSha256,
      'Cloned revision differs from the reviewed rehearsal.');
      await compareSource(git, root, path.join(clone, '.git'), source, item.tree);
      console.log(`${item.name}: checked fresh clone at ${item.tip}. Copying installed dependencies...`);
      const { sourceDir, expected } = await dependencySource(previous, source, clone);
      const deps = await inspectDependencies(sourceDir, clone, source.slug, true);
      if (previous) {
        check(expected?.contentSha256 === deps.contentSha256 && expected.integritySha256 === deps.integritySha256,
          'Isolated dependency files no longer match the earlier copy.');
      }
      console.log(`${item.name}: ${deps.files} regular files, ${Object.keys(deps.linked).length} local workspaces.`);
      plan.sources.push({
        name: source.name, slug: source.slug, tree: item.tree, tip: item.tip, baseCommit: item.baseCommit,
        manifestSha256: item.manifestSha256, lockSha256: item.lockSha256, dependencies: deps,
      });
    }
    plan.status = 'passed';
  } catch (error) {
    plan.failure = error.message;
    throw error;
  } finally {
    plan.finishedAt = new Date().toISOString();
    await fs.writeFile(output, JSON.stringify(plan, null, 2) + '\n', { flag: 'wx' });
  }
  return output;
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  try {
    check(process.argv.length === 3 || (process.argv.length === 5 && process.argv[3] === '--dependencies-from'),
      'Usage: node scripts/maintenance/prepare-fork-build.mjs <rehearsal.json> [--dependencies-from <clone-inputs.json>]');
    console.log('Dependency copies ready. Link the local workspaces before building:', await prepareBuild(process.argv[2], process.argv[4]));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}

import { spawn } from 'node:child_process';
import { isUtf8 } from 'node:buffer';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { check, file, localGit, plain, samePath, sha, stat } from './rehearse-forks.mjs';
import { inspectDependencies, root, validatedReport } from './prepare-fork-build.mjs';

const engineOutput = 'packages/webgal/dist';
const template = 'packages/terre2/assets/templates/WebGAL_Template';
const parserOutput = 'packages/parser/build';
const editorOutputs = ['packages/origine2/dist', 'packages/terre2/dist', 'packages/editor-preview-protocol/dist'];
const locales = ['en', 'zhCn', 'ja', 'ko'].map(lang => 'packages/origine2/src/locales/' + lang + '.ts');
const digest = hashes => sha(JSON.stringify(Object.fromEntries(Object.keys(hashes).sort().map(key => [key, hashes[key]]))));

async function collect(directory, skip = '') {
  const records = {};
  async function enumerate(relative) {
    const base = path.join(directory, relative);
    for (const entry of await fs.readdir(base, { withFileTypes: true })) {
      const name = relative ? relative + '/' + entry.name : entry.name;
      if (name === skip) continue;
      if (entry.isDirectory()) await enumerate(name);
      else if (entry.isFile()) records[name] = sha(await fs.readFile(path.join(directory, name)));
      else throw new Error('A build output contains a link or unsupported file.');
    }
  }
  await plain(directory);
  await enumerate('');
  return records;
}

export function compareHashes(actual, expected) {
  const has = (object, key) => Object.hasOwn(object, key);
  return {
    exact: digest(actual) === digest(expected),
    matches: Object.keys(actual).filter(key => actual[key] === expected[key]).length,
    added: Object.keys(actual).filter(key => !has(expected, key)).sort(),
    missing: Object.keys(expected).filter(key => !has(actual, key)).sort(),
    changed: Object.keys(actual).filter(key => has(expected, key) && actual[key] !== expected[key]).sort(),
  };
}

// Yarn 1 uses cmd.exe for package scripts on Windows. Supply only the cached
// Yarn copy, the selected Node binary and Windows system directories. Ignore
// caller npm configuration, credentials, Node lookup paths and user profiles.
export async function environment(work, attempt = work) {
  const home = path.join(attempt, 'home');
  const temp = path.join(attempt, 'tmp');
  const guard = path.join(attempt, 'offline-build-guard.cjs');
  const system = process.env.SystemRoot;
  await fs.mkdir(home);
  await fs.mkdir(temp);
  const guardSource = await file(fileURLToPath(new URL('./offline-build-guard.cjs', import.meta.url)));
  await fs.writeFile(guard, guardSource, { flag: 'wx' });
  const env = {
    SystemRoot: system, WINDIR: system, SystemDrive: process.env.SystemDrive, OS: process.env.OS,
    PATHEXT: '.COM;.EXE;.BAT;.CMD', ComSpec: path.join(system, 'System32/cmd.exe'),
    Path: [path.join(work, 'yarn/bin'), path.dirname(process.execPath), path.join(system, 'System32'), system].join(';'),
    HOME: home, USERPROFILE: home, APPDATA: home, LOCALAPPDATA: home, TEMP: temp, TMP: temp, TMPDIR: temp,
    COREPACK_HOME: path.join(home, 'corepack'), COREPACK_ENABLE_NETWORK: '0',
    YARN_CACHE_FOLDER: path.join(home, 'cache'), YARN_GLOBAL_FOLDER: path.join(home, 'global'),
    YARN_OFFLINE: 'true', YARN_IGNORE_PATH: 'true', YARN_DISABLE_SELF_UPDATE_CHECK: '1',
    npm_config_cache: path.join(home, 'npm'), npm_config_offline: 'true', npm_config_update_notifier: 'false',
    CI: '1', NO_COLOR: '1', DISABLE_V8_COMPILE_CACHE: '1', GIT_ALLOW_PROTOCOL: 'file',
    GIT_CONFIG_GLOBAL: path.join(work, 'empty.config'), GIT_CONFIG_NOSYSTEM: '1', GIT_OPTIONAL_LOCKS: '0',
    MAKENOVEL_BUILD_ROOT: work,
    NODE_OPTIONS: `--no-global-search-paths --require="${guard.replaceAll('\\', '/')}"`,
  };
  return { env, guardSha256: sha(guardSource) };
}

async function runYarn(work, env, report, slug, name, args) {
  const command = [path.join(work, 'yarn/bin/yarn.js'), '--offline', '--non-interactive', '--no-progress', ...args];
  const step = { name, slug, args, log: name + '.log', startedAt: new Date().toISOString() };
  report.steps.push(step);
  console.log(`${name}: yarn ${args.join(' ')}`);
  const attempt = path.dirname(env.TEMP);
  const log = await fs.open(path.join(attempt, step.log), 'wx');
  try {
    step.exitCode = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, command, {
        env, cwd: path.join(work, slug), windowsHide: true, stdio: ['ignore', log.fd, log.fd],
      });
      child.on('error', reject);
      child.on('close', resolve);
    });
  } finally {
    await log.close();
    step.finishedAt = new Date().toISOString();
  }
  check(!await stat(path.join(attempt, 'network-attempts.txt')), 'The offline build blocked a network request.');
  check(!await stat(path.join(attempt, 'outside-write-attempts.txt')), 'The offline build blocked a file write.');
  check(step.exitCode === 0, `${name} failed. Inspect ${step.log} in this isolated workspace.`);
}

async function validateInputs(work, input, git) {
  check(input.node === process.version && input.yarn.version === '1.22.22' && input.sources.length === 2, 'Build tool identity changed.');
  const yarn = path.join(work, 'yarn');
  check(digest(await collect(yarn)) === digest(input.yarn.hashes), 'Yarn copy changed after preparation.');
  for (const slug of ['webgal', 'terre']) {
    const item = input.sources.find(source => source.slug === slug);
    const clone = path.join(work, slug);
    await plain(clone);
    await plain(path.join(clone, '.git'));
    check(item && samePath(git(clone, ['rev-parse', '--show-toplevel']), clone) &&
      git(clone, ['rev-parse', 'HEAD']) === item.tip && git(clone, ['write-tree']) === item.tree &&
      !git(clone, ['status', '--porcelain']) && sha(await file(path.join(clone, 'yarn.lock'))) === item.lockSha256,
    'Build clone changed after preparation.');
    for (const sub of slug === 'webgal' ? [engineOutput, parserOutput] : [...editorOutputs, ...locales]) {
      check(!await stat(path.join(clone, sub)), `Unexpected pre-existing build output: ${sub}`);
    }
    console.log(`${slug}: verifying copied dependency bytes and links...`);
    const deps = await inspectDependencies(clone, clone, slug, false);
    check(deps.contentSha256 === item.dependencies.contentSha256 && deps.integritySha256 === item.dependencies.integritySha256,
      `${slug}: copied dependencies differ from the preparation snapshot.`);
  }
}

async function synchronize(webgal, terre, work, engine, originalGame) {
  const from = path.join(webgal, engineOutput);
  const to = path.join(terre, template);
  await plain(to);
  const backup = path.join(work, 'before-sync');
  await fs.mkdir(backup);
  const names = [...new Set(Object.keys(engine).map(name => name.split('/')[0]))].sort();
  for (const name of ['index.html', 'webgal-engine.json', 'webgal-serviceworker.js', 'manifest.json', 'assets', 'icons']) {
    check(names.includes(name), 'Incomplete runtime output: ' + name);
  }
  // These paths belong to the disposable clone. Keep the upstream build's
  // template output for comparison, replacing only managed top-level items.
  for (const name of names) {
    const target = path.join(to, name);
    if (await stat(target)) await fs.rename(target, path.join(backup, name));
    await fs.cp(path.join(from, name), target, { recursive: true, force: false, errorOnExist: true });
  }
  const after = await collect(to, 'game');
  check(digest(after) === digest(engine), 'Cloned template did not receive the rebuilt engine.');
  const content = await collect(path.join(to, 'game'));
  check(digest(content) === digest(originalGame), 'Cloned template game was changed.');
  return { engineFiles: names, engineSha256: digest(engine), gameSha256: digest(content), gamePreserved: true };
}

async function editorHashes(terre) {
  const output = {};
  for (const directory of editorOutputs) {
    for (const [key, hash] of Object.entries(await collect(path.join(terre, directory)))) output[directory + '/' + key] = hash;
  }
  for (const name of locales) output[name] = sha(await file(path.join(terre, name)));
  for (const name of ['packages/origine2/dist/index.html', 'packages/terre2/dist/src/main.js',
    'packages/editor-preview-protocol/dist/cjs/index.js', 'packages/editor-preview-protocol/dist/esm/index.js']) {
    check(output[name], 'Missing rebuilt editor output: ' + name);
  }
  return output;
}

export function onlyLineEndings(left, right) {
  return isUtf8(left) && isUtf8(right) && !left.equals(right) &&
    left.toString('utf8').replaceAll('\r\n', '\n') === right.toString('utf8').replaceAll('\r\n', '\n');
}

// Keep the comparison inputs outside both clones. The source checkout can
// move on to another build before this offline run has finished. Never use
// a receipt to read a source path absent from the reviewed Git tree.
async function captureReferences(attempt, terre, git) {
  const refs = path.join(attempt, 'references');
  const lineEndings = {};
  const tracked = new Set(git(terre, ['ls-files', '-z']).split('\0').filter(Boolean));
  await fs.mkdir(refs);
  for (const name of ['runtime', 'editor']) {
    const filename = path.join(root, '.local/runtime-sync', name + '-build.json');
    if (!await stat(filename)) continue;
    const bytes = await file(filename);
    await fs.writeFile(path.join(refs, name + '.json'), bytes, { flag: 'wx' });
    if (name !== 'editor') continue;
    const baseline = JSON.parse(bytes.toString('utf8'));
    for (const [key, hash] of Object.entries(baseline.sources)) {
      if (!tracked.has(key)) continue;
      const filename = path.join(terre, key);
      if (!await stat(filename)) continue;
      const copy = await file(filename);
      if (sha(copy) === hash) continue;
      const current = path.join(root, 'vendor/WebGAL_Terre', key);
      if (!await stat(current)) continue;
      const original = await file(current);
      if (sha(original) === hash && onlyLineEndings(original, copy)) lineEndings[key] = sha(copy);
    }
    for (const [key, hash] of Object.entries(baseline.outputs)) {
      if (!/^packages\/origine2\/dist\/(?:assets\/index-[\w-]+\.js(?:\.gz)?|index\.html)$/.test(key)) continue;
      const current = path.join(root, 'vendor/WebGAL_Terre', key);
      if (!await stat(current)) continue;
      const content = await file(current);
      if (sha(content) === hash) await fs.writeFile(path.join(refs, path.basename(key)), content, { flag: 'wx' });
    }
  }
  return { refs, lineEndings, tracked };
}

// unplugin-info inserts one 'new Date(<milliseconds>)' in the JS entry.
// Recognize only that exact substitution, two valid gzip copies and the
// corresponding filename change in HTML. Preserve raw differences even then.
export function compareBuildTime(before, after) {
  function inspect({ js, gz, html, name, start, end }) {
    if (!isUtf8(js) || !isUtf8(html) || !gunzipSync(gz, { maxOutputLength: js.length }).equals(js)) return;
    const text = js.toString('utf8');
    const stamps = [...text.matchAll(/new Date\((\d{13})\)/g)];
    if (stamps.length !== 1 || !html.includes(name)) return;
    const time = Number(stamps[0][1]);
    if (!(time >= Date.parse(start) && time <= Date.parse(end))) return;
    return {
      time: new Date(time).toISOString(),
      js: sha(text.replace(stamps[0][0], 'new Date(BUILD_TIME)')),
      html: sha(html.toString('utf8').replaceAll(name, 'ENTRY_SCRIPT')),
    };
  }
  const first = inspect(before);
  const second = inspect(after);
  if (first && second && first.js === second.js && first.html === second.html && first.time !== second.time) {
    return { referenceTime: first.time, rebuiltTime: second.time, normalizedScriptSha256: first.js, normalizedHtmlSha256: first.html };
  }
}

async function explainTimeChange(terre, editor, baseline, refs, step, { added, missing, changed }) {
  const index = 'packages/origine2/dist/index.html';
  const isPair = names => names.length === 2 && /^packages\/origine2\/dist\/assets\/index-[\w-]+\.js$/.test(names[0]) &&
    names[1] === names[0] + '.gz';
  if (!isPair(added) || !isPair(missing) || changed.length !== 1 || changed[0] !== index) return;
  async function entry(key, original) {
    const read = async name => {
      const filename = original ? path.join(refs, path.basename(name)) : path.join(terre, name);
      if (!await stat(filename)) return;
      const bytes = await file(filename);
      if (sha(bytes) === (original ? baseline.outputs : editor)[name]) return bytes;
    };
    return {
      name: path.basename(key), js: await read(key), gz: await read(key + '.gz'), html: await read(index),
      start: original ? baseline.capturedAt : step.startedAt, end: original ? baseline.builtAt : step.finishedAt,
    };
  }
  const old = await entry(missing[0], true);
  const fresh = await entry(added[0], false);
  if (old.js && old.gz && old.html && fresh.js && fresh.gz && fresh.html) return compareBuildTime(old, fresh);
}

async function referenceReport(terre, engine, editor, { refs, lineEndings, tracked }, step) {
  const result = {};
  for (const name of ['runtime', 'editor']) {
    const filename = path.join(refs, name + '.json');
    if (!await stat(filename)) continue;
    const bytes = await file(filename);
    const baseline = JSON.parse(bytes.toString('utf8'));
    if (name === 'runtime') {
      result.runtime = { receiptSha256: sha(bytes), manifestSha256: baseline.source.patchManifestSha256,
        outputs: compareHashes(engine, baseline.engineFiles) };
    } else {
      const inputs = {};
      for (const key of Object.keys(baseline.sources)) {
        if (!tracked.has(key)) continue;
        if (await stat(path.join(terre, key))) inputs[key] = sha(await file(path.join(terre, key)));
      }
      const sourceDiff = compareHashes(inputs, baseline.sources);
      sourceDiff.lineEndingsOnly = sourceDiff.changed.filter(key => lineEndings[key] === inputs[key]);
      const outputs = compareHashes(editor, baseline.outputs);
      outputs.buildTimeOnly = await explainTimeChange(terre, editor, baseline, refs, step, outputs);
      result.editor = { receiptSha256: sha(bytes), inputs: sourceDiff, outputs };
    }
  }
  return result;
}

// Only accept exceptions proven by referenceReport from the two sets of bytes.
// A successful compile alone does not show that we rebuilt the reviewed editor.
export function checkReference({ runtime, editor }, runtimeManifest) {
  check(runtime?.outputs && editor?.inputs && editor.outputs, 'Both runtime and editor build receipts are required.');
  check(runtimeManifest && runtime.manifestSha256 === runtimeManifest, 'Runtime patch manifest differs from the build receipt.');
  check(runtime.outputs.exact && runtime.outputs.matches > 0, 'Rebuilt engine differs from the reference.');
  const { inputs, outputs } = editor;
  const explained = new Set(inputs.lineEndingsOnly);
  check(inputs.matches + explained.size > 0 && !inputs.added.length && !inputs.missing.length &&
    inputs.changed.every(name => explained.has(name)), 'Editor inputs differ beyond verified line endings.');
  check(outputs.matches > 0 && (outputs.exact || outputs.buildTimeOnly),
    'Editor outputs differ beyond the verified build time. Inspect build.json and references/.');
}

export async function rebuild(filename, { requireMatch = false } = {}) {
  const { report: input, parent: work, sha256 } = await validatedReport(filename, 'clone-build', 'clone-inputs.json');
  const attempt = await fs.mkdtemp(path.join(work, 'attempt-'));
  console.log('Build logs:', attempt);
  const output = path.join(attempt, 'build.json');
  const git = localGit(path.join(work, 'empty.config'), path.join(work, 'no-hooks'));
  const webgal = path.join(work, 'webgal');
  const terre = path.join(work, 'terre');
  const report = {
    schemaVersion: 1, status: 'failed', startedAt: new Date().toISOString(), inputsSha256: sha256,
    node: process.version, yarn: input.yarn.version, runtimeCompatibilityId: input.runtimeCompatibilityId,
    offline: true, installedFromRegistry: false, desktopBuilt: false, playerBuilt: false, requireMatch, steps: [],
  };
  try {
    await validateInputs(work, input, git);
    report.dependencyCopiesVerified = true;
    const references = await captureReferences(attempt, terre, git);
    if (requireMatch) {
      for (const name of ['runtime', 'editor']) {
        check(await stat(path.join(references.refs, name + '.json')), 'Missing ' + name + ' build receipt for --require-match.');
      }
    }
    const { env, guardSha256 } = await environment(work, attempt);
    report.networkGuardSha256 = guardSha256;
    const game = await collect(path.join(terre, template, 'game'));
    await runYarn(work, env, report, 'webgal', 'engine', ['build']);
    const parser = await collect(path.join(webgal, parserOutput));
    check(parser['cjs/index.cjs'] && parser['es/index.js'], 'Both WebGAL parser builds are required.');
    const engine = await collect(path.join(webgal, engineOutput), 'game');
    check(!git(webgal, ['status', '--porcelain']), 'Engine build changed tracked sources.');
    report.parser = parser;
    report.engine = engine;
    const editor = (name, workspace, action) => runYarn(work, env, report, 'terre', name, ['workspace', workspace, action]);
    await editor('extract', 'webgal-origine-2', 'exact-i18n');
    await editor('catalogs', 'webgal-origine-2', 'compile-i18n');
    await editor('frontend', 'webgal-origine-2', 'build');
    await editor('backend', 'webgal-terre-2', 'build');
    report.template = await synchronize(webgal, terre, attempt, engine, game);
    report.editor = await editorHashes(terre);
    check(!git(terre, ['status', '--porcelain']), 'Editor build changed tracked sources.');
    report.reference = await referenceReport(terre, engine, report.editor, references, report.steps.find(step => step.name === 'frontend'));
    if (requireMatch) checkReference(report.reference, input.sources.find(item => item.slug === 'webgal')?.manifestSha256);
    report.status = 'passed';
  } catch (error) {
    report.failure = error.message;
    throw error;
  } finally {
    report.finishedAt = new Date().toISOString();
    await fs.writeFile(output, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
    console.log('Build report:', output);
  }
  return report;
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  try {
    const requireMatch = process.argv[3] === '--require-match';
    check(process.argv.length === (requireMatch ? 4 : 3),
      'Usage: node scripts/maintenance/rebuild-forks.mjs <clone-inputs.json> [--require-match]');
    const report = await rebuild(process.argv[2], { requireMatch });
    console.log('Fresh build completed. Reference comparison:', JSON.stringify(report.reference, null, 2));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}

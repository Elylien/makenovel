/** Opt-in Windows fault test. Never installed in Studio or run by the normal export tests. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

const runner = 'resources/app/release-runner.mjs';
const dll = 'd3dcompiler_47.dll';
const digest = async name => createHash('sha256').update(await fs.readFile(name)).digest('hex');
const fixture = run => path.join(run, 'simulated-studio');

// Make a private copy with independent files. A real rejection while copying or
// verifying the package fails setup and cannot count as a simulated refusal.
export async function prepareCopyDenial(source, run) {
  const { verifyPackage } = await import('../../scripts/desktop/package-desktop.mjs');
  const root = fixture(run);
  const original = path.join(source, runner);
  const entry = path.join(root, runner);
  const before = await digest(original);
  assert.match(path.basename(run), /^run-[a-zA-Z0-9_-]+$/);
  assert.equal(path.basename(path.dirname(run)), 'studio-experience');
  await fs.mkdir(root);
  await fs.cp(source, root, {
    recursive: true, force: false, errorOnExist: true,
    filter: async file => {
      const stat = await fs.lstat(file);
      assert(!stat.isSymbolicLink() && (stat.isDirectory() || stat.isFile()), file);
      return true;
    },
  });
  const { files } = await verifyPackage(root);
  assert.equal(await digest(entry), before);
  await fs.rename(entry, entry + '.original.mjs');
  await fs.writeFile(entry, [
    `import { simulate } from ${JSON.stringify(import.meta.url)};`,
    `simulate(${JSON.stringify(run)});`,
    "await import('./release-runner.mjs.original.mjs');", '',
  ].join('\n'), { flag: 'wx' });
  return { original, before, root, files };
}

// This runs only in the disposable runner subprocess for a single request.
export function simulate(run) {
  assert.equal(path.resolve(process.argv[1]), path.join(fixture(run), runner));
  const input = JSON.parse(process.argv[2]);
  if (input.action !== 'publish' || !(input.kind === 'directory' || (input.kind === 'zip' && input.keepDirectory))) return;
  assert.equal(path.dirname(input.authorRoot), run);
  assert.equal(input.destination, path.join(run, 'release'));
  assert.equal(input.gameName, '练习项目');
  async function refuse(code, source, target) {
    const trace = { simulated: true, code, file: dll, src: source, dest: target, kind: input.kind, keepDirectory: input.keepDirectory };
    await fs.writeFile(path.join(run, 'simulated-' + code + '.json'), JSON.stringify(trace), { flag: 'wx' });
    throw Object.assign(new Error('Simulated ' + code + ' copyfile: ' + target), { syscall: 'copyfile', path: source, dest: target, code });
  }
  if (input.kind === 'directory') {
    const cp = fs.cp;
    fs.cp = async (src, dest, options = {}) => {
      if (path.dirname(dest) !== path.join(input.authorRoot, 'Exported_Games')) return cp(src, dest, options);
      fs.cp = cp;
      return cp(src, dest, { ...options, filter: async (from, to) => {
        if (from === path.join(src, dll) && to === path.join(dest, dll)) await refuse('EPERM', from, to);
        return !options.filter || await options.filter(from, to);
      } });
    };
  } else {
    const copy = fs.copyFile;
    fs.copyFile = async (src, target, options) => {
      if (path.basename(target) === dll && path.dirname(path.dirname(target)) === input.destination) {
        fs.copyFile = copy;
        await refuse('EACCES', src, target);
      }
      return copy(src, target, options);
    };
  }
}

export async function checkRefusal({ run, author, destination, filesBefore, code, notice }) {
  const trace = JSON.parse(await fs.readFile(path.join(run, 'simulated-' + code + '.json'), 'utf8'));
  assert(trace.simulated && trace.code === code && trace.file === dll);
  assert(notice.includes(dll) && notice.includes(code));
  const dir = path.dirname(trace.dest);
  const internal = code === 'EPERM';
  assert.equal(trace.kind, internal ? 'directory' : 'zip');
  assert.equal(path.dirname(dir), internal ? path.join(author, 'Exported_Games') : destination);
  for (const file of [trace.dest, dir + '.zip', path.join(dir, 'makenovel-export.json')]) {
    await assert.rejects(fs.stat(file), { code: 'ENOENT' });
  }
  if (internal) {
    assert.deepEqual(await fs.readdir(destination), filesBefore);
    const warning = await fs.readFile(path.join(dir, 'MAKENOVEL_EXPORT_INCOMPLETE.txt'), 'utf8');
    assert(warning.includes(code) && warning.includes('请勿运行或分发') && !warning.includes(run));
  } else {
    assert.equal(trace.keepDirectory, true);
    const warning = await fs.readFile(path.join(dir, 'MAKENOVEL_DELIVERY_INCOMPLETE.txt'), 'utf8');
    assert(warning.includes(dll) && warning.includes(code) && warning.includes('请勿运行或分发') && !warning.includes(run));
  }
  return { trace, notice, dir, names: await fs.readdir(dir) };
}

export async function checkRetry(result) {
  const { faults, zip, extracted, simulation: { original, before } } = result;
  assert.deepEqual(faults.map(item => item.trace.code), ['EPERM', 'EACCES']);
  assert.equal(await digest(original), before);
  assert.deepEqual((await fs.readdir(path.dirname(zip))).filter(f => f.endsWith('.zip')), [path.basename(zip)]);
  for (const { dir, names, trace } of faults) {
    assert.deepEqual(await fs.readdir(dir), names);
    assert.equal(await digest(path.join(extracted, dll)), await digest(trace.src));
  }
  await assert.rejects(fs.stat(path.join(extracted, 'MAKENOVEL_DELIVERY_INCOMPLETE.txt')), { code: 'ENOENT' });
  await assert.rejects(fs.stat(path.join(extracted, 'MAKENOVEL_EXPORT_INCOMPLETE.txt')), { code: 'ENOENT' });
}

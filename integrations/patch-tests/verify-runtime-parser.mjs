import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rmdir, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

// Check the parser in isolation. A private index uses the pinned upstream
// files and only the reviewed hunks that affect the parser. Never stage or
// restore the user's worktree, even when the comparison fails.
export async function verifyRuntimeParser(root) {
  const runtime = path.join(root, 'vendor/WebGAL');
  const patches = path.join(root, 'patches/webgal');
  const json = async file => JSON.parse(await readFile(file, 'utf8'));
  const lock = (await json(path.join(root, 'upstream.lock.json'))).upstreams.find(u => u.name === 'WebGAL');
  const manifest = await json(path.join(patches, 'manifest.json'));
  const folder = await mkdtemp(path.join(tmpdir(), 'makenovel-parser-'));
  const index = path.join(folder, 'index');
  const env = { ...process.env, GIT_INDEX_FILE: index };
  const git = (args, input) => execFileSync('git', args, { cwd: runtime, env, input, encoding: 'utf8', stdio: 'pipe' });
  const source = 'packages/parser/src';
  try {
    if (!lock || manifest.baseCommit !== lock.commit || git(['rev-parse', 'HEAD']).trim() !== lock.commit) {
      throw new Error('Runtime parser must use the locked WebGAL commit.');
    }
    git(['read-tree', lock.commit]);
    for (const { file, sha256 } of manifest.patches) {
      if (!/^\d{4}-[\w.-]+\.patch$/.test(file)) throw new Error('Invalid patch name: ' + file);
      const data = await readFile(path.join(patches, file));
      if (createHash('sha256').update(data).digest('hex') !== sha256) throw new Error('Patch digest changed: ' + file);
      if (data.includes(source + '/')) git(['apply', '--cached', '--binary', '--include=' + source + '/**', '-'], data);
    }
    const changes = git(['diff', '--no-ext-diff', '--name-only', '--', source]) +
      git(['ls-files', '--others', '--', source]);
    if (changes) throw new Error('Runtime parser differs from replayed patches:\n' + changes);
    return runtime;
  } finally {
    await unlink(index).catch(error => { if (error.code !== 'ENOENT') throw error; });
    await rmdir(folder);
  }
}

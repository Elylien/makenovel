import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildStoryRuntime } from './build-runtime.mjs';

let pending;
/** Development loader only. Packaged Studio replaces this with a fixed runtime.mjs import. */
export function loadRuntime() {
  return pending ??= (async () => {
    const result = await buildStoryRuntime();
    const bytes = result.outputFiles[0].contents, hash = createHash('sha256').update(bytes).digest('hex');
    const directory = fileURLToPath(new URL('../../.scratch/story-runner/', import.meta.url));
    await fs.mkdir(directory, { recursive: true });
    const filename = path.join(directory, `runtime-${hash}.mjs`);
    try { await fs.writeFile(filename, bytes, { flag: 'wx' }); }
    catch (error) { if (error.code !== 'EEXIST' || !Buffer.from(bytes).equals(await fs.readFile(filename))) throw error; }
    return import(pathToFileURL(filename).href);
  })();
}

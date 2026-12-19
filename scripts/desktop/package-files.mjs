import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';

const slash = value => value.replaceAll(path.sep, '/');
export const hash = bytes => createHash('sha256').update(bytes).digest('hex');
export const inside = (root, filename) => {
  const relative = path.relative(root, filename);
  return relative !== '' && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
};

export function adaptGameManifest(manifestBytes) {
  const parserLine = "path.join(REPO_ROOT, 'vendor/WebGAL/packages/parser/build/cjs/index.cjs')";
  const source = manifestBytes.toString('utf8');
  if (!source.includes(parserLine)) throw new Error('Review the native manifest parser packaging adapter after its source changed.');
  return source.replace(parserLine, "fileURLToPath(new URL('./native-parser/index.cjs', import.meta.url))");
}

export async function listFiles(root, filter = () => true) {
  const result = [];
  async function walk(directory) {
    for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
      const filename = path.join(directory, entry.name);
      const relative = slash(path.relative(root, filename));
      if (!filter(relative, entry)) continue;
      if (entry.isSymbolicLink()) throw new Error(`Linked file tree is not supported: ${filename}`);
      if (entry.isDirectory()) await walk(filename);
      else if (entry.isFile()) result.push(relative);
      else throw new Error(`Unsupported filesystem entry: ${filename}`);
    }
  }
  await walk(root);
  return result.sort();
}

import fs from 'node:fs/promises';
import path from 'node:path';

// Build tools listed as dependencies upstream. They are not part of the page.
const buildOnly = new Set(['sass', 'vite-plugin-package-version', 'postcss', '@codingame/monaco-vscode-rollup-vsix-plugin']);
const read = async file => JSON.parse(await fs.readFile(file, 'utf8'));

// Follow Node's lookup, so nested versions are found as well.
async function locate(name, from, stop) {
  for (let dir = from; ; dir = path.dirname(dir)) {
    const folder = path.join(dir, 'node_modules', name);
    if (await fs.stat(path.join(folder, 'package.json')).catch(() => null)) return folder;
    if (dir === stop || dir === path.dirname(dir)) return null;
  }
}

export const engineLicenses = webgal => bundledLicenses(webgal, 'packages/webgal', 'the MakeNovel player engine (WebGAL)');
export const editorLicenses = terre => bundledLicenses(terre, 'packages/origine2', 'the MakeNovel editor (WebGAL Terre)');

// License texts of the runtime dependencies of a bundled page, as installed for
// the build. May include packages that the bundler dropped, never fewer.
async function bundledLicenses(workspace, packageName, title) {
  const start = path.join(workspace, packageName);
  const found = new Map();
  const queue = [[start, (await read(path.join(start, 'package.json'))).dependencies, {}]];
  while (queue.length) {
    const [from, required, optional] = queue.shift();
    for (const name of new Set([...Object.keys(required ?? {}), ...Object.keys(optional ?? {})])) {
      if (buildOnly.has(name)) continue;
      const folder = await locate(name, from, workspace);
      if (!folder) {
        if (required?.[name] && !optional?.[name]) throw new Error(`Bundled dependency is not installed: ${name}`);
        continue;
      }
      const meta = await read(path.join(folder, 'package.json'));
      const id = `${meta.name}@${meta.version}`;
      if (found.has(id)) continue;
      const texts = [];
      for (const file of (await fs.readdir(folder)).sort()) {
        if (/^(licen[cs]e|copying|notice)([.-].*)?$/i.test(file) && !/\.(js|ts|json)$/i.test(file)) {
          texts.push((await fs.readFile(path.join(folder, file), 'utf8')).replace(/\r\n?/g, '\n').trim());
        }
      }
      const license = typeof meta.license === 'string' ? meta.license : meta.license?.type ?? meta.licenses?.map(x => x.type).join(', ');
      if (!license && !texts.length) throw new Error(`Bundled dependency has no license information: ${id}`);
      const source = typeof meta.repository === 'string' ? meta.repository : meta.repository?.url ?? meta.homepage;
      const author = typeof meta.author === 'string' ? meta.author : meta.author?.name;
      found.set(id, { license, source, author, texts });
      queue.push([folder, meta.dependencies, meta.optionalDependencies]);
    }
  }
  const ids = [...found.keys()].sort((a, b) => (a < b ? -1 : 1));
  return `Runtime dependencies of ${title}\n\n` + ids.map(id => {
    const { license, source, author, texts } = found.get(id);
    return ['='.repeat(72), id, `License: ${license ?? 'see below'}`, author && `Author: ${author}`, source && `Source: ${source}`, '',
      texts.join('\n\n') || 'The package declares this license without including its text.', ''].filter(line => line !== undefined).join('\n');
  }).join('\n');
}

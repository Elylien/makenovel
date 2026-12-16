import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { check, plain, samePath, stat } from './rehearse-forks.mjs';
import { readJSON, validatedReport, workspaces } from './prepare-fork-build.mjs';

// Kept separate because creating a junction can require additional rights
// on Windows. Both ends must be inside the same newly prepared checkout.
export async function linkWorkspaces(filename) {
  check(process.platform === 'win32', 'Yarn workspace junctions are Windows-only.');
  const { parent, report } = await validatedReport(filename, 'clone-build', 'clone-inputs.json');
  const links = [];
  for (const [slug, packages] of Object.entries(workspaces)) {
    const clone = path.join(parent, slug);
    await plain(clone);
    const declared = report.sources.find(item => item.slug === slug)?.dependencies.linked;
    check(declared && Object.keys(declared).length === packages.length, 'Workspace inventory changed.');
    for (const folder of packages) {
      const target = path.join(clone, 'packages', folder);
      await plain(target);
      const { name } = await readJSON(path.join(target, 'package.json'));
      check(/^(@webgal\/)?[\w-]+$/.test(name) && declared['node_modules/' + name] === 'packages/' + folder,
        'Workspace name or path differs from the reviewed installation.');
      const link = path.join(clone, 'node_modules', name);
      await plain(path.dirname(link));
      const existing = await stat(link);
      if (existing) check(existing.isSymbolicLink() && samePath(await fs.realpath(link), target),
        'Refusing to replace an existing workspace path.');
      else links.push({ link, target });
    }
  }
  for (const { link, target } of links) {
    await fs.symlink(target, link, 'junction');
    check(samePath(await fs.realpath(link), target), 'Unexpected workspace redirect.');
  }
  return links.length;
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  try {
    check(process.argv.length === 3, 'Usage: node scripts/maintenance/link-fork-workspaces.mjs <clone-inputs.json>');
    console.log('Created local Yarn workspace links:', await linkWorkspaces(process.argv[2]));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}

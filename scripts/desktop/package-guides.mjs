import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import handbook from '../../desktop/help-window.cjs';

export const desktopGuides = [
  'DESKTOP_GUIDE.md', 'AI_AUTHORING.md', 'PERFORMANCE_PRESETS.md', 'RUNTIME_AI_BRANCH.md',
  'VOICE_PRODUCTION.md', 'PLAYER_FAVORITES.md', 'ROUTE_CHECKPOINTS.md',
];

// Both the Chinese guide beside the executable and the bundled tools' READMEs
// link to other guides. Keep one source, with repository-only material at the end.
export function renderGuide(name, markdown) {
  const [guide] = markdown.split('<!-- source-only -->');
  const edition = guide.trimEnd() + (guide.includes('\r\n') ? '\r\n' : '\n');
  const rootName = name === 'DESKTOP_GUIDE.md' ? '使用指南.md' : name;
  return [
    [rootName, edition.replaceAll('](DESKTOP_GUIDE.md', '](使用指南.md')
      .replaceAll('](../integrations/', '](resources/')],
    ['docs/' + name, edition.replaceAll('](../integrations/', '](../resources/')],
  ];
}

// Check what the reader actually receives. Source-only notes do not affect an
// offline guide. Keep verification of historical packages independent of HEAD.
export async function verifyCurrentGuides(kind, directory, root = fileURLToPath(new URL('../../', import.meta.url))) {
  if (kind !== 'desktop' && kind !== 'player') throw new Error('Expected desktop or player.');
  const source = name => readFile(path.join(root, name), 'utf8');
  const stale = [];
  let checked = 0;
  async function compare(target, content) {
    let current;
    try { current = await readFile(path.join(directory, target), 'utf8'); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (current !== content) stale.push(target);
    checked++;
  }
  if (kind === 'desktop') {
    for (const name of desktopGuides) {
      for (const [target, content] of renderGuide(name, await source('docs/' + name))) await compare(target, content);
    }
    for (const tool of ['author-tools', 'story-runner']) {
      await compare('resources/' + tool + '/README.md', await source('integrations/' + tool + '/README.md'));
    }
  }
  const hosts = kind === 'player' ? ['resources/desktop'] : [
    'resources/app', 'resources/services/terre/assets/templates/WebGAL_Electron_Template/resources/app',
  ];
  for (const name of ['help-window.cjs', ...handbook.HELP_FILES.map(file => 'help/' + file)]) {
    const content = await source('desktop/' + name);
    for (const host of hosts) await compare(host + '/' + name, content);
  }
  if (stale.length) throw new Error('Rebuild the package. Missing or outdated help files: ' + stale.join(', '));
  return checked;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const [kind, directory] = process.argv.slice(2);
  if (!directory) throw new Error('Expected <desktop|player> <package directory>.');
  console.log(JSON.stringify({ checked: await verifyCurrentGuides(kind, directory) }));
}

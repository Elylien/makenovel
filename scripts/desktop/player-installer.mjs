import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { listFiles } from './package-desktop.mjs';
import { verifyPlayer } from './package-player.mjs';

const exe = 'MakeNovel Player.exe';
const receipt = 'makenovel-player.json';
const BOM = '\ufeff'; // makensis reads scripts as ANSI without it.
const quote = value => '"' + value.replaceAll('$', '$$$$') + '"'; // names never contain quotes
const windows = name => name.replaceAll('/', '\\');

// File lists for player.nsi. The uninstaller only deletes these names, and the
// receipt goes last so an interrupted uninstall can still be recognised.
export function installerFiles(directory, version, files, bytes) {
  if (!/^\d+\.\d+\.\d+$/.test(version) || !files.includes(exe) || !files.includes(receipt)) {
    throw new Error('Expected a Windows player release.');
  }
  const ordered = [...files.filter(name => name !== receipt), receipt];
  const folders = new Set();
  for (const name of files) {
    if (name.split('/').some(part => !part || part === '.' || part === '..') || /[\\:*?"<>|\x00-\x1f]/.test(name)) {
      throw new Error(`Unsupported file name: ${name}`);
    }
    for (let dir = path.posix.dirname(name); dir !== '.'; dir = path.posix.dirname(dir)) folders.add(dir);
  }
  const deepest = [...folders].sort((a, b) => b.split('/').length - a.split('/').length || (a < b ? -1 : 1));
  const extract = [];
  let current;
  for (const name of [...files].sort((a, b) => {
    const [x, y] = [path.posix.dirname(a), path.posix.dirname(b)];
    return x < y ? -1 : x > y ? 1 : a < b ? -1 : 1;
  })) {
    const folder = path.posix.dirname(name);
    if (folder !== current) {
      extract.push(`SetOutPath ${folder === '.' ? '"$Stage"' : '"$Stage\\' + quote(windows(folder)).slice(1)}`);
      current = folder;
    }
    // A source path is read while compiling, where $ is not an escape.
    extract.push(`File "${path.win32.join(directory, windows(name))}"`);
  }
  const block = (head, lines) => `!macro ${head}\n${lines.map(line => '  ' + line).join('\n')}\n!macroend\n`;
  return `!define VERSION "${version}"\n!define SIZE_KB ${Math.ceil(bytes / 1024)}\n` +
    block('ExtractFiles', extract) +
    block('EachFile DO', ordered.map(name => `!insertmacro \${DO} ${quote(windows(name))}`)) +
    block('EachFolder DO', deepest.map(name => `!insertmacro \${DO} ${quote(windows(name))}`));
}

async function prepare(directory, work) {
  const { version } = await verifyPlayer(directory);
  const files = await listFiles(directory);
  let bytes = 0;
  for (const file of files) bytes += (await fs.stat(path.join(directory, file))).size;
  const license = await fs.readFile(path.join(directory, 'resources/notices/LICENSE.MakeNovel.txt'), 'utf8');
  const text = 'MakeNovel Player ' + version + '\n\n本安装程序为当前用户安装播放器，添加开始菜单快捷方式和 .mnpkg 打开方式。卸载后会保留作品和本机进度。其他组件许可见 resources/notices。\n\n' + license;
  await fs.writeFile(path.join(work, 'license.txt'), BOM + text.replace(/\r?\n/g, '\r\n'));
  await fs.writeFile(path.join(work, 'files.nsh'), BOM + installerFiles(directory, version, files, bytes));
  // makensis resolves includes and output beside the script.
  const script = await fs.readFile(new URL('./player.nsi', import.meta.url), 'utf8');
  await fs.writeFile(path.join(work, 'player.nsi'), BOM + script);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await prepare(path.resolve(process.argv[2]), path.resolve(process.argv[3]));
}

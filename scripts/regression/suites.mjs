import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { localBrowser } from '../../integrations/game-pack-tests/help-browser.cjs';

export const root = fileURLToPath(new URL('../../', import.meta.url));
export const groups = ['quick', 'full', 'windows'];
export const readJson = filename => JSON.parse(fs.readFileSync(filename, 'utf8').replace(/^\uFEFF/, ''));

// Aliases are resolved from package.json so existing individual runners stay authoritative.
// The three groups never invoke each other. Each inventory row executes at most once.
const entries = (group, names, needs = []) => names.split(' ').map(name => ({
  id: name === 'test' ? name : `test:${name}`, group, needs, type: 'tap',
}));
const ps = filename => ['pwsh', '-NoLogo', '-NoProfile', '-File', filename];
const fixtureNeeds = ['git', 'pwsh', 'webgal-source', 'terre-source', 'parser', 'terre', 'export-service',
  'runtime-receipt', 'editor-receipt', 'player-runtime', 'playwright', 'player'];
export const suites = [
  ...entries('quick', 'regression'),
  ...entries('quick', 'test manifest game-pack', ['parser']),
  ...entries('quick', 'identity documents branch-authoring desktop', ['parser', 'terre']),
  ...entries('quick', 'runtime-ai', ['webgal']),
  ...entries('quick', 'story-runner runtime-restore save-compatibility', ['webgal', 'terre', 'parser']),
  ...entries('quick', 'player-shell', ['shell']),

  ...entries('full', 'desktop-packaging'),
  ...entries('full', 'maintenance', ['git']),
  ...entries('full', 'multiwindow-preview template-preview', ['webgal', 'terre', 'protocol']),
  ...entries('full', 'config-editor author-input source-input graph-input director', ['terre']),
  ...entries('full', 'export-integrity fault-recovery', ['terre', 'protocol']),
  ...entries('full', 'performance-presets author-tools short-story integrated-story', ['webgal', 'terre', 'parser']),
  ...entries('full', 'voice-production voiced-edition', ['terre', 'parser']),
  ...entries('full', 'save-backup save-storage save-initialization save-import save-import-ui save-ui', ['webgal', 'parser']),
  ...entries('full', 'preview-notice menu-lifecycle perform-lifecycle audio-lifecycle stage-exit resource-lifecycle playback-modes player-hotkey flowchart-readiness favorites favorites-ui', ['webgal']),
  ...entries('full', 'stage-demo director-demo director-insertion-demo director-navigation-demo director-structure-demo director-timing-demo background-transition-demo figure-transition-demo animation-demo playback-demo player-library-demo audio-acceptance', ['parser']),
  { id: 'scene-preview', group: 'full', type: 'tap', needs: ['terre'], command: ['node', 'integrations/scene-preview-tests/run-tests.mjs'] },
  ...['test:editor', 'test:editor-e2e'].map(id => ({ id, group: 'full', type: 'jest', needs: ['terre', 'protocol'] })),
  { id: 'baseline:test', group: 'full', type: 'vitest', needs: ['webgal', 'webgal-source', 'corepack', 'git'] },
  { id: 'test:patches', group: 'full', type: 'patches', needs: ['git', 'terre-source'] },
  ...['WebGAL', 'WebGAL_Terre'].map((target, i) => ({
    id: i ? 'replay-terre' : 'replay-webgal', group: 'full', type: 'replay', target,
    needs: ['git', i ? 'terre-source' : 'webgal-source'],
    command: [...ps('integrations/patch-tests/Test-RuntimePatchReplay.ps1'), '-Target', target],
  })),
  { id: 'runtime-build', group: 'full', type: 'runtime-build', needs: ['runtime-receipt', 'git'],
    command: [...ps('scripts/Sync-Runtime.ps1'), '-Action', 'Check'] },
  { id: 'editor-build', group: 'full', type: 'verified', needs: ['editor-receipt'],
    command: ['node', 'scripts/desktop/editor-build-receipt.mjs', 'check'] },
  ...entries('full', 'asset-volume release-formats', ['terre', 'editor-receipt']),

  ...entries('windows', 'help-layout delivery-check', ['local-browser']),
  ...entries('windows', 'project-files-native', ['studio-runtime']),
  ...['studio', 'player'].map(mode => ({
    id: `test:save-import-native-${mode}`, group: 'windows', type: 'native-storage',
    alias: 'test:save-import-native', args: [`--runtime=${mode}`],
    needs: ['webgal', `${mode}-runtime`, ...(mode === 'studio' ? ['studio-receipt'] : [])],
  })),
  { id: 'desktop:verify', group: 'windows', type: 'verified', needs: ['studio'], args: ['-PackagePath', '@studio'] },
  { id: 'player:verify', group: 'windows', type: 'verified', needs: ['player'], args: ['@player'] },
  { id: 'installer', group: 'windows', type: 'installer', needs: ['player', 'installer'], includes: ['player:verify'],
    command: [...ps('integrations/game-pack-tests/Verify-Installer.ps1'), '-PackagePath', '@player'] },
  { id: 'game:verify-pack', group: 'windows', type: 'pack', needs: ['pack', 'parser'], args: ['@pack'] },
  { id: 'standalone', group: 'windows', type: 'standalone', needs: ['game'],
    command: [...ps('integrations/windows-export/Verify-Package.ps1'), '-PackagePath', '@game'] },
  { id: 'test:game-pack-native', group: 'windows', type: 'windows', needs: ['player', 'studio', 'parser', 'playwright'],
    args: ['@player', '@studio'], after: ['desktop:verify', 'player:verify'] },
  { id: 'test:studio-experience-native', group: 'windows', type: 'windows', evidenceDir: 'studio-experience',
    scenarios: ['experience'], zipOnlyScenario: 'experience-zip-only', needs: ['studio', 'player', 'playwright', 'local-browser'], port: '4897',
    args: ['@studio', '@player'], after: ['desktop:verify', 'player:verify'] },
  { id: 'test:studio-production-native', group: 'windows', type: 'windows', evidenceDir: 'studio-experience',
    scenarios: ['production'], alias: 'test:studio-experience-native', needs: ['studio', 'player', 'playwright'], port: '4897',
    args: ['@studio', '--production', '@player'], after: ['desktop:verify', 'player:verify'] },
  { id: 'test:studio-blank-native', group: 'windows', type: 'windows', evidenceDir: 'studio-experience',
    scenarios: ['blank'], alias: 'test:studio-experience-native', needs: ['studio', 'player', 'playwright'], port: '4897',
    args: ['@studio', '--blank', '@player'], after: ['desktop:verify', 'player:verify'] },
  { id: 'test:studio-templates-native', group: 'windows', type: 'windows', evidenceDir: 'studio-experience',
    scenarios: ['templates'], alias: 'test:studio-experience-native', needs: ['studio', 'playwright'], port: '4897',
    args: ['@studio', '--templates'], after: ['desktop:verify'] },
  { id: 'test:studio-json-native', group: 'windows', type: 'windows', evidenceDir: 'studio-experience',
    scenarios: ['json'], alias: 'test:studio-experience-native', needs: ['studio', 'player', 'playwright'], port: '4897',
    args: ['@studio', '--json', '@player'], after: ['desktop:verify', 'player:verify'] },
  { id: 'test:studio-flowchart-native', group: 'windows', type: 'windows', evidenceDir: 'studio-experience',
    scenarios: ['flowchart'], zipOnlyScenario: 'flowchart-zip-only', alias: 'test:studio-experience-native', needs: ['studio', 'player', 'playwright'], port: '4897',
    args: ['@studio', '--flowchart', '@player'], after: ['desktop:verify', 'player:verify'] },
  { id: 'test:studio-custom-native', group: 'windows', type: 'windows', evidenceDir: 'studio-experience',
    scenarios: ['custom-engine'], zipOnlyScenario: 'custom-engine-zip-only', alias: 'test:studio-experience-native', needs: ['studio', 'playwright', 'pwsh'], port: '4897',
    args: ['@studio', '--custom-engine'], after: ['desktop:verify'] },
  ...['progress', 'calls', 'favorites'].map(mode => ({
    id: `test:player-${mode}-native`, alias: 'test:player-progress-native', group: 'windows', type: 'windows',
    evidenceDir: 'close-windows', scenarios: [mode], hosts: ['player', 'standalone'], needs: fixtureNeeds, after: ['player:verify'],
    args: ['@player', '--export', ...(mode === 'progress' ? [] : ['--' + mode])],
  })),
  { id: 'test:runtime-ai-native', group: 'windows', type: 'windows', evidenceDir: 'runtime-ai-native',
    scenarios: ['standalone-branch', 'standalone-dialogue', 'player-dialogue', 'player-story'], needs: fixtureNeeds,
    args: ['--fixture', '@player'], after: ['player:verify'] },
];

// The runner is serial. Expose the resources that also conflict with separate builds and jobs.
export function sharedResources(suite) {
  const resources = new Set();
  if (suite.needs.includes('parser')) resources.add('packages/parser/build');
  if (suite.needs.includes('protocol')) resources.add('editor-preview-protocol/dist');
  if (suite.needs.some(key => ['shell', 'player-runtime'].includes(key))) resources.add('.scratch/windows-export/upstream-shell');
  if (suite.id === 'test:documents') resources.add('.scratch/scene-document-tests');
  if (['test:story-runner', 'test:author-tools'].includes(suite.id)) resources.add('.scratch/' + suite.id.slice(5));
  if (suite.group === 'windows' && (suite.id.includes('native') || suite.type === 'standalone')) resources.add('Electron');
  if (suite.type === 'windows' && suite.needs.includes('studio')) {
    resources.add('localhost:' + (process.env.MAKENOVEL_TEST_PORT || suite.port || '4868'));
  }
  if (suite.type === 'standalone') resources.add('localhost:9');
  if (suite.needs.includes('local-browser')) resources.add('Chromium');
  return [...resources];
}

export const manual = [
  '普通用户首次安装、双击打开、升级、卸载、重装，核对文件关联和旧版本续玩。',
  '开启系统防护，从 Studio 导出独立目录和 ZIP，在无 Studio 的机器上整机断网双结局试玩。',
  'Player 和独立游戏分别尝试写入失败、无回执、重复关窗、重试和返回，重开核对三个进度入口。',
  '含自由表达的作品包只显示离线固定路线，检查隐藏、禁用、不可达选项以及是否有外发请求。',
  '中文路径和输入法、键盘焦点、读屏、缩放切屏、全屏与真实音频，记录环境和证据。',
  '核对发行文件、图标、版本、许可、签名与来源，记录大作品打开、快存和重播成本。',
];

// No command shell. Only the simple Node, PowerShell and paired document commands in this repo.
export function commands(suite, scripts, inputs, evidenceDir) {
  const alias = suite.alias ?? suite.id;
  const raw = scripts[alias];
  if (!suite.command && !raw) throw new Error(`未找到 npm 命令 ${alias}`);
  const steps = suite.command ? [suite.command] : raw.split(' && ').map(part => {
    if (!/^(?:node|pwsh)(?: [\w:./*=+-]+)+$/.test(part)) throw new Error(`请登记 ${alias} 的参数，无法直接启动该命令`);
    return part.split(' ');
  });
  return steps.map(argv => {
    const command = [...argv, ...(suite.args ?? [])].map(arg =>
      arg.startsWith('@') ? inputs[arg.slice(1)] ?? arg : arg);
    if (suite.id === 'test:story-runner' || suite.id === 'test:author-tools') {
      command.splice(2, 0, '--test-concurrency=1');
    }
    if (suite.type === 'patches') command.push('-EvidencePath', evidenceDir);
    if (suite.type === 'replay') {
      const folder = suite.target === 'WebGAL' ? 'webgal' : 'terre';
      const manifest = readJson(path.join(root, 'patches', folder, 'manifest.json'));
      command.push('-ExpectedPatchCount', String(manifest.patches.length), '-EvidencePath', path.join(evidenceDir, suite.id + '.json'));
    }
    return command;
  });
}

const isLocalScript = arg => /^(integrations|scripts|experiments|desktop|player)\/.*\.(?:mjs|cjs|ps1)$/.test(arg);
function expand(arg) {
  if (!arg.includes('*')) return fs.existsSync(path.join(root, arg)) ? [arg] : [];
  const dir = path.resolve(root, path.dirname(arg));
  const [prefix, suffix] = path.basename(arg).split('*');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(f => f.startsWith(prefix) && f.endsWith(suffix))
    .map(name => path.posix.join(path.posix.dirname(arg), name));
}

export function inventory(scripts, registry = suites) {
  const ids = new Set();
  const aliases = new Set(groups.map(name => 'test:' + name));
  const seen = new Map();
  const owners = new Map();
  for (const suite of registry) {
    if (ids.has(suite.id)) throw new Error(`重复登记 ${suite.id}`);
    if (!groups.includes(suite.group) || (suite.after ?? []).some(id => !ids.has(id))) {
      throw new Error(`${suite.id} 分组或前置套件无效`);
    }
    ids.add(suite.id);
    if (!suite.command) aliases.add(suite.alias ?? suite.id);
    for (const argv of commands(suite, scripts, {}, '<report>')) {
      const key = argv.join(' ');
      if (seen.has(key)) throw new Error(`${suite.id} 与 ${seen.get(key)} 重复执行 ${key}`);
      seen.set(key, suite.id);
      if (!argv.includes('--test')) continue;
      for (const file of argv.filter(isLocalScript).flatMap(expand)) {
        if (owners.has(file)) throw new Error(`${suite.id} 和 ${owners.get(file)} 重复覆盖 ${file}`);
        owners.set(file, suite.id);
      }
    }
  }
  for (const id of Object.keys(scripts)) {
    if ((id === 'test' || id === 'baseline:test' || id.startsWith('test:')) && !aliases.has(id)) {
      throw new Error(`新增测试命令未登记到 scripts/regression/suites.mjs，${id}`);
    }
  }
}

export function select(group, only, registry = suites) {
  if (!groups.includes(group)) throw new Error('请指定 quick、full 或 windows');
  const available = registry.filter(s => s.group === group || (group === 'full' && s.group === 'quick'));
  const chosen = new Set(only.length ? [] : available.map(s => s.id));
  for (const id of only) {
    const found = available.find(s => s.id === id || s.id === 'test:' + id);
    if (!found) throw new Error(`${group} 未包含 ${id}，请用 --list 核对套件名`);
    chosen.add(found.id);
  }
  for (const suite of [...available].reverse()) {
    if (chosen.has(suite.id)) for (const dependency of suite.after ?? []) chosen.add(dependency);
  }
  // Verify-Installer.ps1 already runs player:verify before inspecting the installer.
  // Keep the separate directory verifier available when no installer is selected.
  const included = new Map();
  for (const suite of available) {
    if (chosen.has(suite.id)) for (const id of suite.includes ?? []) included.set(id, suite.id);
  }
  return available.filter(s => chosen.has(s.id) && !included.has(s.id))
    .map(s => s.after ? { ...s, after: s.after.map(id => included.get(id) ?? id) } : s);
}

export function selectStudioZips(selected) {
  if (!selected.some(s => s.zipOnlyScenario)) {
    throw new Error('--studio-zip-only 需要选择 Studio 发布、流程图或自带引擎测试');
  }
  // Keep different evidence names. A ZIP run cannot satisfy a directory
  // check, even if it covers the same work and reaches the same ending.
  return selected.map(s => s.zipOnlyScenario
    ? { ...s, args: [...s.args, '--zip-only'], scenarios: [s.zipOnlyScenario] }
    : s);
}

const runtime = readJson(path.join(root, 'scripts/desktop/runtime.lock.json')).electron;
const shellRoot = '.scratch/windows-export/upstream-shell';
const prerequisites = {
  'webgal-source': ['vendor/WebGAL/.git'],
  'terre-source': ['vendor/WebGAL_Terre/.git'],
  'export-service': ['vendor/WebGAL_Terre/packages/terre2/dist/src/Modules/manage-game/manage-game.service.js'],
  webgal: ['vendor/WebGAL/node_modules/esbuild/package.json'],
  terre: ['vendor/WebGAL_Terre/node_modules/esbuild/package.json'],
  parser: ['vendor/WebGAL/packages/parser/build/cjs/index.cjs', 'vendor/WebGAL/packages/parser/build/es/index.js'],
  protocol: ['vendor/WebGAL_Terre/packages/editor-preview-protocol/dist/cjs/index.js'],
  shell: ['vendor/WebGAL_Terre/packages/WebGAL-electron/main.js', `${shellRoot}/build/win-unpacked/resources/app/main.js`],
  'runtime-receipt': ['.local/runtime-sync/runtime-build.json'],
  'editor-receipt': ['.local/runtime-sync/editor-build.json'],
  'studio-runtime': [`.local/desktop-runtime/${runtime.archive.replace(/\.zip$/, '')}/electron.exe`],
  'studio-receipt': [`.local/desktop-runtime/${runtime.archive.replace(/\.zip$/, '')}/makenovel-runtime.json`],
  'player-runtime': [`${shellRoot}/node_modules/electron/dist/electron.exe`, `${shellRoot}/node_modules/electron/dist/version`,
    `${shellRoot}/build/win-unpacked/WebGAL.exe`],
};

export function missing(suite, steps, inputs, environment) {
  const problems = [];
  if (suite.group === 'windows' && process.platform !== 'win32') problems.push('需要 Windows');
  if (environment.node && !/^v22\./.test(environment.node)) problems.push('项目要求 Node.js 22');
  const needs = new Set(suite.needs);
  for (const [program, ...args] of steps) {
    if (program === 'pwsh') needs.add('pwsh');
    for (const arg of args.filter(isLocalScript)) {
      if (!expand(arg).length) problems.push(`未找到测试文件 ${arg}`);
    }
  }
  for (const need of needs) {
    if (need in prerequisites) {
      for (const file of prerequisites[need]) {
        if (!fs.existsSync(path.join(root, file))) problems.push(`缺少 ${file}`);
      }
    } else if (['git', 'corepack', 'pwsh'].includes(need)) {
      if (!environment[need]) problems.push(`缺少 ${need}`);
      else if (need === 'pwsh') {
        const [major, minor] = environment.pwsh.split('.').map(Number);
        if (major < 7 || (suite.type === 'installer' && major === 7 && minor < 4)) problems.push('需要 PowerShell 7，安装程序校验要求 7.4 以上');
      }
    } else if (need === 'playwright' || need === 'local-browser') {
      const require = createRequire(path.join(root, 'integrations/game-pack-tests/native.mjs'));
      const module = process.env.MAKENOVEL_PLAYWRIGHT_CORE || 'playwright-core';
      try { require.resolve(module); }
      catch { problems.push('请设置 MAKENOVEL_PLAYWRIGHT_CORE'); continue; }
      if (need === 'local-browser') {
        try { localBrowser(require(module).chromium); }
        catch (error) { problems.push(error.message); }
      }
    } else if (!inputs[need]) {
      problems.push(`未提供 --${need}`);
    } else {
      const file = inputs[need];
      const required = { player: ['MakeNovel Player.exe', 'makenovel-player.json'], studio: ['MakeNovel.exe', 'makenovel-desktop.json'],
        game: ['WebGAL.exe', 'makenovel-export.json', 'resources/app.asar'], installer: [''], pack: [''] }[need];
      for (const name of required) {
        if (!fs.statSync(path.join(file, name), { throwIfNoEntry: false })?.isFile()) problems.push(`请检查 --${need} ${name}`.trim());
      }
      if (need === 'installer' && file.toLowerCase() !== (inputs.player + '-setup.exe').toLowerCase()) {
        problems.push('安装程序必须是所选 Player 目录旁的同名 -setup.exe');
      }
      if (need === 'game' && !file.toLowerCase().startsWith(path.join(root, '.local/exports/').toLowerCase())) {
        problems.push('独立游戏冒烟检查需要 .local/exports 下的导出目录');
      }
    }
  }
  return problems;
}

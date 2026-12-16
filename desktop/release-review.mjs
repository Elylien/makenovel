// This module runs under the bundled Node process, without renderer or Electron access.
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import credits from './asset-credits.cjs';
import routeCases from './route-cases.js';
import creditsExport from './asset-credits-export.cjs';

export const sha = data => createHash('sha256').update(data).digest('hex');
export const changed = () => Object.assign(new Error('作品、署名或运行环境已有变化，请重新检查。'), { code: 'REVIEW_CHANGED' });
const levels = ['error', 'warning', 'info'];
const creditState = {
  unregistered: '未登记来源和许可', pending: '待确认许可', changed: '文件已更换，需复核许可',
  placeholder: '标记为占位素材', missing: '登记的原文件已移走',
};
const refState = {
  dynamic: '动态素材路径', external: '外部资源，离线时可能无法加载',
  unresolved: '无法确认素材路径', missing: '缺少素材',
};
const internal = /(?:^|\/)(?:\.git|\.env(?:\..+)?|\.ssh|\.makenovel-[^/]+|docs\/private|makenovel-asset-credits\.json|makenovel-figure-layouts|makenovel-export\.json|MAKENOVEL_DELIVERY_INCOMPLETE\.txt|[^/]+-素材审核\.json|[^/]+\.(?:key|pfx|p12|pem|partial|bak|orig|log))(?=\/|$)/i;
const extraDependency = /\.(?:moc3?|skel|atlas|model3?\.json|wasm|ttf|otf|woff2?)$/i;
const core = 'game/makenovel-manifest.json';
const fingerprint = record => Object.keys(record).sort().map(name => [name, record[name]]);
export function desktopRevision(inputs) {
  // Sealing replaces exactly one generated file. Everything else, including
  // the player runtime, custom icon and public template, must stay identical.
  const publicFiles = fingerprint(inputs.publicHashes).filter(([file]) => file !== core);
  return sha(JSON.stringify([publicFiles, fingerprint(inputs.shell), inputs.source['icons/electron/icon.ico'] ?? null]));
}

async function windowsFiles(context, source, info) {
  const { gameName, root, backend, exporter } = context;
  const templates = path.join(backend, 'assets/templates');
  const locations = { sourceRoot: root, gameName, sharedTemplateRoot: path.join(templates, 'WebGAL_Template'),
    shellRoot: path.join(templates, 'WebGAL_Electron_Template'), config: { Game_name: info.title, Description: info.description } };
  const inputs = await exporter.inspectDesktopFiles(locations);
  if (!inputs.shell['resources/app/close-progress.cjs'] || !inputs.shell['resources/app/makenovel-player-guard.json']) {
    throw new Error('Windows 播放器模板缺少进度保护组件，请使用完整的 Studio 目录包。');
  }
  if (source.files.some(file => inputs.publicHashes[file.path] !== file.sha256)) throw changed();
  const generated = Buffer.byteLength(inputs.exportManifest);
  const rows = [];
  // Paths within resources/app.asar are listed as virtual files. Count the
  // uncompressed content once, not the ASAR container a second time.
  for (const name of Object.keys(inputs.publicHashes).sort()) {
    if (name === core) continue;
    if (name.startsWith('game/') && !name.endsWith('/.gitkeep')) continue;
    const from = name.startsWith('game/') ? root : Object.hasOwn(inputs.engineSnapshot, name)
      ? inputs.engineRoot : path.join(locations.shellRoot, 'resources/app/public');
    const size = name === 'manifest.json' ? generated : (await fs.stat(path.join(from, name))).size;
    rows.push({ path: name, size, scope: 'engine' });
  }
  for (const name of Object.keys(inputs.shell).sort()) {
    if (name.startsWith('resources/app/public/')) continue;
    const from = name === 'icon.ico' && inputs.source['icons/electron/icon.ico']
      ? path.join(root, 'icons/electron/icon.ico') : path.join(locations.shellRoot, name);
    rows.push({ path: name, size: (await fs.stat(from)).size, scope: 'runtime' });
  }
  if (inputs.source['icons/electron/icon.ico'] && !inputs.shell['icon.ico']) {
    rows.push({ path: 'icon.ico', size: (await fs.stat(path.join(root, 'icons/electron/icon.ico'))).size, scope: 'runtime' });
  }
  return { locations, rows, revision: desktopRevision(inputs), custom: inputs.engineRoot === root };
}

export function compareFiles(source) {
  const past = new Map((source.previous?.files ?? []).map(item => [item.path, item]));
  const files = source.files.map(item => {
    const previous = past.get(item.path);
    past.delete(item.path);
    return { path: item.path, size: item.size, scope: 'game',
      change: !previous ? 'new' : previous.sha256 === item.sha256 ? 'same' : 'changed' };
  });
  for (const old of past.values()) files.push({ path: old.path, size: old.size, scope: 'game', change: 'removed' });
  return files;
}

function checkConfig(parser, text, known, used, issue) {
  const titles = new Map([['Title_img', 'background'], ['Title_bgm', 'bgm'], ['Game_Logo', 'background']]);
  for (const [i, line] of text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/).entries()) {
    for (const field of parser.parseConfig(line)) {
      const folder = titles.get(field.command);
      if (!folder) continue;
      for (const value of field.args) {
        if (!value || value === 'none') continue;
        const local = 'game/' + folder + '/' + value;
        if (known.has(local)) used.add(local);
        else if (/[#%{}]|^(?:https?:)?\/\//i.test(value)) {
          issue('warning', '请复查标题资源 · ' + value, 'game/config.txt', i + 1);
        } else issue('error', '缺少标题资源 · ' + value, 'game/config.txt', i + 1);
      }
    }
  }
}

export async function reviewRelease(context) {
  const { gameName, root, kind, tools, client, manifest, offline, reader, writer } = context;
  if (!['pack', 'directory', 'zip'].includes(kind)) throw new Error('请选择交付方式。');
  const pack = kind === 'pack';
  const source = await manifest.reviewSavedGame(root, { includePrevious: true });
  const known = new Map(source.files.map(item => [item.path, item.sha256]));
  const config = await fs.readFile(path.join(root, 'game/config.txt'));
  if (sha(config) !== known.get('game/config.txt')) throw changed();
  const info = manifest.readGameInfo(config);
  const files = compareFiles(source);
  const issues = [];
  const issue = (level, message, where = '', line = 0, tool = '') => {
    if (issues.length >= 20000) throw new Error('检查项过多，请先在工作台分批处理。');
    issues.push({ level, message: message.slice(0, 500), where, line, tool,
      ...(tool === 'workbench' && where.startsWith('game/scene/') && Number.isSafeInteger(line)
        && line > 0 && known.has(where) ? { revision: known.get(where) } : {}) });
  };
  const used = new Set();
  checkConfig(manifest.nativeGameParser().parser, config.toString('utf8'), known, used, issue);

  const [catalog, story, refs] = await Promise.all([
    tools.listAssetCatalog(client, { gameName }), tools.inspectStory(client, { gameName }), tools.listAssetReferences(client, { gameName }),
  ]);
  const ledger = credits.createCreditsStore({ projectDir: root, readCatalog: async () => catalog });
  const registered = await ledger.list();
  if ([story, refs].some(item => item.workspaceId !== catalog.workspaceId)
    || [...story.scenes, ...catalog.assets].some(file => known.get(file.path) !== file.revision)
    || refs.references.some(row => known.get(row.scenePath) !== row.sceneRevision)) throw changed();

  for (const item of story.diagnostics) {
    issue(item.severity === 'error' ? 'error' : 'warning', item.message, item.path, item.line, 'workbench');
  }
  if (!story.summary.dialogueCount) issue('warning', '没有检测到对白，请确认开场可以游玩。', 'game/scene/start.txt', 1, 'workbench');
  if (catalog.moveHistoryUnavailable) issue('error', '移动记录不可读，请检查恢复目录。', '', 0, 'assets');
  for (const move of catalog.moves ?? []) if (move.state === 'pending') {
    issue('error', '素材移动未完成，请先恢复。', move.path, 0, 'assets');
  }
  for (const row of refs.references) {
    if (row.path) used.add(row.path);
    if (row.status === 'present') continue;
    issue(row.status === 'missing' ? 'error' : 'warning',
      refState[row.status] + ' · ' + row.expression, row.scenePath, row.line, 'workbench');
  }
  const pending = registered.items.filter(item => item.state !== 'ready');
  for (const item of pending) {
    issue(item.state === 'missing' ? 'info' : 'warning', creditState[item.state], item.path, 0, 'credits');
  }
  const creditText = registered.summary.total && !registered.summary.issues ? creditsExport.formatCreditsFile('credits', registered) : '';
  if (Buffer.byteLength(creditText) > 2 * 1024 * 1024) throw new Error('署名文本超过 2 MiB，请先整理。');

  let review, windows;
  if (pack) {
    try {
      await writer.requireSharedEngine(root);
      // The UUID is used only for validating the eventual fixed-format header.
      // First sealing still generates a fresh project identity on explicit consent.
      const probe = { schemaVersion: manifest.SCHEMA_VERSION, projectId: source.previous?.projectId || '00000000-0000-4000-8000-000000000000',
        gameKey: info.gameKey, runtimeCompatibilityId: manifest.RUNTIME_COMPATIBILITY_ID, files: source.files };
      reader.packHeader({ ...probe, manifestHash: manifest.computeManifestHash(probe) });
    } catch (error) { issue('error', error.message); }
    try {
      review = await offline.reviewOfflineBranches(root, {
        onLocation({ scene, line, note, empty }) {
          const message = empty ? '未找到可用的离线选项' : '离线仅提供固定选项';
          issue('warning', line ? message + ' · ' + note : note, scene, line || 0, 'workbench');
        },
      });
    } catch (error) {
      if (error.code !== 'OFFLINE_NO_EXIT') throw error;
      issue('error', error.summary, error.scene, error.line, 'workbench');
    }
    if (review) {
      if (source.revision !== review.revision) throw changed();
      if (review.omitted) issue('warning', '另有 ' + review.omitted + ' 处，请在剧本中搜索 -aiBranch。', '', 0, 'workbench');
    }
  } else {
    try {
      windows = await windowsFiles(context, source, info);
      files.push(...windows.rows);
      if (windows.custom) issue('warning', '使用作品自带引擎，请检查外部依赖和定制脚本。', 'index.html');
      if (kind === 'zip') files.push({ path: '开始游戏.txt', scope: 'runtime', size: context.zip.INSTRUCTIONS.length });
    } catch (error) {
      if (error.code === 'REVIEW_CHANGED') throw error;
      issue('error', error.code === 'ENOENT' ? '缺少 Windows 播放器模板，请使用完整的 Studio 目录包。' : error.message);
    }
  }

  for (const file of files) {
    if (file.change === 'removed' || file.scope === 'runtime') continue;
    if (internal.test(file.path)) issue('error', '可能包含私有材料或内部记录，请移出交付范围。', file.path);
    if (file.scope !== 'game') continue;
    if (extraDependency.test(file.path)) issue('warning', '请确认字体或模型许可、依赖与实际显示。', file.path);
    if (pack && /\.(?:moc3?|model3?\.json)$/i.test(file.path)) issue('warning', '离线播放器不附带 Live2D SDK，请核对替代演出。', file.path);
  }
  const unreferenced = catalog.assets.filter(file => !['scene', 'animation'].includes(file.category) && !used.has(file.path));
  for (const item of unreferenced) issue('info', '未在静态剧本或标题中找到，仍会交付。', item.path, 0, 'assets');
  issues.sort((a, b) => levels.indexOf(a.level) - levels.indexOf(b.level));
  const counts = Object.fromEntries(levels.map(level => [level, issues.filter(item => item.level === level).length]));
  const token = sha(JSON.stringify([1, kind, gameName, source.revision, catalog.workspaceId, registered.revision,
    windows?.revision, issues, files, review?.locations, review?.omitted]));
  if ((await manifest.reviewSavedGame(root)).revision !== source.revision) throw changed();
  const report = {
    token, gameName, kind, title: info.title, sealAction: source.sealAction, previousHash: source.previous?.manifestHash ?? null,
    workspaceId: catalog.workspaceId, sceneRevision: story.scenes.length ? sha(routeCases.sourceKey(story)) : null,
    files, counts, issues, creditText, sceneCount: story.summary.sceneCount, routeCount: story.summary.routeCount,
    credits: registered.summary, offlineChoices: review?.total ?? 0, customEngine: windows?.custom ?? false,
  };
  if (Buffer.byteLength(JSON.stringify(report)) > 16 * 1024 * 1024) throw new Error('发布检查超过 16 MiB，请分批整理作品。');
  return { report, windows, review, source, ledger, creditsRevision: registered.revision };
}

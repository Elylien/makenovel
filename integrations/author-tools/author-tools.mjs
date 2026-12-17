import { createHash, randomUUID } from 'node:crypto';
import { loadNative } from './load-native.mjs';
import { createStoryInspector, STORY_INSPECTION_LIMITS, STORY_SEARCH_LIMITS } from './story-inspection.mjs';
import { createStoryExecutor } from './story-execution.mjs';
import { createDialogueReplacer } from './dialogue-replace.mjs';
import { STORY_RUN_LIMITS } from '../story-runner/contract.mjs';
import { DEFAULT_ORIGIN, DESKTOP_ORIGIN, getDiscovery, getSchema, getCliHelp } from './interface-contract.mjs';
export { getDiscovery, getSchema, getCliHelp };

const HASH = /^[a-f0-9]{64}$/;
const NODE_ID = /^[A-Za-z][A-Za-z0-9._:-]{0,95}$/;
const MAX_TEXT_BYTES = 2 * 1024 * 1024;
const MAX_RESPONSE_BYTES = 16 * 1024 * 1024;
const MAX_OPERATIONS = 64;
const CATEGORIES = ['background', 'figure', 'bgm', 'se', 'vocal', 'scene', 'animation', 'video'];
const INSERT_COMMANDS = ['say', 'changeBg', 'changeFigure', 'bgm', 'playEffect', 'wait', 'end', 'label', 'jumpLabel', 'setVar'];
const RESOURCE_COMMANDS = { changeBg: 'background', changeFigure: 'figure', bgm: 'bgm', playEffect: 'vocal' };
const clients = new WeakMap();
export const sha256 = value => createHash('sha256').update(value, 'utf8').digest('hex');
export class AuthorToolError extends Error {
  constructor(code, message, details = {}) { super(message); this.name = 'AuthorToolError'; this.code = code; this.details = details; }
}
const fail = (code, message, details) => { throw new AuthorToolError(code, message, details); };
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const exact = (value, keys) => record(value) && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
const same = (a, b) => canonical(a) === canonical(b);
const nativeJson = value => JSON.parse(JSON.stringify(value));
function canonical(value) {
  if (Array.isArray(value)) return '[' + Array.from({ length: value.length }, (_, index) => {
    if (!Object.hasOwn(value, index)) fail('INVALID_PROPOSAL', 'Sparse arrays are not proposal JSON.');
    return canonical(value[index]);
  }).join(',') + ']';
  if (record(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value)) && Object.getOwnPropertySymbols(value).length === 0) {
    return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
  }
  if (value === null || ['string', 'boolean'].includes(typeof value) || (typeof value === 'number' && Number.isFinite(value))) return JSON.stringify(value);
  fail('INVALID_PROPOSAL', 'Proposal values must be plain JSON.');
}
export function computeProposalHash(proposal) {
  if (!record(proposal)) fail('INVALID_PROPOSAL', 'A proposal object is required.');
  return sha256(canonical(Object.fromEntries(Object.entries(proposal).filter(([key]) => key !== 'proposalHash'))));
}
function safeSegment(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= 255 && value !== '.' && value !== '..'
    && !/[<>:"/\\|?*\u0000-\u001f\u007f]/u.test(value) && !/[. ]$/u.test(value)
    && !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(value);
}
function safeRequestSegment(value) {
  if (!safeSegment(value)) return false;
  // JSON snapshots do not decode paths. Still refuse disguised traversal in
  // caller-selected targets instead of making that fact an attack surface.
  let decoded = value;
  for (let count = 0; count < 5; count++) {
    let next; try { next = decodeURIComponent(decoded); } catch { break; }
    if (!safeSegment(next)) return false;
    if (next === decoded) break;
    decoded = next;
  }
  return true;
}
function target({ gameName, path = 'game/scene/start.txt' } = {}) {
  if (!validLiteralSegment(gameName) || typeof path !== 'string' || !path.startsWith('game/scene/')
      || !path.endsWith('.txt') || path.length > 1024 || !path.split('/').every(validLiteralSegment)) {
    fail('INVALID_PATH', 'Choose a game directory and a plain game/scene/*.txt relative path.');
  }
  return { gameName, path };
}
function checkedText(text) {
  if (typeof text !== 'string' || Buffer.byteLength(text, 'utf8') > MAX_TEXT_BYTES || text.includes('\0')
      || Buffer.from(text, 'utf8').toString('utf8') !== text) fail('INVALID_SOURCE', 'Source must be lossless UTF-8 text within 2 MiB.');
  return text;
}
function checkedOrigin(origin) {
  let url;
  try { url = new URL(origin); } catch { fail('INVALID_ORIGIN', 'Use an explicit loopback editor origin.'); }
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !url.port || url.username || url.password
      || url.pathname !== '/' || url.search || url.hash || ![url.origin, url.origin + '/'].includes(origin)) {
    fail('INVALID_ORIGIN', 'Only http://127.0.0.1:<port> is supported; redirects and remote hosts are refused.');
  }
  return url.origin;
}
export function createClient({ origin = DEFAULT_ORIGIN, fetchImpl = globalThis.fetch, timeoutMs } = {}) {
  const client = Object.freeze({ origin: checkedOrigin(origin) });
  if (typeof fetchImpl !== 'function' || (timeoutMs !== undefined && (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60000))) fail('INVALID_CLIENT', 'Invalid transport or timeout.');
  clients.set(client, { fetchImpl, timeoutMs });
  return client;
}
async function request(client, route, body, { signal, apiModule = 'manageGame', defaultTimeoutMs = 10000 } = {}) {
  const transport = clients.get(client);
  if (!transport) fail('INVALID_CLIENT', 'Use createClient to select a local editor.');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), transport.timeoutMs ?? defaultTimeoutMs);
  try {
    if (signal?.aborted) throw signal.reason;
    const response = await transport.fetchImpl(client.origin + '/api/' + apiModule + '/' + route, {
      method: body === undefined ? 'GET' : 'POST', redirect: 'error', signal: signal ? AbortSignal.any([signal, controller.signal]) : controller.signal,
      headers: { Origin: client.origin, Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (response.redirected || (response.url && new URL(response.url).origin !== client.origin)) fail('INVALID_SERVER_RESPONSE', 'The editor response changed origin.');
    const parts = []; let size = 0;
    if (response.body?.getReader) {
      const reader = response.body.getReader();
      try {
        for (;;) {
          const { done, value } = await reader.read(); if (done) break;
          size += value.byteLength;
          if (size > MAX_RESPONSE_BYTES) { await reader.cancel(); fail('RESPONSE_TOO_LARGE', 'The editor response exceeds the local tool limit.'); }
          parts.push(value);
        }
      } finally { reader.releaseLock(); }
    } else {
      const bytes = Buffer.from(await response.text());
      if (bytes.byteLength > MAX_RESPONSE_BYTES) fail('RESPONSE_TOO_LARGE', 'The editor response exceeds the local tool limit.');
      parts.push(bytes);
    }
    let value;
    try { value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(parts))); }
    catch { fail('INVALID_SERVER_RESPONSE', 'The editor did not return valid UTF-8 JSON.'); }
    if (!response.ok) {
      const code = typeof value?.code === 'string' && /^[A-Z][A-Z0-9_]{0,80}$/.test(value.code) ? value.code : 'HTTP_ERROR';
      fail(code, typeof value?.message === 'string' ? value.message : 'The editor refused the request.', { status: response.status, server: value });
    }
    return value;
  } catch (error) {
    if (signal?.aborted && signal.reason instanceof AuthorToolError) throw signal.reason;
    if (error instanceof AuthorToolError) throw error;
    fail('HTTP_REQUEST_FAILED', 'The local editor request failed; a submitted write may require rereading before retry.', { cause: String(error.message ?? error) });
  } finally { clearTimeout(timer); }
}
function checkedSnapshot(value) {
  if (!record(value) || typeof value.revision !== 'string' || typeof value.workspaceId !== 'string' || !HASH.test(value.revision) || !HASH.test(value.workspaceId)) fail('INVALID_SERVER_RESPONSE', 'The editor omitted revision or workspace identity.');
  checkedText(value.text);
  if (sha256(value.text) !== value.revision) fail('INVALID_SERVER_RESPONSE', 'The returned revision does not match the source bytes.');
  return { text: value.text, revision: value.revision, workspaceId: value.workspaceId };
}
export function getCapabilities() {
  return { schemaVersion: 1, name: 'makenovel-author-tools', transport: 'existing-loopback-terre-api',
    operations: ['registerIds', 'patchDialogue', 'insertBefore', 'insertPreset'], insertCommands: [...INSERT_COMMANDS],
    categories: [...CATEGORIES], readOperations: ['getCapabilities', 'getDiscovery', 'getSchema', 'getCliHelp', 'getCommands', 'checkConnection', 'listProjects', 'listAssets', 'listAssetReferences', 'listScenes', 'readScene', 'diagnoseScene', 'inspectStory', 'searchStory', 'runStory', 'reviewProposal', 'validateProposal'],
    discovery: { command: 'discover', commandHelp: '<command> --help', schemas: 'schema', doctor: 'doctor --origin <selected-origin>', defaultOrigin: DEFAULT_ORIGIN, desktopExample: DESKTOP_ORIGIN },
    limits: { maxOperations: MAX_OPERATIONS, maxSourceBytes: MAX_TEXT_BYTES, assetListing: 'one directory level per native category', storyInspection: { ...STORY_INSPECTION_LIMITS }, storySearch: { ...STORY_SEARCH_LIMITS }, storyExecution: { ...STORY_RUN_LIMITS } },
    guarantees: ['same native parser and identity edits as GUI', 'expected revision and workspace on commit', 'review digest required', 'no visual playback or automatic sealing', 'isolated bounded native route execution on rechecked saved snapshots'],
    creationOperations: ['getWorkspace', 'createProject', 'createScene'],
    creationLimits: { projectPlatform: 'win32', projectTemplate: 'installed-WebGAL-game-template', sceneMaxBytes: MAX_TEXT_BYTES, overwrite: false, workspaceRequired: true },
    assetOperations: ['listAssetCatalog', 'listAssetReferences', 'importAsset', 'previewAssetChange', 'commitAssetChange'], configOperations: ['readConfig', 'updateConfig'],
    assetChange: { operations: ['replace', 'delete', 'move', 'move-batch', 'move-folder', 'undo-move'], workspaceAndPlanRequiredForCommit: true,
      move: { maxBytes: 128 * 1024 * 1024, maxReferenceFiles: 128, sameCategory: true, sameFormat: true, overwrite: false },
      batch: { maxFiles: 256, maxBytes: 512 * 1024 * 1024, maxDirectories: 256, createMissingParents: true, mergeFolders: false } },
    assetImport: { maxBytes: 16 * 1024 * 1024, overwrite: false, expectedRevision: null, validation: 'extension-and-basic-signature-not-decoding' },
    configUpdate: { modes: ['preview', 'commit'], workspaceAndRevisionRequired: true, identityReadOnly: ['Game_key'] },
    presetOperations: ['getPresets', 'createPresetOperations'], presetInsertion: 'insertPreset only uses the shared graphical preset builder; arbitrary setTempAnimation insertion is not enabled',
    unsupported: ['model hosting', 'MCP transport', 'full presentation execution', 'arbitrary multi-file source edits', 'automatic merge', 'preview or Windows acceptance'],
  };
}
const storyInspector = createStoryInspector({ request, checkedSnapshot, validLiteralSegment, existingGame, target, fail, AuthorToolError, loadNative, sha256 });
export const { listScenes, inspectStory, searchStory } = storyInspector;
export const { previewDialogueReplace, prepareDialogueReplace, writeDialogueScene } = createDialogueReplacer({
  withSavedScenes: storyInspector.withSavedScenes, getWorkspace, request, checkedSnapshot, checkedText, target, fail, sha256, loadNative,
});
export const runStory = createStoryExecutor({ request, checkedSnapshot, target, listScenes, loadNative, AuthorToolError });
export async function getCommands() {
  const native = await loadNative();
  return { coverage: 'locked-webgal-core', commands: native.nativeCommands.map(item => ({ ...item, insertable: INSERT_COMMANDS.includes(item.name) })), executed: false };
}
export async function getPresets() {
  const native = await loadNative();
  return { schemaVersion: 1, presets: native.listPerformancePresets(), limits: native.PERFORMANCE_PRESET_LIMITS,
    operation: 'insertPreset', sharedWith: 'native-graphical-editor', executed: false };
}
export async function createPresetOperations({ preset, beforeNodeId = null } = {}) {
  if (beforeNodeId !== null) checkedNodeId(beforeNodeId);
  const input = JSON.parse(canonical(preset));
  const native = await loadNative();
  const built = native.buildPerformancePreset(input);
  return { schemaVersion: 1, operations: [{ type: 'insertPreset', beforeNodeId, preset: input }], ...nativeJson(built), committed: false, executed: false,
    nextStep: 'Pass operations to propose, then review, validate and commit the exact reviewed proposal.' };
}
export async function listProjects(client) {
  const values = await request(client, 'gameList');
  if (!Array.isArray(values) || values.length > 10000 || values.some(value => !record(value) || !safeSegment(value.dir) || typeof value.name !== 'string')) fail('INVALID_SERVER_RESPONSE', 'Invalid project catalog.');
  return values.map(({ name, dir }) => ({ name, gameName: dir }));
}
export async function getWorkspace(client) {
  const value = await request(client, 'authorWorkspace');
  if (!record(value) || value.schemaVersion !== 1 || !HASH.test(value.workspaceId)
      || !record(value.creation) || typeof value.creation.project !== 'boolean' || value.creation.scene !== true
      || value.policy !== 'creation-only-no-overwrite') fail('INVALID_SERVER_RESPONSE', 'The service did not return a supported creation workspace.');
  return { ...value, origin: client.origin, readOnly: true };
}
function creationWorkspace(value) {
  if (typeof value !== 'string' || !HASH.test(value)) fail('INVALID_ARGUMENT', 'An observed workspaceId from workspace or source is required.');
  return value;
}
function validLiteralSegment(name) {
  if (!safeSegment(name) || Buffer.from(name).toString('utf8') !== name) return false;
  // Only path separators and dot traversal have structural meaning in an escaped spelling.
  // The filesystem always receives the original name, including any literal %20.
  let checked = name;
  while (checked.includes('%')) {
    const decoded = checked.replace(/%([0-9a-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
    if (decoded === checked) break;
    if (decoded === '.' || decoded === '..' || /[/\\]/.test(decoded)) return false;
    checked = decoded;
  }
  return true;
}
function existingGame(gameName) {
  if (!validLiteralSegment(gameName) || gameName.startsWith('.')) {
    fail('INVALID_PATH', 'Choose an existing game directory name.');
  }
  return gameName;
}
function creationGame(gameName) {
  if (!safeRequestSegment(gameName) || gameName.includes('%') || gameName.startsWith('.')) fail('INVALID_PATH', 'Choose a plain new game directory name.');
  return gameName;
}
export async function createProject(client, { gameName, title, expectedWorkspaceId } = {}) {
  creationGame(gameName); creationWorkspace(expectedWorkspaceId);
  if (typeof title !== 'string' || !title.trim() || title.length > 128 || /[;\r\n\u0000-\u001f\u007f]/u.test(title)
      || Buffer.from(title).toString('utf8') !== title) fail('INVALID_ARGUMENT', 'Use a single-line title within 128 UTF-16 units, without semicolons.');
  const value = await request(client, 'createAuthorProject', { gameName, title, expectedWorkspaceId });
  if (!record(value) || value.created !== true || value.gameName !== gameName || value.title !== title || value.workspaceId !== expectedWorkspaceId
      || typeof value.gameKey !== 'string' || !/^makenovel-[a-f0-9-]{36}$/.test(value.gameKey)
      || value.template !== 'installed-WebGAL-game-template' || !record(value.starter) || value.starter.path !== 'game/scene/start.txt' || !HASH.test(value.starter.revision)) {
    fail('INVALID_SERVER_RESPONSE', 'Project creation response is ambiguous; inspect projects and source before retrying.');
  }
  return value;
}
export async function createScene(client, { gameName, path, text, expectedWorkspaceId } = {}) {
  const selected = target({ gameName, path }); existingGame(gameName); creationWorkspace(expectedWorkspaceId);
  if (typeof path !== 'string' || path.split('/').some(part => part.startsWith('.') || part.includes('%'))) fail('INVALID_PATH', 'Choose an explicit absent scene path.');
  checkedText(text);
  const diagnosed = await diagnoseScene(text);
  if (!diagnosed.analysis.valid) fail('SCENE_VALIDATION_FAILED', 'Scene source is invalid; nothing was created.', { diagnostics: diagnosed.analysis.diagnostics });
  if (diagnosed.analysis.hasAdvanced) fail('ADVANCED_CODE_REQUIRES_REVIEW', 'New ambiguous or unknown source must be reviewed in the editor.');
  const value = await request(client, 'createAuthorScene', { ...selected, text, expectedWorkspaceId, expectedRevision: null });
  const snapshot = checkedSnapshot(value);
  if (value.created !== true || value.gameName !== gameName || value.path !== path || snapshot.workspaceId !== expectedWorkspaceId || snapshot.text !== text) {
    fail('INVALID_SERVER_RESPONSE', 'Scene creation response is ambiguous; reread the target before retrying.');
  }
  return { ...selected, ...snapshot, created: true, ...diagnosed };
}
/** Author-read-only diagnosis; native status may ensure service directories exist. */
export async function checkConnection(client, { gameName, path } = {}) {
  if (!clients.has(client)) fail('INVALID_CLIENT', 'Use createClient to select a local editor.');
  if (path !== undefined && gameName === undefined) fail('INVALID_ARGUMENT', 'doctor --path requires --game.');
  const selected = gameName === undefined ? null : target({ gameName, path });
  const readProfile = async () => {
    const value = await request(client, 'status', undefined, { apiModule: 'userData' });
    if (!record(value) || ['configRoot', 'activeUserDataRoot'].some(key => typeof value[key] !== 'string' || !value[key].length || value[key].length > 32768)
        || typeof value.isPortable !== 'boolean') fail('INVALID_SERVER_RESPONSE', 'The service did not return a supported author profile status.');
    return { configRoot: value.configRoot, activeUserDataRoot: value.activeUserDataRoot, isPortable: value.isPortable };
  };
  try {
    const profile = await readProfile();
    const projects = await listProjects(client);
    const snapshot = selected ? await readScene(client, selected) : null;
    const after = await readProfile();
    if (!same(profile, after)) fail('WORKSPACE_CHANGED', 'Author profile changed during diagnosis; select it again before reading source.');
    return { schemaVersion: 1, connected: true, origin: client.origin, profile, projectCount: projects.length,
      verified: ['profile-status', 'project-catalog', ...(snapshot ? ['source-revision-and-workspace'] : [])],
      ...(snapshot ? { source: { ...selected, revision: snapshot.revision, workspaceId: snapshot.workspaceId, valid: snapshot.analysis.valid } } : {}),
      unverified: ['guarded-write', 'GUI-drafts', 'visual-preview', 'player', 'export'],
      consistency: 'rechecked-profile-not-atomic', readOnly: true,
      readOnlyScope: 'No author/config writes or workspace migration; native status may ensure service directories exist.',
      next: snapshot ? 'Read source again before proposing; unsaved GUI drafts are separate.' : 'Select an observed gameName from projects; optionally rerun doctor with --game to verify a saved source snapshot.' };
  } catch (error) {
    if (!(error instanceof AuthorToolError)) throw error;
    throw new AuthorToolError(error.code, error.message, { ...error.details, origin: client.origin,
      hints: ['Start or inspect the intended local editor service; do not replay an ambiguous write.',
        `The compatibility default is ${DEFAULT_ORIGIN}; native Studio normally uses ${DESKTOP_ORIGIN}. Pass --origin explicitly.`,
        'No alternative origin was contacted. Verify the author profile before making a proposal.'] });
  }
}
export async function listAssets(client, { gameName, category = 'all' } = {}) {
  existingGame(gameName);
  if (![...CATEGORIES, 'all'].includes(category)) fail('INVALID_PATH', 'Choose a plain game name and a supported asset category.');
  const readCatalog = async parts => {
    const route = 'readGameAssets/' + [gameName, 'game', ...parts].map(encodeURIComponent).join('/');
    const value = await request(client, route);
    if (!record(value) || !Array.isArray(value.dirInfo) || value.dirInfo.length > 10000) fail('INVALID_SERVER_RESPONSE', 'Invalid asset catalog.');
    if (value.dirInfo.some(file => !record(file) || !safeSegment(file.name) || typeof file.isDir !== 'boolean')) fail('INVALID_SERVER_RESPONSE', 'Invalid asset entry.');
    return value.dirInfo;
  };
  // Older native templates omit optional categories. Inspect the game root
  // rather than treating every legacy directory-read 500 as an empty folder.
  const directories = new Set((await readCatalog([])).filter(file => file.isDir).map(file => file.name));
  const selectedCategories = category === 'all' ? CATEGORIES : [category];
  const results = [];
  for (const selected of selectedCategories.filter(item => directories.has(item))) {
    for (const file of await readCatalog([selected])) {
      results.push({ category: selected, name: file.name, path: `game/${selected}/${file.name}`, isDirectory: file.isDir,
        ...(Number.isSafeInteger(file.size) && file.size >= 0 ? { size: file.size } : {}) });
    }
  }
  return { gameName, coverage: 'category-top-level-metadata-only', assets: results,
    unavailableCategories: selectedCategories.filter(item => !directories.has(item)) };
}
function validAssetPath(path) {
  if (typeof path !== 'string' || path.length > 1024) return false;
  const parts = path.split('/');
  return parts.length >= 3 && parts[0] === 'game' && CATEGORIES.includes(parts[1])
    && parts.every(part => validLiteralSegment(part) && !part.startsWith('.'));
}
function assetTarget(gameName, path) {
  existingGame(gameName);
  if (!validAssetPath(path)) fail('INVALID_PATH', 'Choose a plain game/<category>/<file> path.');
  return { gameName, path };
}
function movePaths(path, destination) {
  const category = path?.split('/')?.[1];
  const extension = value => value.match(/\.[^.\/]+$/)?.[0]?.toLowerCase();
  return validAssetPath(destination) && !['scene', 'animation'].includes(category)
    && destination.startsWith('game/' + category + '/') && extension(path) && extension(path) === extension(destination)
    && !/[;{}$]/.test(destination) && destination.normalize('NFC').toLowerCase() !== path.normalize('NFC').toLowerCase();
}
const foldMedia = path => path.normalize('NFC').toLowerCase();
function folderPaths(path, destination) {
  if (!validAssetPath(path) || !validAssetPath(destination) || path.split('/')[1] !== destination.split('/')[1] ||
      ['scene', 'animation'].includes(path.split('/')[1]) || /[;{}$]/.test(destination)) return false;
  const [a,b] = [path,destination].map(name => foldMedia(name) + '/');
  return !a.startsWith(b) && !b.startsWith(a);
}
function mappingList(mappings, path, result = false) {
  if (!Array.isArray(mappings) || !mappings.length || mappings.length > 256) return false;
  const files = new Set(), parents = new Map(), prefix = 'game/' + path.split('/')[1] + '/';
  for (const item of mappings) {
    if (!record(item) || !validAssetPath(item.path) || !item.path.startsWith(prefix) || !movePaths(item.path, item.destination)) return false;
    if (result ? !Number.isSafeInteger(item.size) || item.size < 0 || item.size > 128 * 1024 * 1024 ||
      typeof item.revision !== 'string' || !HASH.test(item.revision) : Object.keys(item).some(key => !['path','destination'].includes(key))) return false;
    for (const name of [item.path, item.destination]) {
      const folded = foldMedia(name);
      if (files.has(folded) || parents.has(folded)) return false;
      files.add(folded);
      const parts = name.split('/');
      while (parts.length > 3) {
        parts.pop();
        const parent = parts.join('/'), key = foldMedia(parent);
        if (files.has(key) || parents.has(key) && parents.get(key) !== parent) return false;
        parents.set(key, parent);
      }
    }
  }
  return true;
}
function validGroup(plan, input) {
  const { kind, path, destination, mappings, current, directories } = plan;
  const folder = kind === 'folder', undo = input.operation === 'undo-move';
  if (!['batch','folder'].includes(kind) || !undo && kind !== input.operation.slice(5) ||
      !(folder && Array.isArray(mappings) && !mappings.length) && !mappingList(mappings, path, true)) return false;
  if (folder) {
    if (!folderPaths(path, destination) || !undo && destination !== input.destination ||
        mappings.some(item => !item.path.startsWith(path + '/') || item.destination !== destination + item.path.slice(path.length))) return false;
  } else if (path !== mappings[0].path || destination !== mappings[0].destination ||
      !undo && (input.mappings.length !== mappings.length ||
        mappings.some((item, i) => item.path !== input.mappings[i].path || item.destination !== input.mappings[i].destination))) return false;
  const names = new Set();
  if (!record(directories)) return false;
  for (const key of ['create','remove']) {
    const group = directories[key], original = (key === 'create') === undo;
    if (!Array.isArray(group) || group.length > 256 || original && !folder && group.length) return false;
    for (const name of group) {
      if (!validAssetPath(name) || names.has(foldMedia(name))) return false;
      names.add(foldMedia(name));
      if (original ? name !== path && !name.startsWith(path + '/') :
        !mappings.some(item => item.destination.startsWith(name + '/')) &&
        !(folder && (name === destination || name.startsWith(destination + '/') || destination.startsWith(name + '/')))) return false;
    }
  }
  if (folder && (!directories[undo ? 'create' : 'remove'].includes(path) ||
    plan.canCommit && !directories[undo ? 'remove' : 'create'].includes(destination))) return false;
  const assets = new Set(mappings.flatMap(item => [item.path, item.destination]));
  return plan.impacts.every(item => assets.has(item?.assetPath)) &&
    current.size === mappings.reduce((total, item) => total + item.size, 0) && current.size <= 512 * 1024 * 1024 &&
    current.revision === sha256(JSON.stringify(mappings.map(({path,destination,size,revision}) => ({path,destination,size,revision}))));
}
function referenceFile(path) {
  return typeof path === 'string' && path.split('/').every(validLiteralSegment)
    && /^(?:game\/(?:scene\/.+\.txt|config\.txt)|makenovel-(?:asset-credits\.json|figure-layouts\/[^/]+\.json))$/i.test(path);
}
function checkMoveHistory(value, category) {
  const ids = new Set();
  if ((value.moveHistoryUnavailable !== undefined && typeof value.moveHistoryUnavailable !== 'boolean') ||
      (value.moves !== undefined && (!Array.isArray(value.moves) || value.moves.length > 50))) {
    fail('INVALID_SERVER_RESPONSE', 'Invalid asset move history.');
  }
  for (const item of value.moves ?? []) {
    if (!record(item) || typeof item.id !== 'string' || !HASH.test(item.id) || ids.has(item.id)
        || !validAssetPath(item.path) || !(item.kind === 'folder' ? folderPaths : movePaths)(item.path, item.destination)
        || (item.kind !== undefined && (!['folder', 'batch'].includes(item.kind) || !Number.isSafeInteger(item.count) || item.count < (item.kind === 'folder' ? 0 : 1) || item.count > 256))
        || category !== 'all' && category !== item.path.split('/')[1] || !['pending', 'complete'].includes(item.state)
        || typeof item.createdAt !== 'string' || !Number.isFinite(Date.parse(item.createdAt))
        || !Number.isSafeInteger(item.references) || item.references < 0 || item.references > 128) {
      fail('INVALID_SERVER_RESPONSE', 'Invalid asset move record.');
    }
    ids.add(item.id);
  }
}

export async function listAssetCatalog(client, { gameName, category = 'all', scope = 'files' } = {}) {
  existingGame(gameName);
  if (![...CATEGORIES, 'all'].includes(category)) fail('INVALID_ARGUMENT', 'Unknown asset category.');
  if (scope !== 'files' && scope !== 'moves') fail('INVALID_ARGUMENT', 'Unknown asset catalog scope.');
  if (scope === 'moves') {
    const history = await request(client, 'authorAssets', { gameName, category, scope }, { defaultTimeoutMs: 60000 });
    if (!record(history) || history.schemaVersion !== 1 || history.coverage !== 'move-history' ||
        history.gameName !== gameName || history.category !== category || !HASH.test(history.workspaceId) ||
        !Array.isArray(history.moves) || history.assets !== undefined) fail('INVALID_SERVER_RESPONSE', 'Invalid move history.');
    checkMoveHistory(history, category);
    return history;
  }
  const value = await request(client, 'authorAssets', { gameName, category }, { defaultTimeoutMs: 60000 });
  if (!record(value) || value.gameName !== gameName || !HASH.test(value.workspaceId) || !HASH.test(value.revision)
      || !Array.isArray(value.assets) || value.assets.length > 4096 || !Array.isArray(value.unavailableCategories)
      || value.coverage !== 'recursive-ordinary-files-with-byte-revisions') fail('INVALID_SERVER_RESPONSE', 'Invalid recursive asset catalog.');
  const seen = new Set();
  for (const entry of value.assets) {
    if (!record(entry) || !CATEGORIES.includes(entry.category) || !HASH.test(entry.revision) || !Number.isSafeInteger(entry.size) || entry.size < 0
        || typeof entry.path !== 'string' || !entry.path.startsWith(`game/${entry.category}/`) || entry.name !== entry.path.split('/').at(-1)
        || (category !== 'all' && entry.category !== category) || seen.has(entry.path)) fail('INVALID_SERVER_RESPONSE', 'Invalid asset catalog entry.');
    try { assetTarget(gameName, entry.path); } catch { fail('INVALID_SERVER_RESPONSE', 'The catalog contains an unsafe asset path.'); }
    seen.add(entry.path);
  }
  if (value.directories !== undefined) {
    if (!Array.isArray(value.directories) || value.directories.length > 256) fail('INVALID_SERVER_RESPONSE', 'Invalid catalog directory list.');
    for (const path of value.directories) {
      if (!validAssetPath(path) || seen.has(path) || category !== 'all' && path.split('/')[1] !== category) {
        fail('INVALID_SERVER_RESPONSE', 'Invalid catalog directory.');
      }
      seen.add(path);
    }
  }
  checkMoveHistory(value, category);
  if (sha256(JSON.stringify(value.assets)) !== value.revision) fail('INVALID_SERVER_RESPONSE', 'Asset catalog revision does not match its entries.');
  return value;
}
export async function listAssetReferences(client, { gameName } = {}) {
  existingGame(gameName);
  const report = await request(client, 'authorAssetReferences', { gameName }, { defaultTimeoutMs: 60000 });
  if (report?.schemaVersion !== 1 || report.gameName !== gameName || typeof report.workspaceId !== 'string' || !HASH.test(report.workspaceId)
      || !Number.isSafeInteger(report.scenesScanned) || report.scenesScanned < 0 || !Array.isArray(report.references)) {
    fail('INVALID_SERVER_RESPONSE', 'Invalid asset reference report.');
  }
  for (const row of report.references) {
    if (!record(row) || !CATEGORIES.includes(row.category) || !['present', 'missing', 'dynamic', 'external', 'unresolved'].includes(row.status)
        || typeof row.expression !== 'string' || typeof row.command !== 'string' || typeof row.raw !== 'string'
        || !validAssetPath(row.scenePath) || !row.scenePath.startsWith('game/scene/') || !row.scenePath.endsWith('.txt')
        || !Number.isSafeInteger(row.line) || row.line < 1 || typeof row.sceneRevision !== 'string' || !HASH.test(row.sceneRevision)) {
      fail('INVALID_SERVER_RESPONSE', 'Invalid asset reference location or status.');
    }
    const local = row.status === 'present' || row.status === 'missing';
    if (local ? !validAssetPath(row.path) || !row.path.startsWith(`game/${row.category}/`) : row.path !== null) {
      fail('INVALID_SERVER_RESPONSE', 'Invalid asset reference path.');
    }
  }
  return report;
}
function decodeMedia(contentBase64) {
  if (typeof contentBase64 !== 'string' || contentBase64.length > Math.ceil(16 * 1024 * 1024 / 3) * 4
      || contentBase64.length % 4 !== 0 || /[^A-Za-z0-9+/=]/.test(contentBase64)) fail('INVALID_ARGUMENT', 'Canonical base64 within 16 MiB decoded is required.');
  const bytes = Buffer.from(contentBase64, 'base64');
  if (!bytes.length || bytes.length > 16 * 1024 * 1024 || bytes.toString('base64') !== contentBase64) fail('INVALID_ARGUMENT', 'Asset content must be nonempty canonical base64 within 16 MiB.');
  return bytes;
}
export async function importAsset(client, { gameName, path, contentBase64, expectedWorkspaceId, expectedRevision = null } = {}) {
  assetTarget(gameName, path); creationWorkspace(expectedWorkspaceId);
  if (expectedRevision !== null) fail('INVALID_ARGUMENT', 'Asset import only creates absent files (expectedRevision:null).');
  const bytes = decodeMedia(contentBase64);
  const revision = createHash('sha256').update(bytes).digest('hex');
  const value = await request(client, 'importAuthorAsset', { gameName, path, contentBase64, expectedWorkspaceId, expectedRevision: null });
  if (!record(value) || value.created !== true || value.gameName !== gameName || value.path !== path || value.workspaceId !== expectedWorkspaceId
      || value.revision !== revision || value.size !== bytes.length || value.requiresReseal !== true) fail('INVALID_SERVER_RESPONSE', 'Asset import response is ambiguous; inspect the catalog before retrying.');
  return value;
}
async function changeAsset(client, mode, { gameName, path, operation, expectedWorkspaceId, contentBase64, expectedPlanHash, destination, moveId, mappings } = {}) {
  assetTarget(gameName, path);
  creationWorkspace(expectedWorkspaceId);
  if (['scene', 'animation'].includes(path.split('/')[1])) fail('INVALID_PATH', 'Choose an existing image, audio or video asset.');
  const batch = operation === 'move-batch', folder = operation === 'move-folder';
  if (!['replace', 'delete', 'move', 'undo-move'].includes(operation) && !batch && !folder) fail('INVALID_ARGUMENT', 'Unknown asset operation.');
  if (batch ? !mappingList(mappings, path) || path !== mappings[0].path : mappings !== undefined) {
    fail('INVALID_ARGUMENT', 'Only move-batch takes a list of 1–256 distinct path and destination pairs in one media category.');
  }
  if (folder ? !folderPaths(path, destination) : operation === 'move' ? !movePaths(path, destination) : destination !== undefined) {
    fail('INVALID_ARGUMENT', 'Use --to only with move or move-folder. Keep the category and file format.');
  }
  if (operation === 'undo-move' ? typeof moveId !== 'string' || !HASH.test(moveId) : moveId !== undefined) {
    fail('INVALID_ARGUMENT', 'Only undo-move takes --move-id from the asset catalog.');
  }
  const commit = mode === 'commit';
  if (commit && (typeof expectedPlanHash !== 'string' || !HASH.test(expectedPlanHash))) fail('INVALID_ARGUMENT', 'Commit requires the planHash from the preview.');
  if (!commit && expectedPlanHash !== undefined) fail('INVALID_ARGUMENT', 'Provide a planHash only when committing.');
  if (operation !== 'replace' && contentBase64 !== undefined) fail('INVALID_ARGUMENT', 'Only a replacement accepts file content.');
  const body = { gameName, path, operation, expectedWorkspaceId, mode };
  if (operation === 'move' || folder) body.destination = destination;
  if (batch) body.mappings = mappings.map(({ path, destination }) => ({ path, destination }));
  if (operation === 'undo-move') body.moveId = moveId;
  let replacement = null;
  if (operation === 'replace') {
    const bytes = decodeMedia(contentBase64);
    replacement = { size: bytes.length, revision: sha256(bytes) };
    body.contentBase64 = contentBase64;
  }
  if (commit) body.expectedPlanHash = expectedPlanHash;
  const plan = await request(client, 'authorAssetChange', body, { defaultTimeoutMs: batch || folder || operation === 'undo-move' ? 180000 : 60000 });
  if (plan?.schemaVersion !== 1 || plan.gameName !== gameName || plan.workspaceId !== expectedWorkspaceId
      || plan.path !== path || plan.operation !== operation || typeof plan.planHash !== 'string' || !HASH.test(plan.planHash)
      || plan.committed !== commit || typeof plan.canCommit !== 'boolean' || typeof plan.requiresReseal !== 'boolean'
      || (commit && (plan.planHash !== expectedPlanHash || !plan.canCommit || !plan.requiresReseal))
      || typeof plan.current?.revision !== 'string' || !HASH.test(plan.current.revision) || !Number.isSafeInteger(plan.current.size) || plan.current.size < 0
      || (replacement ? plan.replacement?.revision !== replacement.revision || plan.replacement?.size !== replacement.size : plan.replacement !== null)
      || !Array.isArray(plan.blockers) || plan.blockers.some(blocker => typeof blocker !== 'string') || !Array.isArray(plan.impacts)) {
    fail('INVALID_SERVER_RESPONSE', 'Invalid asset change response. Inspect the target before retrying a commit.');
  }
  if (operation === 'move' || operation === 'undo-move' || folder || batch) {
    const grouped = folder || batch || operation === 'undo-move' && plan.kind !== undefined;
    if ((grouped ? !validGroup(plan, body) : !movePaths(path, plan.destination) || plan.mappings !== undefined || plan.kind !== undefined)
        || operation === 'move' && plan.destination !== destination
        || (operation === 'undo-move' ? plan.moveId !== moveId : commit ? typeof plan.moveId !== 'string' || !HASH.test(plan.moveId) : plan.moveId !== null)
        || !Array.isArray(plan.files) || plan.files.length > 128
        || plan.files.some(file => !record(file) || !referenceFile(file.path) || !HASH.test(file.before) || !HASH.test(file.after))
        || new Set(plan.files.map(file => file.path)).size !== plan.files.length
        || plan.diffs !== undefined && (!Array.isArray(plan.diffs) || plan.diffs.length > 100 ||
          !Number.isSafeInteger(plan.changedLines) || plan.changedLines < plan.diffs.length ||
          plan.diffs.some(item => !record(item) || !Number.isSafeInteger(item.line) || item.line < 1 ||
            typeof item.before !== 'string' || typeof item.after !== 'string' || item.before.length > 512 || item.after.length > 512 ||
            !plan.files.some(file => item.path === file.path)))) {
      fail('INVALID_SERVER_RESPONSE', 'Invalid destination, journal or reference files for this asset move.');
    }
  }
  for (const impact of plan.impacts) {
    if (!record(impact) || typeof impact.sourcePath !== 'string' || typeof impact.raw !== 'string' || typeof impact.reason !== 'string'
        || !(impact.line === null || (Number.isSafeInteger(impact.line) && impact.line >= 1))
        || !['scene', 'config', 'template', 'other'].includes(impact.kind) || !['direct', 'possible'].includes(impact.certainty)) {
      fail('INVALID_SERVER_RESPONSE', 'Invalid source location in asset change plan.');
    }
  }
  if (plan.canCommit && (plan.blockers.length || (operation === 'delete' && plan.impacts.length))) {
    fail('INVALID_SERVER_RESPONSE', 'Asset change eligibility conflicts with the returned references or blockers.');
  }
  return plan;
}
export function previewAssetChange(client, options) {
  return changeAsset(client, 'preview', options);
}
export function commitAssetChange(client, options) {
  return changeAsset(client, 'commit', options);
}
export async function readConfig(client, { gameName } = {}) {
  existingGame(gameName);
  const value = await request(client, 'authorConfig', { gameName });
  const snapshot = checkedSnapshot(value);
  if (value.gameName !== gameName || value.path !== 'game/config.txt') fail('INVALID_SERVER_RESPONSE', 'The config response selected another target.');
  const native = await loadNative();
  return { schemaVersion: 1, gameName, path: 'game/config.txt', ...snapshot, ...nativeJson(native.inspectAuthorConfig(snapshot.text)), readOnly: true };
}
export async function updateConfig(client, options = {}) {
  const { gameName, expectedWorkspaceId, expectedRevision, mode } = options;
  existingGame(gameName); creationWorkspace(expectedWorkspaceId);
  if (!HASH.test(expectedRevision ?? '') || !['preview', 'commit'].includes(mode)) fail('INVALID_ARGUMENT', 'An observed revision and explicit preview or commit mode are required.');
  const changes = JSON.parse(canonical(options.changes));
  const current = await readConfig(client, { gameName });
  if (current.workspaceId !== expectedWorkspaceId) fail('WORKSPACE_CHANGED', 'The selected config belongs to another workspace.');
  if (current.revision !== expectedRevision) fail('REVISION_CONFLICT', 'Config changed; reread before updating.');
  const native = await loadNative();
  const proposed = native.patchAuthorConfig(current.text, changes);
  const value = await request(client, 'updateAuthorConfig', { gameName, changes, expectedWorkspaceId, expectedRevision, mode });
  if (!record(value) || value.gameName !== gameName || value.path !== 'game/config.txt' || value.mode !== mode
      || value.workspaceId !== expectedWorkspaceId || value.baseRevision !== expectedRevision || value.text !== proposed.text
      || value.proposedRevision !== sha256(proposed.text) || value.committed !== (mode === 'commit')
      || (mode === 'commit' && value.revision !== sha256(proposed.text))) fail('INVALID_SERVER_RESPONSE', 'Config update response is ambiguous; reread the config before retrying.');
  return value;
}
export async function diagnoseScene(text) {
  const native = await loadNative(); checkedText(text);
  return { analysis: nativeJson(native.analyzeScene(text)), nodes: nativeJson(native.inspectSceneIdentity(text, native.parseNative(text)).nodes), executed: false };
}
export async function readSceneSnapshot(client, options) {
  const selected = target(options);
  return { ...selected, ...checkedSnapshot(await request(client, 'textSnapshot', selected)) };
}
export async function readScene(client, options) {
  const snapshot = await readSceneSnapshot(client, options);
  return { ...snapshot, ...await diagnoseScene(snapshot.text) };
}
function checkedNodeId(value) { if (typeof value !== 'string' || !NODE_ID.test(value) || value.includes('-concat')) fail('INVALID_OPERATION', 'A native stable node ID is required.'); return value; }
function safeResource(category, value) {
  const invalid = () => fail('UNSUPPORTED_STATEMENT', 'Use a static relative media URL. Encode literal # as %23 and % as %25.', { category, path: value });
  if (typeof value !== 'string' || value.length > 1024 || /[#{}]/.test(value)) invalid();
  // Scene arguments are URLs. Catalog lookups and commit prerequisites use
  // physical names, so decode once and never reinterpret a literal %20.
  const parts = value.split('/').map(part => {
    let name;
    try { name = decodeURIComponent(part); } catch { invalid(); }
    if (!validLiteralSegment(name) || name.startsWith('.')) invalid();
    return name;
  });
  return { category, path: parts.join('/') };
}
function resourcesFor(sentence) {
  const resources = [];
  const category = RESOURCE_COMMANDS[sentence.commandRaw];
  if (category && sentence.content) resources.push(safeResource(category, sentence.content));
  if (sentence.commandRaw === 'say') {
    const voice = sentence.args.find(arg => arg.key === 'vocal');
    if (voice && voice.value !== 'none') resources.push(safeResource('vocal', voice.value));
  }
  return resources;
}
async function applyOperations(baseText, operations, normalize) {
  const native = await loadNative(); checkedText(baseText);
  if (!Array.isArray(operations) || !operations.length || operations.length > MAX_OPERATIONS) fail('INVALID_OPERATION', 'Provide 1 to 64 explicit source operations.');
  const initialAnalysis = native.analyzeScene(baseText);
  if (!initialAnalysis.valid) fail('SCENE_VALIDATION_FAILED', 'Repair invalid source before preparing an AI proposal.', { diagnostics: initialAnalysis.diagnostics });
  let text = baseText; const normalized = [], changes = [], resources = [];
  for (let index = 0; index < operations.length; index++) {
    const op = operations[index]; let result, normalizedOperation;
    const ranges = native.parseNative(text);
    const identity = native.inspectSceneIdentity(text, ranges);
    const analysis = native.analyzeScene(text);
    if (op?.type === 'registerIds') {
      if (!exact(op, normalize ? ['type'] : ['type', 'assigned'])) fail('INVALID_OPERATION', 'registerIds has unexpected fields.');
      const eligibleStartLines = analysis.blocks.filter(block => block.graphicalEditable && ['command', 'dialogue'].includes(block.kind)).map(block => block.startLine - 1);
      let used = 0;
      if (!normalize && (!Array.isArray(op.assigned) || op.assigned.some(item => !exact(item, ['nodeId', 'startLine']) || !Number.isInteger(item.startLine)))) fail('INVALID_OPERATION', 'Invalid assigned identity list.');
      result = native.assignMissingNodeIds(text, ranges, () => normalize ? 'mn-' + randomUUID() : checkedNodeId(op.assigned[used++]?.nodeId), { eligibleStartLines });
      if (!normalize && !same(result.assigned, op.assigned)) fail('PROPOSAL_CONTENT_MISMATCH', 'The registered identities do not match current native source.');
      normalizedOperation = { type: 'registerIds', assigned: result.assigned };
    } else if (op?.type === 'patchDialogue') {
      if (!exact(op, ['type', 'nodeId', 'text'])) fail('INVALID_OPERATION', 'patchDialogue requires only nodeId and text.');
      checkedNodeId(op.nodeId);
      const node = identity.nodes.find(item => item.nodeId === op.nodeId);
      if (!node) fail('ID_NOT_FOUND', 'The requested stable node ID does not exist; text and line number are not identity.');
      const block = node && analysis.blocks.find(item => item.startLine === node.startLine + 1 && item.endLine === node.endLine + 1);
      if (!block || block.kind === 'advanced' || !['dialogue', 'command'].includes(block.kind) || block.command !== 'say') fail('UNSUPPORTED_STATEMENT', 'Only a native analyzed dialogue can be changed by this operation.');
      result = native.patchNodeDialogue(text, ranges, { nodeId: op.nodeId, text: op.text, allowImplicitDialogue: block.kind === 'dialogue' });
      normalizedOperation = { ...op };
    } else if (op?.type === 'insertBefore' || op?.type === 'insertPreset') {
      const isPreset = op.type === 'insertPreset', contentKey = isPreset ? 'preset' : 'statement';
      if (!exact(op, normalize ? ['type', 'beforeNodeId', contentKey] : ['type', 'beforeNodeId', contentKey, 'newNodeId'])) fail('INVALID_OPERATION', 'Insertion requires a stable anchor (or null) and exactly one statement or preset.');
      const presetInput = isPreset ? JSON.parse(canonical(op.preset)) : null;
      const statement = isPreset ? native.buildPerformancePreset(presetInput).statement : op.statement;
      let beforeStartLine = null;
      if (op.beforeNodeId !== null) {
        checkedNodeId(op.beforeNodeId);
        const anchor = identity.nodes.find(item => item.nodeId === op.beforeNodeId);
        if (!anchor) fail('ID_NOT_FOUND', 'The insertion anchor no longer exists.');
        beforeStartLine = anchor.startLine;
      }
      if (typeof statement !== 'string' || /[\r\n]/.test(statement) || statement.includes('@makenovel-node')) fail('UNSUPPORTED_STATEMENT', 'Insert exactly one native line without an existing identity.');
      const candidateAnalysis = native.analyzeScene(statement);
      const candidate = native.parseNative(statement).filter(sentence => !sentence.isLineBreakHolder && sentence.commandRaw !== 'comment');
      if (!candidateAnalysis.valid || candidateAnalysis.hasAdvanced || candidate.length !== 1 || !(INSERT_COMMANDS.includes(candidate[0].commandRaw) || (isPreset && candidate[0].commandRaw === 'setTempAnimation'))
          || candidateAnalysis.blocks.some(block => block.kind !== 'blank' && block.kind !== 'comment' && !block.graphicalEditable)) fail('UNSUPPORTED_STATEMENT', 'This statement is outside the reviewed insertion subset.', { diagnostics: candidateAnalysis.diagnostics });
      resources.push(...resourcesFor(candidate[0]));
      const newNodeId = normalize ? 'mn-' + randomUUID() : checkedNodeId(op.newNodeId);
      result = native.insertSceneStatement(text, ranges, beforeStartLine, statement, () => newNodeId, native.parseNative);
      normalizedOperation = isPreset ? { type: 'insertPreset', beforeNodeId: op.beforeNodeId, preset: presetInput, newNodeId }
        : { type: 'insertBefore', beforeNodeId: op.beforeNodeId, statement, newNodeId };
    } else fail('INVALID_OPERATION', 'Unknown author operation.');
    text = checkedText(result.source);
    normalized.push(normalizedOperation); changes.push({ index, type: op.type, changes: result.changes });
  }
  const analysis = native.analyzeScene(text);
  if (!analysis.valid || native.hasUnreviewedAdvancedChanges(initialAnalysis, analysis)) fail('SCENE_VALIDATION_FAILED', 'The proposal would introduce invalid or unreviewed source.', { diagnostics: analysis.diagnostics });
  return { operations: normalized, proposedText: text, proposedRevision: sha256(text), changes, analysis: nativeJson(analysis),
    resources: resources.filter((item, index) => resources.findIndex(other => same(item, other)) === index) };
}
export async function createProposal(client, { gameName, path = 'game/scene/start.txt', operations } = {}) {
  const scene = await readScene(client, { gameName, path });
  const computed = await applyOperations(scene.text, operations, true);
  if (computed.proposedText === scene.text) fail('NO_CHANGES', 'The proposal does not change any source bytes.');
  const proposal = { schemaVersion: 1, kind: 'makenovel-author-proposal', origin: client.origin, gameName, path,
    workspaceId: scene.workspaceId, baseRevision: scene.revision, baseText: scene.text, ...computed };
  return { ...proposal, proposalHash: computeProposalHash(proposal) };
}
const PROPOSAL_KEYS = ['schemaVersion', 'kind', 'origin', 'gameName', 'path', 'workspaceId', 'baseRevision', 'baseText', 'operations', 'proposedText', 'proposedRevision', 'changes', 'analysis', 'resources', 'proposalHash'];
async function checkedProposal(value) {
  // Keep a private JSON snapshot across native compilation and HTTP awaits.
  // A library caller must not be able to mutate reviewed bytes in flight.
  const proposal = JSON.parse(canonical(value));
  if (!exact(proposal, PROPOSAL_KEYS) || proposal.schemaVersion !== 1 || proposal.kind !== 'makenovel-author-proposal'
      || ['workspaceId', 'baseRevision', 'proposedRevision', 'proposalHash'].some(key => typeof proposal[key] !== 'string' || !HASH.test(proposal[key]))) fail('INVALID_PROPOSAL', 'Unknown or malformed proposal; preserve it and generate a new one.');
  target(proposal); checkedOrigin(proposal.origin); checkedText(proposal.baseText); checkedText(proposal.proposedText);
  if (computeProposalHash(proposal) !== proposal.proposalHash) fail('PROPOSAL_HASH_MISMATCH', 'Proposal contents changed after creation.');
  if (sha256(proposal.baseText) !== proposal.baseRevision) fail('PROPOSAL_CONTENT_MISMATCH', 'Base source bytes do not match the expected revision.');
  const computed = await applyOperations(proposal.baseText, proposal.operations, false);
  for (const key of ['operations', 'proposedText', 'proposedRevision', 'changes', 'analysis', 'resources']) {
    if (!same(proposal[key], computed[key])) fail('PROPOSAL_CONTENT_MISMATCH', 'Proposal output differs from the native operations.', { field: key });
  }
  if (proposal.baseText === proposal.proposedText) fail('NO_CHANGES', 'The proposal does not change source.');
  return proposal;
}
function diffSummary(before, after) {
  const oldLines = before.split('\n'), newLines = after.split('\n');
  let prefix = 0; while (prefix < oldLines.length && prefix < newLines.length && oldLines[prefix] === newLines[prefix]) prefix++;
  let suffix = 0; while (suffix < oldLines.length - prefix && suffix < newLines.length - prefix && oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]) suffix++;
  return { firstLine: prefix + 1, removed: oldLines.slice(prefix, oldLines.length - suffix), added: newLines.slice(prefix, newLines.length - suffix),
    note: 'One contiguous review hunk; exact per-operation UTF-16 ranges are in changes. CR and BOM are preserved in JSON.' };
}
export async function reviewProposal(value) {
  const proposal = await checkedProposal(value);
  return { proposalHash: proposal.proposalHash, gameName: proposal.gameName, path: proposal.path, baseRevision: proposal.baseRevision,
    proposedRevision: proposal.proposedRevision, changes: proposal.changes, analysis: proposal.analysis, resources: proposal.resources,
    diff: diffSummary(proposal.baseText, proposal.proposedText), executed: false };
}
export async function validateProposal(client, value) {
  const proposal = await checkedProposal(value);
  if (client.origin !== proposal.origin) fail('ORIGIN_MISMATCH', 'The proposal belongs to a different local editor origin.');
  const current = await readScene(client, proposal);
  if (current.workspaceId !== proposal.workspaceId) fail('WORKSPACE_CHANGED', 'The author workspace changed; keep both sources and regenerate the proposal.');
  if (current.revision !== proposal.baseRevision || current.text !== proposal.baseText) fail('REVISION_CONFLICT', 'The source changed after proposal creation; keep both versions and regenerate.', { expectedRevision: proposal.baseRevision, actualRevision: current.revision });
  const resourceChecks = [], diagnostics = [];
  const catalogs = new Map();
  for (const resource of proposal.resources) {
    const nested = resource.path.includes('/'), catalogKey = `${resource.category}:${nested ? 'recursive' : 'top'}`;
    if (!catalogs.has(catalogKey)) catalogs.set(catalogKey, await (nested ? listAssetCatalog : listAssets)(client, { gameName: proposal.gameName, category: resource.category }));
    const found = catalogs.get(catalogKey).assets.some(asset => !asset.isDirectory && (nested ? asset.path === `game/${resource.category}/${resource.path}` : asset.name === resource.path));
    resourceChecks.push({ ...resource, exists: found });
    if (!found) diagnostics.push({ code: 'RESOURCE_NOT_FOUND', severity: 'error', message: 'An inserted resource is absent from the current native catalog.', ...resource });
  }
  return { valid: diagnostics.length === 0, proposalHash: proposal.proposalHash, diagnostics, resourceChecks,
    currentRevision: current.revision, workspaceId: current.workspaceId, executed: false };
}
export async function commitProposal(client, value, { expectedProposalHash } = {}) {
  if (typeof expectedProposalHash !== 'string' || !HASH.test(expectedProposalHash)) fail('REVIEW_HASH_REQUIRED', 'Supply the exact digest from a reviewed proposal.');
  const proposal = await checkedProposal(value);
  if (proposal.proposalHash !== expectedProposalHash) fail('REVIEW_HASH_MISMATCH', 'The selected proposal differs from the reviewed digest.');
  const validation = await validateProposal(client, proposal);
  if (!validation.valid) fail('PROPOSAL_VALIDATION_FAILED', 'Resolve proposal diagnostics before committing.', { diagnostics: validation.diagnostics });
  const requiredAssets = proposal.resources.map(({ category, path }) => `game/${category}/${path}`);
  // A service that predates asset-aware commits must not silently ignore these prerequisites.
  const saved = checkedSnapshot(await request(client, requiredAssets.length ? 'saveSceneWithAssets' : 'saveTextSnapshot', {
    gameName: proposal.gameName, path: proposal.path, text: proposal.proposedText,
    expectedRevision: proposal.baseRevision, expectedWorkspaceId: proposal.workspaceId,
    ...(requiredAssets.length ? { requiredAssets } : {}),
  }));
  if (saved.workspaceId !== proposal.workspaceId || saved.revision !== proposal.proposedRevision || saved.text !== proposal.proposedText) fail('COMMIT_UNCONFIRMED', 'The save response differs from the proposal. Reread before retry; the server may have written.');
  return { committed: true, gameName: proposal.gameName, path: proposal.path, revision: saved.revision, workspaceId: saved.workspaceId,
    proposalHash: proposal.proposalHash, requiresReseal: true, executed: false };
}

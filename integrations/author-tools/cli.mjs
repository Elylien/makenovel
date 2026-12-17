import { readFile, stat, writeFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { AuthorToolError, createClient, getCapabilities, getDiscovery, getSchema, getCliHelp, checkConnection, getCommands, getPresets, createPresetOperations, getWorkspace, createProject, createScene, listProjects, listAssets, listAssetCatalog, listAssetReferences, importAsset, previewAssetChange, commitAssetChange, readConfig, updateConfig, listScenes, inspectStory, searchStory, runStory, readScene, diagnoseScene, createProposal, reviewProposal, validateProposal, commitProposal } from './author-tools.mjs';
import { COMMANDS } from './interface-contract.mjs';

const ALLOWED = Object.fromEntries(Object.entries(COMMANDS).map(([key, value]) => [key, Object.keys(value.options)]));
const fail = (code, message) => { throw new AuthorToolError(code, message); };
async function localFile(filename, json = true) {
  if (!filename) fail('INVALID_ARGUMENT', 'A local input file is required.');
  const entry = await stat(filename);
  if (!entry.isFile() || entry.size > 16 * 1024 * 1024) fail('FILE_TOO_LARGE', 'Input must be a regular file within 16 MiB.');
  const bytes = await readFile(filename);
  if (bytes.length > 16 * 1024 * 1024) fail('FILE_TOO_LARGE', 'Input files are limited to 16 MiB.');
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes); }
  catch { fail('INVALID_UTF8', 'Input must be valid UTF-8.'); }
  if (!json) return text;
  try { return JSON.parse(text.replace(/^\uFEFF/, '')); } catch { fail('INVALID_JSON', 'Input must contain valid JSON.'); }
}
async function localAsset(filename) {
  if (!filename) fail('INVALID_ARGUMENT', 'A local media file is required.');
  const entry = await stat(filename);
  if (!entry.isFile() || entry.size < 1 || entry.size > 16 * 1024 * 1024) fail('FILE_TOO_LARGE', 'Select a nonempty regular media file within 16 MiB.');
  const bytes = await readFile(filename);
  if (!bytes.length || bytes.length > 16 * 1024 * 1024) fail('FILE_TOO_LARGE', 'Asset changed size or exceeds 16 MiB.');
  return bytes.toString('base64');
}
const mediaExtension = path => extname(path).toLowerCase().replace(/^\.jpeg$/, '.jpg');
async function assetChange(client, options) {
  const { game, path, workspace, operation, mode, file, to: destination, 'move-id': moveId, 'plan-hash': expectedPlanHash } = options;
  if (!['preview', 'commit'].includes(mode)) fail('INVALID_ARGUMENT', 'Choose --mode preview or commit.');
  const input = { gameName: game, path, expectedWorkspaceId: workspace, operation, expectedPlanHash, destination, moveId };
  if (operation === 'replace') {
    if (!file || !path || !mediaExtension(path) || mediaExtension(file) !== mediaExtension(path)) {
      fail('INVALID_ARGUMENT', 'Replacement requires --file with the target media extension (.jpg and .jpeg are equivalent).');
    }
    input.contentBase64 = await localAsset(file);
  } else if (operation === 'move-batch') {
    input.mappings = await localFile(file);
    input.path ??= input.mappings?.[0]?.path;
  } else if (file) fail('INVALID_ARGUMENT', 'Use --file only for replacement or move-batch.');
  return mode === 'preview' ? previewAssetChange(client, input) : commitAssetChange(client, input);
}
try {
  const [command, ...args] = process.argv.slice(2);
  if (!command || command === '--help' || command === 'help') {
    if (args.length > (command === 'help' ? 1 : 0)) fail('INVALID_ARGUMENT', 'Use help or help <command>.');
    console.log(JSON.stringify(getCliHelp(command === 'help' ? args[0] : undefined), null, 2));
  }
  else if (Object.hasOwn(ALLOWED, command) && args.length === 1 && args[0] === '--help') {
    console.log(JSON.stringify(getCliHelp(command), null, 2));
  }
  else {
    if (!Object.hasOwn(ALLOWED, command)) fail('INVALID_ARGUMENT', 'Unknown command. Use --help.');
    const options = {};
    for (let i = 0; i < args.length; i += 2) {
      const key = args[i]?.replace(/^--/, '');
      const literalQuery = command === 'search-story' && key === 'query';
      if (!args[i]?.startsWith('--') || !ALLOWED[command].includes(key) || Object.hasOwn(options, key) || !args[i + 1] || (!literalQuery && args[i + 1].startsWith('--'))) fail('INVALID_ARGUMENT', 'Unknown, duplicate or incomplete command option.');
      options[key] = args[i + 1];
    }
    // Keep existing validation/error codes in the command implementations.
    // Help describes required/default fields without replacing those contracts.
    const client = Object.hasOwn(COMMANDS[command].options, 'origin') ? createClient({ origin: options.origin, ...(command === 'create-project' ? { timeoutMs: 60000 } : {}) }) : null;
    const selected = { gameName: options.game, ...(options.path ? { path: options.path } : {}) };
    let result;
    if (command === 'capabilities') result = getCapabilities();
    else if (command === 'discover') result = getDiscovery();
    else if (command === 'schema') result = getSchema(options.name);
    else if (command === 'doctor') result = await checkConnection(client, { gameName: options.game, path: options.path });
    else if (command === 'commands') result = await getCommands();
    else if (command === 'presets') result = await getPresets();
    else if (command === 'preset-operations') {
      result = await createPresetOperations({ preset: await localFile(options.input), beforeNodeId: options.before ?? null });
      if (options.out) { await writeFile(options.out, JSON.stringify(result.operations, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' }); result.operationsFile = options.out; }
    }
    else if (command === 'projects') result = await listProjects(client);
    else if (command === 'workspace') result = await getWorkspace(client);
    else if (command === 'create-project') result = await createProject(client, { gameName: options.game, title: options.title, expectedWorkspaceId: options.workspace });
    else if (command === 'create-scene') result = await createScene(client, { ...selected, text: await localFile(options.file, false), expectedWorkspaceId: options.workspace });
    else if (command === 'assets') result = await listAssets(client, { gameName: options.game, category: options.category });
    else if (command === 'asset-catalog') result = await listAssetCatalog(client, { gameName: options.game, category: options.category, scope: options.scope });
    else if (command === 'asset-references') result = await listAssetReferences(client, { gameName: options.game });
    else if (command === 'asset-change') result = await assetChange(client, options);
    else if (command === 'import-asset') result = await importAsset(client, { ...selected, contentBase64: await localAsset(options.file), expectedWorkspaceId: options.workspace });
    else if (command === 'config') result = await readConfig(client, { gameName: options.game });
    else if (command === 'config-update') result = await updateConfig(client, { gameName: options.game, changes: await localFile(options.changes), expectedRevision: options.revision, expectedWorkspaceId: options.workspace, mode: options.mode });
    else if (command === 'scenes') result = await listScenes(client, { gameName: options.game });
    else if (command === 'inspect') result = await inspectStory(client, { gameName: options.game, entryPath: options.entry });
    else if (command === 'search-story') {
      const caseFlag = options['case-sensitive'];
      if (caseFlag !== undefined && !['true', 'false'].includes(caseFlag)) fail('INVALID_ARGUMENT', 'Use --case-sensitive true or false.');
      const decimal = value => value === undefined ? undefined : /^\d+$/.test(value) ? Number(value) : NaN;
      result = await searchStory(client, { gameName: options.game, query: options.query,
        caseSensitive: caseFlag === 'true', offset: decimal(options.offset), limit: decimal(options.limit), expectedSearchRevision: options['search-revision'] });
    }
    else if (command === 'run-story') result = await runStory(client, await localFile(options.plan));
    else if (command === 'source') result = await readScene(client, selected);
    else if (command === 'diagnose') result = await diagnoseScene(await localFile(options.file, false));
    else if (command === 'review') result = await reviewProposal(await localFile(options.proposal));
    else if (command === 'validate') result = await validateProposal(client, await localFile(options.proposal));
    else if (command === 'commit') result = await commitProposal(client, await localFile(options.proposal), { expectedProposalHash: options['review-hash'] });
    else if (command === 'propose') {
      if (!options.out) fail('INVALID_ARGUMENT', '--out is required; existing files are never overwritten.');
      const proposal = await createProposal(client, { ...selected, operations: await localFile(options.operations) });
      await writeFile(options.out, JSON.stringify(proposal, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
      result = { proposalFile: options.out, proposalHash: proposal.proposalHash, ...(await reviewProposal(proposal)), committed: false };
    }
    console.log(JSON.stringify(result, null, 2));
  }
} catch (error) {
  console.error(JSON.stringify({ error: { code: error.code ?? 'TOOL_ERROR', message: error.message, ...(error.details ? { details: error.details } : {}) } }, null, 2));
  process.exitCode = 1;
}

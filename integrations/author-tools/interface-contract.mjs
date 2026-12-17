// Offline discovery metadata. Runtime semantic validation remains authoritative.
export const DEFAULT_ORIGIN = 'http://127.0.0.1:3001';
export const DESKTOP_ORIGIN = 'http://127.0.0.1:3011';
const option = (description, required = false, extra = {}) => ({ type: 'string', description, required, ...extra });
const origin = option('Explicit running Terre origin; no automatic port scan or fallback.', false, { default: DEFAULT_ORIGIN, desktopExample: DESKTOP_ORIGIN });
const game = option('Observed gameName from projects, not its display title.', true);
const scenePath = option('Existing source path beneath game/scene; lowercase .txt.', false, { default: 'game/scene/start.txt' });
const proposal = option('UTF-8 proposal artifact produced by propose; never hand-edit its digest.', true, { schema: 'proposal' });
const network = { origin };
const workspace = option('Observed workspaceId returned by workspace or source; no implicit workspace selection.', true);
const command = (api, description, options, effect, example, result) => ({ api, description, options, effect, example, result });

const commandDefinitions = {
  capabilities: command('getCapabilities', 'List supported author operations and explicit limits.', {}, 'local-read', 'capabilities', 'Capability object; unsupported features are not implied by native command definitions.'),
  discover: command('getDiscovery', 'Discover every CLI command, option, schema, API name and result rule.', {}, 'local-read', 'discover', 'Machine-readable interface manifest; no service access.'),
  schema: command('getSchema', 'Read a JSON Schema for a local input or generated artifact.', { name: option('Schema name, or omit to list available schemas.', false, { enum: ['operations', 'proposal', 'route-plan', 'project-creation', 'scene-creation', 'asset-import', 'asset-change', 'config-changes', 'performance-preset'] }) }, 'local-read', 'schema --name route-plan', 'JSON Schema 2020-12; semantic source/identity checks still apply.'),
  commands: command('getCommands', 'List locked native commands and the subset this tool can insert.', {}, 'local-read', 'commands', 'commands[].insertable distinguishes discovery from authoring support.'),
  presets: command('getPresets', 'List the same performance presets offered by the graphical editor.', {}, 'local-read', 'presets', 'Descriptors and parameter bounds only; no visual playback. Use preset-operations then the existing proposal workflow.'),
  'preset-operations': command('createPresetOperations', 'Build one safe insertPreset operation using the shared graphical preset builder.', { input: option('UTF-8 preset input JSON.', true, { schema: 'performance-preset' }), before: option('Observed nodeId to insert before; omit to append at scene end.'), out: option('Optional new operations JSON artifact; existing files are refused.') }, 'local-read-or-artifact-write', 'preset-operations --input jump.json --before observed-ending-id --out jump-operations.json', 'No author write. operations can be passed to propose; generated statement is for review. Arbitrary motion JSON is not enabled.'),
  doctor: command('checkConnection', 'Read the selected service profile and project catalog; optionally verify one source snapshot.', { ...network, game: { ...game, required: false }, path: { ...scenePath, requires: 'game' } }, 'service-read', 'doctor --origin http://127.0.0.1:3011 --game my-game', 'connected=true verifies only listed read endpoints. No author/config writes, migration, renderer or player checks; native status may ensure service directories exist.'),
  projects: command('listProjects', 'List saved projects.', network, 'service-read', 'projects --origin http://127.0.0.1:3011', 'Array of {name, gameName}; use gameName as the target.'),
  workspace: command('getWorkspace', 'Read workspace identity and supported creation capabilities.', network, 'service-read', 'workspace --origin http://127.0.0.1:3011', 'workspaceId identifies the explicit author library; creation.project is currently Windows-only.'),
  'create-project': command('createProject', 'Create a blank MakeNovel project with an end-only start.txt and its own Game_key. Existing projects are protected.', { ...network, workspace, game: { ...game, description: 'New safe game directory name; must not already exist.' }, title: option('Native display title, single-line, at most 128 UTF-16 units, no semicolons.', true) }, 'author-project-create', 'create-project --origin http://127.0.0.1:3011 --workspace <observed-hash> --game new-story --title 新作品', 'Require created=true. Windows atomically publishes a prepared template; duplicate names refuse. Inspect after ambiguous failure before retrying.'),
  'create-scene': command('createScene', 'Create an absent validated UTF-8 scene, preserving its bytes and node identities.', { ...network, workspace, game, path: { ...scenePath, required: true, description: 'New game/scene/*.txt path; nested ordinary folders may be created.' }, file: option('Local UTF-8 native scene source, within 2 MiB.', true, { schema: 'scene-creation' }) }, 'author-scene-create', 'create-scene --origin http://127.0.0.1:3011 --workspace <observed-hash> --game new-story --path game/scene/chapter.txt --file chapter.txt', 'Require created=true and check returned revision. Uses expectedRevision:null; existing targets never change. Empty parent directories may remain after failed publication.'),
  assets: command('listAssets', 'List top-level asset metadata for supported categories.', { ...network, game, category: option('Native asset category.', false, { default: 'all', enum: ['all', 'background', 'figure', 'bgm', 'se', 'vocal', 'scene', 'animation', 'video'] }) }, 'service-read', 'assets --origin http://127.0.0.1:3011 --game my-game --category figure', 'Metadata only; does not decode or play assets.'),
  'asset-catalog': command('listAssetCatalog', 'List media and revisions or read move history without scanning media.', { ...network, game, scope: option('Use moves if a large catalog prevents recovery.', false, { default:'files', enum:['files','moves'] }), category: option('Native asset category; select one to limit scanning.', false, { default: 'all', enum: ['all', 'background', 'figure', 'bgm', 'se', 'vocal', 'scene', 'animation', 'video'] }) }, 'service-read', 'asset-catalog --origin http://127.0.0.1:3011 --game my-game --category figure', 'Files include SHA256, directory names, workspaceId, catalog revision and recent move records. Scope moves returns only the journal list with coverage move-history. Hidden files omitted; links refuse. Rechecked reads are not an atomic snapshot or media decoding.'),
  'asset-references': command('listAssetReferences', 'Find asset uses in saved scenes and locate their source statements.', { ...network, game }, 'service-read', 'asset-references --origin http://127.0.0.1:3011 --game my-game', 'Inspect references[].status for present, missing, dynamic, external or unresolved uses. Each row includes its expression, scenePath, one-based physical line, raw statement and sceneRevision.'),
  'asset-change': { ...command('previewAssetChange', 'Preview or commit a media change, folder move, batch move or undo.', { ...network, workspace, game,
    path: option('Original game/<media category>/<file or folder> path. For undo use the recorded path. In move-batch it defaults to the first source.'),
    operation: option('Change media or undo one reviewed transaction.', true, { enum: ['replace', 'delete', 'move', 'move-batch', 'move-folder', 'undo-move'] }),
    to: option('New path in the same category for move or move-folder. A folder destination must not exist.'),
    'move-id': option('Only for undo-move. Use a pending or completed id from asset-catalog moves.'),
    mode: option('Preview the impact or commit the exact previewed change.', true, { enum: ['preview', 'commit'] }),
    file: option('For move-batch, a UTF-8 JSON array of 1–256 {path, destination} pairs. For replace, same-format media within 16 MiB. Repeat for commit.'),
    'plan-hash': option('Required for commit. Use the planHash returned by preview.') }, 'author-asset-preview-or-write',
    'asset-change --origin http://127.0.0.1:3011 --workspace <observed-hash> --game my-game --path game/background/背景.png --operation replace --file background.png --mode preview',
    'Read impacts, blockers and canCommit. Commit with the same target, operation and content, and the exact plan hash. A successful commit returns committed:true and requiresReseal:true.'),
    schema: 'asset-change', apiByMode: { preview: 'previewAssetChange', commit: 'commitAssetChange' } },
  'import-asset': command('importAsset', 'Import one absent image/audio/video file, preserving existing assets.', { ...network, workspace, game, path: option('New plain game/<category>/<file> path; Chinese subdirectories allowed.', true), file: option('Local binary media file, nonempty and within 16 MiB.', true) }, 'author-asset-create', 'import-asset --origin http://127.0.0.1:3011 --workspace <observed-hash> --game my-game --path game/background/背景.png --file background.png', 'Require created=true. Backend checks extension/basic signature and publishes without overwrite. Not full decoding; requires reseal. Reread catalog after ambiguous failures.'),
  config: command('readConfig', 'Read exact saved native configuration, revision and editable field rules.', { ...network, game }, 'service-read', 'config --origin http://127.0.0.1:3011 --game my-game', 'Saved text, workspaceId, byte revision and parsed fields. Game_key is read-only; duplicate fields require editor review.'),
  'config-update': command('updateConfig', 'Preview or explicitly commit selected config fields with byte and workspace protection.', { ...network, workspace, game, revision: option('Exact config byte revision from config.', true), changes: option('UTF-8 object of editable config field values.', true, { schema: 'config-changes' }), mode: option('preview does not write; commit writes exact selected fields if the revision still matches.', true, { enum: ['preview', 'commit'] }) }, 'author-config-preview-or-write', 'config-update --origin http://127.0.0.1:3011 --workspace <observed-hash> --game my-game --revision <observed-hash> --changes config-changes.json --mode preview', 'Check committed and mode. Unrelated bytes/BOM/endings and Game_key are retained. Selected assets must exist. Commit requires reseal; GUI refreshes saved config.'),
  source: command('readScene', 'Read saved text, byte revision, workspace identity and native analysis.', { ...network, game, path: scenePath }, 'service-read', 'source --origin http://127.0.0.1:3011 --game my-game', 'Saved source only. nodes.startLine is zero-based; analysis.blocks.startLine is one-based.'),
  scenes: command('listScenes', 'List the recursive saved scene catalog.', { ...network, game }, 'service-read', 'scenes --origin http://127.0.0.1:3011 --game my-game', 'Metadata only, not an atomic workspace snapshot.'),
  inspect: command('inspectStory', 'Inspect saved static references without executing conditions or story.', { ...network, game, entry: { ...scenePath, description: 'Expected entry; the full saved scene catalog is still inspected.' } }, 'service-read', 'inspect --origin http://127.0.0.1:3011 --game my-game', 'Exit 0 can include content errors; inspect summary.errorCount and diagnostics.'),
  'search-story': command('searchStory', 'Find literal text across all saved scenes, including dialogue, commands and comments.', {
    ...network, game, query: option('Single-line search text, 1–256 UTF-16 units; spaces and punctuation are literal.', true),
    'case-sensitive': option('Match letter case exactly.', false, { default: 'false', enum: ['true', 'false'] }),
    offset: option('Number of matching lines to skip, zero or more.', false, { default: '0' }),
    limit: option('Maximum matching lines per page, 1–100.', false, { default: '50' }),
    'search-revision': option('searchRevision from a previous page of the same query. Rejects pagination after a saved source change.'),
  }, 'service-read', 'search-story --origin http://127.0.0.1:3011 --game my-game --query 关键词',
  'Rows are ordered by path and physical line. line and column are one-based. ranges are zero-based UTF-16 intervals within excerpt. totalMatches counts every non-overlapping occurrence; matchCount includes occurrences outside the excerpt.'),
  'run-story': command('runStory', 'Execute bounded native control flow over checked saved snapshots.', { ...network, plan: option('UTF-8 route plan JSON.', true, { schema: 'route-plan' }) }, 'service-read', 'run-story --origin http://127.0.0.1:3011 --plan route-plan.json', 'Exit 0 includes blocked/choice-required/limit-reached. Inspect status, reason and omissions.'),
  diagnose: command('diagnoseScene', 'Analyze local UTF-8 scene text without writing or executing it.', { file: option('UTF-8 native scene file, within 2 MiB source limit.', true) }, 'local-read', 'diagnose --file draft.txt', 'Native analysis and node identity; executed=false.'),
  propose: command('createProposal', 'Prepare a bounded source proposal in a new local file.', { ...network, game, path: scenePath, operations: option('UTF-8 array of explicit operations.', true, { schema: 'operations' }), out: option('New artifact path; parent must exist and existing files are refused.', true) }, 'local-artifact-write', 'propose --origin http://127.0.0.1:3011 --game my-game --operations operations.json --out proposal.json', 'committed=false; no author file is changed.'),
  review: command('reviewProposal', 'Replay and inspect an existing proposal locally.', { proposal }, 'local-read', 'review --proposal proposal.json', 'Exact proposalHash, changes and diff; not a commit or digital signature.'),
  validate: command('validateProposal', 'Recheck proposal, current revision/workspace and referenced assets.', { ...network, proposal }, 'service-read', 'validate --origin http://127.0.0.1:3011 --proposal proposal.json', 'Exit 0 does not mean valid=true; inspect valid and diagnostics.'),
  commit: command('commitProposal', 'Commit the exact reviewed proposal through the existing guarded transaction.', { ...network, proposal, 'review-hash': option('Exact SHA256 proposalHash returned by review.', true) }, 'author-source-write', 'commit --origin http://127.0.0.1:3011 --proposal proposal.json --review-hash <observed-hash>', 'Require committed=true; reread after ambiguous transport failure, never blindly replay.'),
};
function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) { Object.values(value).forEach(freeze); Object.freeze(value); }
  return value;
}
export const COMMANDS = freeze(commandDefinitions);

const hash = { type: 'string', pattern: '^[a-f0-9]{64}$' };
const mediaPath = { type: 'string', maxLength: 1024, pattern: '^game/(background|figure|bgm|se|vocal|video)/.+' };
const nodeId = { type: 'string', pattern: '^[A-Za-z][A-Za-z0-9._:-]{0,95}$', description: 'Must be observed from source; -concat synthetic identities are refused.' };
const source = { type: 'string', description: 'Lossless UTF-8 text, no NUL, at most 2 MiB encoded bytes. This byte bound and parser semantics are checked by the tool.' };
const targetGame = { type: 'string', minLength: 1, maxLength: 255, description: 'Observed safe game directory segment, at most 255 UTF-16 code units. JSON Schema maxLength is only an outer bound. Windows reserved names, separators and disguised traversal are rejected by runtime validation.' };
const targetPath = { type: 'string', maxLength: 1024, pattern: '^game/scene/.+\\.txt$', description: 'Safe relative scene path, at most 1024 UTF-16 code units. JSON Schema maxLength is only an outer bound; each segment is separately checked. No traversal or encoded traversal.' };
const obj = (properties, required = Object.keys(properties)) => ({ type: 'object', properties, required, additionalProperties: false });
const patch = obj({ type: { const: 'patchDialogue' }, nodeId, text: { type: 'string', description: 'Finite single-line native dialogue body; speaker and surrounding source are preserved.' } });
const insert = obj({ type: { const: 'insertBefore' }, beforeNodeId: { anyOf: [nodeId, { type: 'null' }] }, statement: { type: 'string', description: 'One allowed native statement without an identity marker or newline.' } });
const register = obj({ type: { const: 'registerIds' } });
const performancePreset = obj({ presetId: { type: 'string', description: 'An id returned by presets.' }, target: { type: 'string', maxLength: 96 },
  resource: { type: 'string', maxLength: 1024 }, durationMs: { type: 'integer', minimum: 0, maximum: 10000 },
  amplitude: { type: 'integer', minimum: 8, maximum: 240 }, next: { type: 'boolean', default: true } }, ['presetId']);
const insertPreset = obj({ type: { const: 'insertPreset' }, beforeNodeId: { anyOf: [nodeId, { type: 'null' }] }, preset: performancePreset });
const operations = { type: 'array', minItems: 1, maxItems: 64, items: { oneOf: [register, patch, insert, insertPreset] } };
const normalized = { ...operations, items: { oneOf: [
  obj({ ...register.properties, assigned: { type: 'array', items: obj({ nodeId, startLine: { type: 'integer', minimum: 0 } }) } }),
  patch,
  obj({ ...insert.properties, newNodeId: nodeId }),
  obj({ ...insertPreset.properties, newNodeId: nodeId }),
] } };
const variableMap = { type: ['object', 'null'], maxProperties: 128,
  propertyNames: { pattern: '^[A-Za-z_][A-Za-z0-9_.]{0,95}$', description: 'Dot-separated __proto__, prototype and constructor parts are rejected.' },
  additionalProperties: { anyOf: [{ type: 'number' }, { type: 'boolean' }, { type: 'string', maxLength: 4096, description: 'At most 4096 UTF-16 code units; JSON Schema maxLength counts Unicode code points and is only an outer bound.' }] },
  default: {}, description: 'Omitted or null map means empty; individual values cannot be null. Numbers must be finite.' };
const schemas = {
  'performance-preset': { ...performancePreset, description: 'Shared GUI builder input. Motion needs a figure target; background/figure transitions need a safe existing resource. Background cut only accepts duration 0; other effects 100..10000. Parameter combinations are validated by the shared builder.' },
  'config-changes': { ...obj({
    Game_name: { type: 'string', minLength: 1, maxLength: 128 }, Description: { type: 'string', maxLength: 2048 },
    Package_name: { type: 'string', maxLength: 128, description: 'Empty or dotted identifier such as com.example.story.' },
    Title_img: { type: 'string', maxLength: 1024, description: 'Empty or safe existing relative background path.' },
    Title_bgm: { type: 'string', maxLength: 1024, description: 'Empty or safe existing relative bgm path.' },
    Game_Logo: { type: 'array', maxItems: 16, items: { type: 'string', minLength: 1, maxLength: 1024 }, description: 'Existing relative background paths; [] clears startup logos.' },
    Textbox_theme: { type: 'string', enum: ['imss', 'standard'] },
  }, []), minProperties: 1, description: 'Single-line trimmed values; no semicolon, pipe, control character or native option separator. Game_key/unknown fields cannot be modified. Native parser and UTF-16 bounds remain authoritative.' },
  'asset-import': obj({ gameName: targetGame, path: { type: 'string', maxLength: 1024, pattern: '^game/(background|figure|bgm|se|vocal|video)/.+' },
    contentBase64: { type: 'string', maxLength: 22369624, description: 'Canonical base64 of 1..16777216 bytes. CLI reads --file as binary. Extension and basic magic signature checked server-side; no decoding guarantee.' },
    expectedWorkspaceId: hash, expectedRevision: { type: 'null', description: 'Absent destination only; existing assets cannot be replaced.' } }),
  'asset-change': { ...obj({ gameName: targetGame, path: mediaPath,
    expectedWorkspaceId: hash, operation: { enum: ['replace', 'delete', 'move', 'move-batch', 'move-folder', 'undo-move'] },
    destination: mediaPath, moveId: hash, mode: { enum: ['preview', 'commit'] },
    mappings: { type: 'array', minItems: 1, maxItems: 256, items: obj({ path: mediaPath, destination: mediaPath }) },
    expectedPlanHash: hash, contentBase64: { type: 'string', minLength: 4, maxLength: 22369624, description: 'Nonempty canonical base64 of a same-format replacement within 16 MiB.' },
  }, ['gameName', 'path', 'expectedWorkspaceId', 'operation', 'mode']),
    allOf: [
      { if: { properties: { operation: { const: 'replace' } } }, then: { required: ['contentBase64'] }, else: { not: { required: ['contentBase64'] } } },
      { if: { properties: { operation: { enum: ['move', 'move-folder'] } } }, then: { required: ['destination'] }, else: { not: { required: ['destination'] } } },
      { if: { properties: { operation: { const: 'move-batch' } } }, then: { required: ['mappings'] }, else: { not: { required: ['mappings'] } } },
      { if: { properties: { operation: { const: 'undo-move' } } }, then: { required: ['moveId'] }, else: { not: { required: ['moveId'] } } },
      { if: { properties: { mode: { const: 'commit' } } }, then: { required: ['expectedPlanHash'] }, else: { not: { required: ['expectedPlanHash'] } } },
    ], description: 'POST authorAssetChange body. The JavaScript function name selects mode. CLI reads --file, maps --to to destination, --move-id to moveId and --plan-hash to expectedPlanHash.' },
  'project-creation': obj({ gameName: targetGame, title: { type: 'string', minLength: 1, maxLength: 128, pattern: '^[^;\\r\\n\\u0000-\\u001f\\u007f]+$', description: 'Runtime length uses UTF-16 code units; whitespace-only titles are refused.' }, expectedWorkspaceId: hash }),
  'scene-creation': { ...obj({ gameName: targetGame, path: targetPath, text: source, expectedWorkspaceId: hash }), description: 'JavaScript createScene input; CLI reads text from --file and takes the other fields as flags. HTTP adds expectedRevision:null. Only absent targets and valid reviewed core source are accepted.' },
  operations: { ...operations, description: 'Caller input to propose. IDs come from source; generated identities are omitted here.' },
  'route-plan': obj({ gameName: targetGame, entryPath: { ...targetPath, default: 'game/scene/start.txt' }, initialVariables: variableMap, initialGlobals: variableMap,
    choices: { type: 'array', default: [], maxItems: 256, items: { type: 'integer', minimum: 1, maximum: Number.MAX_SAFE_INTEGER }, description: 'One-based visible option indices. Hidden options do not count; disabled choices are refused.' },
    maxSteps: { type: 'integer', minimum: 1, maximum: 1000, default: 256 }, presentation: { type: 'string', enum: ['stop', 'record-and-skip'], default: 'stop' },
    seed: { type: 'integer', minimum: 0, maximum: 4294967295, default: 0 },
  }, ['gameName']),
  proposal: { ...obj({ schemaVersion: { const: 1 }, kind: { const: 'makenovel-author-proposal' }, origin: { type: 'string', description: 'Explicit http://127.0.0.1:<port> origin used to prepare the proposal; never automatically selects a commit target.' },
    gameName: targetGame, path: targetPath, workspaceId: hash, baseRevision: hash, baseText: source, operations: normalized,
    proposedText: source, proposedRevision: hash, changes: { type: 'array', description: 'Native operation details, recomputed during review; not caller-authored.' },
    analysis: { type: 'object', description: 'Production native analysis, recomputed during review.' },
    resources: { type: 'array', items: obj({ category: { type: 'string', enum: ['background', 'figure', 'bgm', 'vocal'] }, path: { type: 'string' } }) },
    proposalHash: hash }), description: 'Generated artifact, not an input template. Review recomputes identities, operations, source hashes, analysis and resources; schema validity is not permission to commit.' },
};

export function getSchema(name) {
  if (name === undefined) return { schemaVersion: 1, schemas: Object.keys(schemas), example: 'schema --name operations' };
  if (!Object.hasOwn(schemas, name)) throw Object.assign(new Error('Unknown schema name; use schema to list names.'), { code: 'INVALID_ARGUMENT' });
  return structuredClone({ $schema: 'https://json-schema.org/draft/2020-12/schema', title: `MakeNovel ${name}`, ...schemas[name],
    $comment: 'Discovery contract only. The production parser, exact identity, source byte limits, reference checks and proposal replay are authoritative.' });
}

export function getDiscovery() {
  return structuredClone({ schemaVersion: 1, name: 'makenovel-author-tools', interfaceVersion: 1, commands: COMMANDS,
    schemas: Object.keys(schemas), connection: { defaultOrigin: DEFAULT_ORIGIN, desktopExample: DESKTOP_ORIGIN, automaticDiscovery: false,
      note: 'Choose one running service explicitly. The default remains 3001 for compatibility; native Studio normally uses 3011.' },
    output: { success: 'JSON on stdout, exit 0', error: 'JSON {error:{code,message,details?}} on stderr, exit 1', contentResults: ['validate.valid', 'inspect.summary.errorCount', 'run-story.status/reason/omissions', 'commit.committed'] },
    localUsage: { source: 'node integrations/author-tools/cli.mjs <command>', packaged: '<Studio>/resources/node/node.exe <Studio>/resources/author-tools/cli.mjs <command>' },
    relatedTools: [
      { purpose: 'Explicit work sealing or verification', sourceCommand: 'npm.cmd run game:seal -- -GamePath <absolute-work-root> -Action Verify|Init|Update', integrated: false },
      { purpose: 'Windows game export from the development checkout', sourceCommand: 'npm.cmd run game:export -- -GamePath <absolute-work-root> -OutputName <name>', integrated: false },
    ],
    boundaries: ['Saved source and GUI share the same guarded transactions; unsaved GUI drafts are separate.', 'Native HTTP endpoints outside this CLI are not implied to have equivalent contracts or coverage.', 'No model hosting, all-feature automation, visual preview control or player control is supplied by this manifest.'],
  });
}

export function getCliHelp(name) {
  if (name !== undefined) {
    if (!Object.hasOwn(COMMANDS, name)) throw Object.assign(new Error('Unknown command. Use --help.'), { code: 'INVALID_ARGUMENT' });
    return structuredClone({ schemaVersion: 1, command: name, ...COMMANDS[name], helpForms: [`${name} --help`, `help ${name}`] });
  }
  return { commands: Object.fromEntries(Object.entries(COMMANDS).map(([key, value]) => [key, Object.keys(value.options)])),
    example: 'node integrations/author-tools/cli.mjs discover',
    note: 'Use <command> --help for required options and results; discover for the complete offline manifest; doctor --origin <selected-origin> for read-only service checks.' };
}

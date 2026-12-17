# Local author tools

The CLI exposes the existing Terre author workspace to an AI or another local caller. It queries projects, command capabilities, source identities and asset metadata, prepares a bounded source proposal, and commits reviewed edits through Terre's revision-checked transaction. Proposals that insert an asset use `saveSceneWithAssets` to check the required files under the same project write lock as the saved scene. A missing file returns `MISSING_RESOURCE` before the scene changes. `run-story` executes bounded native control flow in an isolated worker over checked saved snapshots.

Run from the MakeNovel root with the locked vendor dependencies installed and the controlled editor running:

```powershell
node integrations/author-tools/cli.mjs discover
node integrations/author-tools/cli.mjs source --help
node integrations/author-tools/cli.mjs help commit
node integrations/author-tools/cli.mjs schema --name operations
node integrations/author-tools/cli.mjs schema --name proposal
node integrations/author-tools/cli.mjs schema --name route-plan
node integrations/author-tools/cli.mjs doctor --origin http://127.0.0.1:3011
node integrations/author-tools/cli.mjs capabilities
node integrations/author-tools/cli.mjs commands
node integrations/author-tools/cli.mjs projects --origin http://127.0.0.1:3011
node integrations/author-tools/cli.mjs assets --origin http://127.0.0.1:3011 --game my-game --category figure
node integrations/author-tools/cli.mjs asset-references --origin http://127.0.0.1:3011 --game my-game
node integrations/author-tools/cli.mjs scenes --origin http://127.0.0.1:3011 --game my-game
node integrations/author-tools/cli.mjs search-story --origin http://127.0.0.1:3011 --game my-game --query changeBg
node integrations/author-tools/cli.mjs inspect --origin http://127.0.0.1:3011 --game my-game --entry game/scene/start.txt
node integrations/author-tools/cli.mjs run-story --origin http://127.0.0.1:3011 --plan .local/author-proposals/route-plan.json
node integrations/author-tools/cli.mjs source --origin http://127.0.0.1:3011 --game my-game --path game/scene/start.txt
node integrations/author-tools/cli.mjs diagnose --file .local/author-proposals/draft.txt
node integrations/author-tools/cli.mjs propose --origin http://127.0.0.1:3011 --game my-game --path game/scene/start.txt --operations .local/author-proposals/operations.json --out .local/author-proposals/proposal.json
node integrations/author-tools/cli.mjs review --proposal .local/author-proposals/proposal.json
node integrations/author-tools/cli.mjs validate --origin http://127.0.0.1:3011 --proposal .local/author-proposals/proposal.json
node integrations/author-tools/cli.mjs commit --origin http://127.0.0.1:3011 --proposal .local/author-proposals/proposal.json --review-hash '<digest from the reviewed proposal>'
```

Replace `my-game`, file paths and the digest with observed values. The local artifact directory must already exist. `propose` refuses to overwrite an existing output file; it does not write the scene. `validate` is read-only: inspect its `valid` field and diagnostics rather than treating successful command completion as content approval. `commit` requires the exact reviewed digest, replays the declared operations, rereads source/workspace and asset metadata, then supplies `expectedRevision` and `expectedWorkspaceId` to the original server. A successful receipt has `committed: true` and `requiresReseal: true`.

The compatibility default remains `http://127.0.0.1:3001`. Native Studio normally runs on **3011**, so add `--origin http://127.0.0.1:3011` to every network command when using it (or select its configured port). There is no port scanning or automatic fallback; proposal metadata never silently chooses the destination. Remote hosts, credentials and redirects are refused. JSON results go to stdout, structured errors to stderr with exit code 1. No API keys or model accounts are needed.

## Discovery, help and connection diagnosis

`discover` / API `getDiscovery()` returns all 28 commands with API names, required/default options, examples, write effects and result interpretation. `<command> --help` and `help <command>` return the same offline JSON; top-level help preserves its command-to-option map. `schema` lists nine schemas: `operations`, `proposal`, `route-plan`, `project-creation`, `scene-creation`, `asset-import`, `asset-change`, `config-changes`, and `performance-preset`; `getSchema(name)` returns JSON Schema 2020-12. The schemas document inputs and generated artifacts; native parser/identity/revision checks, byte limits and proposal replay remain authoritative. String length limits use UTF-16 code units at runtime; schema maxLength counts Unicode code points and is only an outer bound. The generated proposal schema is not a manual editing shortcut.

## Find asset uses in saved scenes

`asset-references --origin <origin> --game <gameName>` calls `listAssetReferences(client, {gameName})`, which sends `{gameName}` to `POST /api/manageGame/authorAssetReferences`. The response contains `schemaVersion`, `workspaceId`, `gameName`, `scenesScanned` and `references`. The service supplies the same rows to the Studio workbench.

Each use includes its `category`, `expression`, `status`, `scenePath`, one-based physical `line`, `command`, original statement `raw`, and `sceneRevision`. Local static references have a project-relative `path` and status `present` or `missing`. For a `dynamic`, `external` or `unresolved` reference, inspect its expression and original statement. These rows carry `path: null`. The scope is recognized uses in saved scenes. Check configuration and templates separately when assessing a file's use elsewhere in the project.

Native `playEffect` loads its audio from `game/vocal/`, as does dialogue voice playback. New proposals check this location. To use an older proposal that recorded an effect under `se`, generate it again from the original operations and review the new digest. Replaying the old artifact reports `PROPOSAL_CONTENT_MISMATCH` before any save.

## Move, replace or delete saved media

Use `asset-change --help` for CLI flags and `schema --name asset-change` for the HTTP request. The JavaScript calls are `previewAssetChange(client, input)` and `commitAssetChange(client, {...input, expectedPlanHash})`. Both send `POST /api/manageGame/authorAssetChange` with the mode set by the function. Pass the observed `expectedWorkspaceId`, `gameName`, project-relative `path` and `operation` to both calls.

- For `replace`, supply the replacement bytes as `contentBase64` in both calls. The CLI reads an explicit `--file` within 16 MiB and checks that its extension matches the target, allowing .jpg and .jpeg interchangeably. Replacement preserves the project path.
- For `delete`, omit the replacement bytes. The preview lists known and possible references and explains blockers. Deletion requires a clear impact list and `canCommit:true`.
- For `move`, use `--to game/figure/new.png` (API `destination`). Keep the category and extension, use an existing parent folder and a free filename, and keep the file within 128 MiB. Check all source, title, credit and alignment references. Unresolved, dynamic or indirect references may block the operation. Save editor drafts first.
- For `move-batch`, supply `--file` with a UTF-8 JSON array of `{path, destination}` pairs on both calls. The API accepts `mappings` and the first source as `path`. Keep the category and extensions. New subdirectories are created on commit. Overwrites, swaps and case-only changes are refused.
- For `move-folder`, use the source directory as `--path` and an unused destination as `--to`. `asset-catalog` includes `directories` even for empty folders. Nested and empty directories move with the source. Linked entries and unsupported sidecars block the move.
- Review `directories`, `impacts`, `files`, `changedLines` and `diffs` (up to 100 lines, truncated to 512 characters per side). A group covers at most 256 media files totalling 512 MiB, 4,096 references and 128 changed text files totalling 16 MiB. Use one plan hash and retain the resulting `path` and `moveId` for the whole group.
- For `undo-move`, supply `--move-id` (API `moveId`) from the commit result or `asset-catalog` field `moves`. Keep the original `--path` and omit `--file` and `--to`. Preview again and commit the undo with its own plan hash. Undo chained moves newest first. After interruption, preview recovery on the pending record and retain `.makenovel-asset-moves` if a later edit conflicts.
- Use `asset-catalog --scope moves` (API option `scope: 'moves'`) to fetch only the move records, optionally filtered by category. This works even when the media directory exceeds catalog limits. A response with `coverage: 'move-history'` omits the file inventory and its revision.
- Inspect `current`, `replacement`, `impacts` and `blockers`. Then commit the same operation with the preview's `planHash` using `--plan-hash`. Successful commits return `committed:true` and `requiresReseal:true`. Generate a fresh preview after changes. After a transport failure, inspect the saved catalog before retrying.

Asset reference scans and asset changes default to a 60-second request timeout. An explicit `createClient({timeoutMs})` overrides the default.

## Media, config and presets (0.0.31)

The six new commands are `asset-catalog`, `import-asset`, `config`, `config-update`, `presets`, and `preset-operations`. Their complete flags and schemas are available offline through `discover` and command help. See the [Chinese authoring guide](../../docs/AI_AUTHORING.md) for runnable workflows.

- `asset-catalog` / `listAssetCatalog(client,{gameName,category?})` returns recursive ordinary-file paths, sizes, SHA256 revisions, a catalog digest and workspace identity. Hidden files are omitted; links refuse. Limits: 4096 files, 256 directories, 16 levels, 128 MiB per file and 512 MiB total. These are rechecked reads, not an atomic multi-file snapshot or media decoding. Legacy `assets` keeps its top-level contract.
- `import-asset --game ... --workspace ... --path game/background/sub/new.png --file local.png` / `importAsset(client,{gameName,path,contentBase64,expectedWorkspaceId,expectedRevision:null})` creates one absent media file. Images accept PNG, JPEG, WebP, GIF and BMP. Audio accepts MP3, WAV, Ogg, Ogg Opus (.opus), FLAC, M4A, AAC (ADTS or ADIF) and WebM. Video accepts MP4 and WebM. Import checks the extension and basic signature of a nonempty file up to 16 MiB. A synced unique temporary file is published with a no-overwrite hard link. Inspect `created` after a cleanup failure. Hidden temporary files or empty parents may remain.
- `config` / `readConfig(client,{gameName})` returns exact UTF-8 `game/config.txt`, its revision/workspace and native parsed fields. `config-update --changes changes.json --revision ... --workspace ... --mode preview|commit` / `updateConfig(client,{gameName,changes,expectedRevision,expectedWorkspaceId,mode})` supports Game_name, Description, Package_name, Title_img, Title_bgm, Game_Logo (array), and Textbox_theme. Game_key and unknown fields are protected. Target duplicates/options are refused, local references must exist, and native separators/control characters cannot be injected. Only selected value spans change; other bytes, comments, BOM and endings remain. Preview writes nothing; commit uses existing TextFileTransactions and rejects stale revisions. GUI config edits now use the same observed revision/workspace transaction and preserve unrelated raw config bytes. An explicit refresh reads AI changes; stale GUI writes retain a copyable proposal and cannot overwrite them. Quick/full views share the window-local session across dialog closure, but it is not crash-persistent. Reloading pending data requires explicit discard confirmation. CLI does not read or merge GUI drafts.
- `presets` / `getPresets()` lists 11 shared GUI/CLI descriptors: jump/sway/nod/shake, background fade/slide/soft-focus/cut, and figure fade/left/right entry. `preset-operations --input preset.json --before <observed-id> --out new-operations.json` / `createPresetOperations({preset,beforeNodeId})` generates one `insertPreset` operation without author writes. Input example: `{"presetId":"motion-jump","target":"fig-left","next":false}`. Omit `before` to append; pass the generated operations through propose/review/validate/commit. Each review regenerates the exact statement with the shared builder. Motion targets must already be visible; nested resource paths are checked through the recursive catalog. Headless routes still do not render these effects.

The asset and config routes are POST `authorAssets`, `authorAssetReferences`, `importAuthorAsset`, `authorConfig`, and `updateAuthorConfig` under `/api/manageGame/`. JSON import encoding stays below the existing 50 MiB HTTP body limit. Responses include explicit `created` or `committed`, target/workspace/revision and resealing requirements. After any ambiguous write response, reread the saved target before retrying. Native window behavior and packaged CLI acceptance are recorded separately from these implementation contracts.

`media-config-presets.test.mjs` adds shared-parser/builder and client-boundary coverage; backend `author-assets-config-api.spec.ts` covers isolated real-filesystem/HTTP import races, full 16 MiB transport, config identity/revision preservation and actual CLI execution. Test definitions alone are not pass evidence.

## Guarded creation (0.0.30)

`workspace` / `getWorkspace(client)` reads the explicit service's author-library identity, shared with `source.workspaceId`, and its platform creation support. Pass that observed identity to every creation; no library selection or port probing is implicit.

```powershell
node integrations/author-tools/cli.mjs workspace --origin http://127.0.0.1:3011
node integrations/author-tools/cli.mjs create-project --origin http://127.0.0.1:3011 --workspace <observed-hash> --game new-story --title 'New story'
node integrations/author-tools/cli.mjs create-scene --origin http://127.0.0.1:3011 --workspace <observed-hash> --game new-story --path game/scene/chapter.txt --file chapter.txt
```

API: `createProject(client, { gameName, title, expectedWorkspaceId })` and `createScene(client, { gameName, path, text, expectedWorkspaceId })`. HTTP routes are GET `authorWorkspace`, POST `createAuthorProject`, and POST `createAuthorScene` under `/api/manageGame/`. The scene HTTP body additionally requires `expectedRevision: null`, explicitly expecting absence. These commands perform the requested new creation directly; existing source edits retain the proposal/review/validate/commit contract.

Project creation copies the installed MakeNovel_Blank template and stock animations to a private staging directory, validates ordinary paths, gives it a unique random `Game_key`, then publishes it with Windows no-replacement directory rename. A template seal is not inherited; first sealing creates the projectId. Non-Windows project publication is explicitly unsupported because Node does not expose portable directory `RENAME_NOREPLACE`. Limits: 10000 files, 256 MiB, 24 directory levels; CLI timeout 60 seconds. The initial game/scene/start.txt contains only `end;`. Insert the first line before it. The response contains `created:true`, target, workspace, gameKey, template source and starter revision. No implicit seal or export occurs.

Scene creation accepts valid core native UTF-8 source up to 2 MiB, preserving BOM/CRLF/text/identities exactly. Unknown advanced source is refused. Ordinary nested parents may be created; the final file is published by a hard link from a synced temporary file, refusing any existing destination with no overwrite fallback. Unsupported filesystems fail explicitly. Empty parent directories may remain after failure. The response includes `created:true`, saved text/revision/workspace and native analysis. Refresh the GUI scene catalog to see the new file; no old entry or branch is rewritten.

Creation rejects wrong workspace, traversal/disguised paths, Windows reserved names, symlinks and junctions. `TARGET_EXISTS` or `WRITE_LOCKED` leaves existing content intact; a stale creation lock is not automatically removed. `CREATION_FAILED`/`LOCK_CHANGED` includes `created` where publication has been reached. After ambiguous transport failure, inspect projects/scenes/source before any retry. A crash can leave a hidden stage or lock requiring inspection. This does not promise multi-file source transactions, immunity to unrelated filesystem writers, or power-loss durability.

`doctor --origin <selected-origin>` / `checkConnection(client, options?)` reads `/api/userData/status` and the project catalog, then rereads profile selection. Optional `--game <gameName> --path <sourcePath>` also checks the exact saved snapshot's revision and workspace identity; path requires game and otherwise defaults to `game/scene/start.txt`. No save endpoint is called. The JSON reports `verified`, `unverified`, profile paths, project count, selected origin, `readOnly:true`, `readOnlyScope`, and optional source identity. Read-only means no author/config writes or workspace migration; the native status endpoint may ensure service directories exist, so it does not promise zero filesystem writes. `connected:true` does not prove write permission, source edit success, GUI drafts, rendering, export or player behavior. Profile selection changes and malformed snapshots reject the diagnosis; repeated reads are not an atomic workspace lock. Connection errors preserve structured exit-1 behavior and add explicit selected-origin/desktop-port guidance, without trying another service.

Packaged usage has no system Node or repository dependency:

```powershell
$studioRoot = 'E:/path/to/MakeNovel Studio <build>'
& "$studioRoot/resources/node/node.exe" "$studioRoot/resources/author-tools/cli.mjs" discover
& "$studioRoot/resources/node/node.exe" "$studioRoot/resources/author-tools/cli.mjs" doctor --origin http://127.0.0.1:3011 --game my-game
```

Use those two executable/script paths for the remaining commands. Old packages keep their original interface version. `relatedTools` in discovery names repository sealing/export commands but does not claim they are part of this CLI or share its error format.

Operations are a JSON array:

```json
[
  { "type": "patchDialogue", "nodeId": "observed.dialogue.id", "text": "修订后的对白。" },
  { "type": "insertBefore", "beforeNodeId": "observed.next.id", "statement": "say:新增的对白。 -speaker=角色名;" }
]
```

IDs must come from `source`, not guessed text or line numbers. A separate `{ "type": "registerIds" }` proposal can register missing identities on known editable commands. Re-read after committing it. New insertions receive fresh IDs; unknown advanced neighbors remain byte-identical. The current insert set is `say`, `changeBg`, `changeFigure`, `bgm`, `playEffect`, `wait`, `end`, `label`, `jumpLabel`, and `setVar`. The additional `insertPreset` operation uses the graphical preset builder and the same proposal/identity replay. Arbitrary animation JSON is not enabled. Full visual route execution, multi-file transactions and model/MCP transports remain outside this implementation.

## Executing a bounded route

The API is `runStory(client, {gameName, entryPath?, initialVariables?, initialGlobals?, choices?, maxSteps?, presentation?, seed?})`. A CLI`--plan` file holds that object. Defaults are entry`game/scene/start.txt`, empty variable/global maps and choice sequence,256 steps, presentation`stop` and seed0. Choices are one-based indices among currently **visible** options; disabled options are refused. A`choice-required` report supplies options; append one index and rerun from the same initial state, rather than resuming an undocumented session.

The worker uses production parser/executor/variables/conditions/choice callbacks and scene call/change/return logic. It reads no player profile and writes no author source. Saved catalog/workspace/revisions are verified before and after execution; detected change rejects the result. Rendering/audio/timing are unavailable: default presentation commands stop; explicitly selecting`record-and-skip` records every omission and makes any completed path`completed-with-omissions`. Unknown or unsupported source still stops. Results include located dialogue, choices, source revisions, trace, final worker variables and a specific end/stop reason. Exit0 includes blocked/choice-required/limit outcomes; inspect`status`, not just process success. Full contract, bounds and package dependencies: [story runner](../story-runner/README.md).

## Saved story inspection

`search-story` finds literal text in the saved source of every catalogued scene, including dialogue, parameters and comments. In JavaScript, call `searchStory(client, {gameName, query, caseSensitive?, offset?, limit?, expectedSearchRevision?}, {signal?})`. For pagination, pass the first page’s `searchRevision` as `expectedSearchRevision` or CLI option `--search-revision`. A `SEARCH_CHANGED` response means the query or its saved sources changed and the search must restart. The query accepts 1–256 UTF-16 code units on one line. Punctuation and spaces are literal. Matching uses Unicode case folding by default. Pass `--case-sensitive true` for exact case.

Results give `scannedScenes`, `totalLines` (matching lines), `totalMatches` (non-overlapping occurrences) and `matches` in path and physical-line order. Use `--offset` to skip matching lines and `--limit` to select a page size from 1 to 100 (default 50). Each row identifies the scene `path`, byte `revision`, one-based `line` and first `column`. `matchCount` covers the whole line. `excerpt` shows up to 320 UTF-16 units around the first hit. Its zero-based source offset is `excerptStart` and its highlighted `ranges` use half-open `{start, end}` offsets into the excerpt. `lineLength` is the full line length. Display columns exclude the file BOM and CRLF terminators. Each page rechecks the saved scene catalog, workspace and revisions before returning.

`scenes` recursively lists ordinary lowercase `.txt` files under the selected work's `game/scene` directory. Dotfiles and unrelated file types are not presented as scenes. Each entry has `path` (for example `game/scene/chapter/a.txt`), `relativePath` (`chapter/a.txt`), and basename `name`. The API is `listScenes(client, { gameName })`; its result has `schemaVersion: 1`, `gameName`, `scenes`, `coverage: "recursive-saved-scene-catalog"`, and `executed: false`. This metadata listing does not read scene text or establish an atomic workspace snapshot.

`inspect` reads saved scene versions through `textSnapshot`, verifies the exact UTF-8 revision and shared workspace identity, and uses the production parser and scene analyzer. It reports labels and references from `choose`, `jumpLabel`, `callScene`, and `changeScene`, including nested paths, missing static targets, empty targets and duplicate labels. `--entry` defaults to `game/scene/start.txt`; it identifies the expected entry and reports if missing, but does not restrict inspection to a computed reachable subset. Unsaved editor drafts are not included.

The API is `inspectStory(client, { gameName, entryPath? })` and returns:

```json
{
  "schemaVersion": 1,
  "gameName": "my-game",
  "entryPath": "game/scene/start.txt",
  "workspaceId": "verified snapshot identity (null only for an empty catalog)",
  "scenes": [{ "path": "game/scene/start.txt", "relativePath": "start.txt", "name": "start.txt", "revision": "verified source SHA256", "lineCount": 6, "statementCount": 6, "dialogueCount": 1, "choiceCount": 1, "labelCount": 1, "labels": [{ "name": "done", "line": 5 }] }],
  "routes": [{ "sourcePath": "game/scene/start.txt", "line": 2, "kind": "choose", "label": "Continue", "targetLabel": "done", "condition": "(trust>=5)", "resolution": "resolved" }],
  "diagnostics": [{ "severity": "warning", "code": "CONDITION_NOT_EVALUATED", "message": "Conditions were not evaluated.", "path": "game/scene/start.txt", "line": 2 }],
  "summary": { "sceneCount": 1, "routeCount": 1, "dialogueCount": 1, "errorCount": 0, "warningCount": 1 },
  "executed": false,
  "coverage": "static-saved-source-references",
  "consistency": "rechecked-snapshots-and-catalog-not-atomic"
}
```

Lines are one-based physical source lines. Scene routes use `targetPath`; label routes use `targetLabel`. `label` is the native parsed option text and `condition` preserves its raw prefix and/or `-when` argument. `resolution` is `resolved`, `missing`, `invalid`, `dynamic`, `ambiguous`, or `unknown`. Resolved means an exact static file/label reference exists; it does **not** mean the route executes, its condition is true, or the route can be reached. Dynamic variables, external scene links, unknown commands and unresolved dynamic labels remain warnings/unknown; external links are not fetched. The existing native parser's legacy escaped-delimiter behavior is not repaired by this report. Scene paths follow the runtime's `game/scene/` prefix, not the caller scene's directory; a source path already beginning with `game/scene/` is not silently treated as an alias.

Both catalogs and all revisions are read again before returning an inspection report. Detected workspace, catalog or source changes refuse the entire report with a structured error; this repeated check is not an atomic multi-file lock and cannot prevent a later edit. Content problems return a report with `summary.errorCount > 0` and CLI exit code 0; transport, malformed-response, changed-state and limit failures use stderr/exit code 1. The static `scenes` and `inspect` operations never save source, evaluate conditions, move the player, seal a work or construct an AI proposal; bounded condition execution is the separate `run-story` operation described above.

Bounds: 256 directories, 16 directory levels, 512 scenes, 10,000 metadata entries, at most four concurrent requests, 2 MiB per existing source snapshot, 16 MiB total unique source text, 100,000 source lines, 10,000 route references and diagnostics, and a 4 MiB report. Each request keeps the client's timeout, and the whole operation has a 30-second deadline with a shared abort signal. Catalog entries reject traversal, encoded names and case collisions; metadata alone cannot prove the underlying filesystem has no symbolic links.

The real locked parser, native scene analysis and source-local identity/edit helpers are loaded through `load-native.mjs`; generated bundles stay under `.scratch/`. Source changes preserve BOM, line endings, comments and unrelated bytes through those shared helpers. Asset checks establish current catalog existence (recursive for nested paths), not successful decoding, playback or route execution. Work still needs native preview and explicit resealing after author edits.

`author-tools.test.mjs` runs production parsing/identity/proposal logic with a deterministic HTTP transport substitute. It checks preservation, stale and racing writes, review integrity, workspace/path boundaries, resource failures and unchanged source on refusal. `story-inspection.test.mjs` exercises real parsing, static reference extraction, bounded recursive catalogs, revision/workspace races and limits through transport fixtures. `cli.test.mjs` runs real CLI child processes and real HTTP requests to a temporary protocol fixture, including recursive `scenes`, diagnostic `inspect`, exclusive artifact output, local review and guarded commit/replay. These suites do not exercise a real Terre server, GUI, system IME, Windows package or full product acceptance. Root orchestration runs the actual service and author handoff separately. Usage and recovery details: [AI authoring guide](../../docs/AI_AUTHORING.md).

# Bounded native route execution

`runStory` executes saved story control flow using the locked WebGAL parser and production executor, condition/variable handlers, choice renderer callbacks, scene manager and call/change/return controllers. This is a usable read-only local API and CLI operation, not an alternative script interpreter or a claim of visual playback.

```javascript
import { createClient, runStory } from '../author-tools/author-tools.mjs';
const report = await runStory(createClient({ origin: 'http://127.0.0.1:3011' }), {
  gameName: 'my-game',
  entryPath: 'game/scene/start.txt',
  initialVariables: { trust: 6 },
  initialGlobals: {},
  choices: [1, 2],
  maxSteps: 256,
  presentation: 'stop',
  seed: 0,
});
```

The same object can be saved as a UTF-8 JSON plan and passed to:

```powershell
node integrations/author-tools/cli.mjs run-story --origin http://127.0.0.1:3011 --plan route-plan.json
```

The existing local Terre service must be running. No player save/profile, editor draft or author file is modified. The API reads the recursive saved scene catalog and exact source revisions, runs immutable in-memory snapshots, then rechecks the whole catalog, shared workspace identity and every revision. Detected changes discard the result with a structured error. This is a repeated consistency check, not an atomic multi-file lock or proof against later edits.

## Inputs and repeatability

- `gameName` identifies an existing ordinary local work. `entryPath` defaults to `game/scene/start.txt` and uses the existing safe scene path contract.
- `initialVariables` and `initialGlobals` default to empty maps. Values are finite numbers, booleans or strings of at most4096 characters; each map has at most128 named variables. Root locals start empty. Runtime global writes affect this worker only and never persist.
- `choices` is a sequence of **one-based indices in each actual visible choice list**. Hidden options have no visible index; disabled options remain visible but cannot be selected. At most256 choices are accepted.
- `maxSteps` defaults to256 and must be1–1000. Every executor visit counts, including comments, labels, jumps and false `-when` sentences. This prevents loops from being mistaken for completed paths.
- `presentation` defaults to`stop`. `record-and-skip` explicitly permits supported presentation commands to be recorded and omitted. It does not infer their stage effects or check asset loading.
- `seed` is an unsigned32-bit integer, default0. Each disposable worker installs a deterministic random host before loading production functions. Repeating the same input and saved sources produces the same script random values.

`choice-required` returns the visible options. To choose one, append its index to the original sequence and rerun from the same initial input. There is no hidden suspended player or continuation token. A source revision change requires inspecting the new source before comparing runs.

## Report contract

Reports have `schemaVersion:1`, `executed:true`, `coverage:"headless-native-control-flow"`, the normalized `input`, `gameName`, `workspaceId`, `sources:[{path,revision}]` and `consistency:"rechecked-snapshots-and-catalog-not-atomic"`.

| Field | Meaning |
| --- | --- |
| `status` | `completed`, `completed-with-omissions`, `choice-required`, `blocked`, or `limit-reached` |
| `reason` | `end`, `scene-exhausted`, `choice-required`, `step-limit`, or an explicit refusal reason such as `invalid-choice`, `no-visible-choice`, `all-choices-disabled`, `missing-scene`, `missing-label`, `unknown-statement`, `invalid-source`, `unsupported-command`, `unsupported-presentation`, `unsupported-state-access`, `runtime-error`, `runtime-stalled` |
| `summary` | `steps`, `dialogues`, `choicesUsed`, `omissions`, `sourceScenes`, `maxDepth` counts |
| `trace` | Executor visits with `step`, exact scene `path`, physical one-based `line/endLine`, existing `nodeId` or null, `command` and content. Each entry records a visit. Only a handler that actually runs sets `ran:true`. A false condition can leave a visited command unexecuted. Executed handler content uses the production interpolation. |
| `dialogues` | Actual production text-state results with `step/path/line/endLine/nodeId/text/speaker`; includes native speaker inheritance and concat behavior, without drawing text |
| `checkpointTrace` | Optional [route checkpoints](../../docs/ROUTE_CHECKPOINTS.md) with ordered scene visits and emitted dialogue events, source anchors and bounded variable snapshots. Studio can also use `picks` (step, raw index and target) and `draws` (step, script arguments and sampled value) to replay the selected route in a separate WebGAL session. Rendering has its own random draws. Missing observations cannot satisfy a saved assertion. |
| `choices` | Each encountered choice with location, `options:[{index,text,enabled}]` and selectedIndex or null |
| `pendingChoice` | Null, or location/`sequenceIndex`/visible options when another choice is needed |
| `omissions` | Exact location, command and reason for every deliberately omitted presentation operation |
| `finalState` | Worker-only `variables`, `globals`, current `locals`, `stackDepth`, scene `path` and next `sentenceId`. `callerFrames` lists suspended callers from outermost to innermost, with their scene `path`, `locals` and optional return destination (`writeReturnTo` is null when absent). |
| `diagnostics`, `stop`, `boundaries` | Bounded runtime warnings, stopping details and explicit host limitations |
| `unusedChoices` | Number of supplied selections not consumed before stopping |

CLI content outcomes, including blocked and step-limit reports, are JSON on stdout with exit0. Callers must inspect`status` and`reason`; exit0 is not a route pass. Invalid input, transport/UTF-8/revision failures, changed snapshots, timeout, worker failure or oversized report produce structured stderr errors and exit1 without a partial report. Codes include`INVALID_RUN_INPUT`, `RUN_TIMEOUT`, `RUN_WORKER_ERROR`, `RUN_WORKER_EXIT`, `RUN_REPORT_TOO_LARGE`, `SCENE_CHANGED`, `WORKSPACE_CHANGED` and`SCENE_CATALOG_CHANGED`.

## Execution boundary

Production code handles interpolation, `-when`, `setVar` including local/global scope, `label`/`jumpLabel`, `choose`, `callScene`, `changeScene`, `return`, and dialogue state. Parser comments and continuation placeholders use the real comment handler, not the production fallback-to-dialogue path. Scene IO normalizes harmless`./` and in-root`../` like a browser request, but only an exact resulting`game/scene/` snapshot key can be read. Report paths use that same normalization. External, encoded, escaping or missing scene targets stop with no network request from the worker.

`end` is observed as an explicit end command. The host stops before title-screen reset, music, persistent storage or player state changes. Top-level source exhaustion is reported separately as`scene-exhausted`. No end is invented when an unsupported operation or loop prevents it.

Rendering, audio, resource decoding, perform timing, backlog history, flowchart unlock, GPU, save/load and actual process recovery are not executed. By default presentation blocks the run. Explicit omission handles supported background/figure/BGM/effect/wait/animation/transform/filter/textbox and similar presentation commands, plus dialogue vocal playback. Such a completed route is always`completed-with-omissions`, never`completed`. Unknown/advanced source, interactive input, platform calls and other unsupported commands still block even in omission mode. Access to `$stage` or `$userData` is refused because visual/profile-derived values would exceed the declared initial state. The build inserts a guard at the real production `getValueFromState` dereference boundary, leaving its expression semantics intact and the vendor source unchanged. This also catches paths introduced by interpolation in `setVar`, `-when` or returns; literal dialogue text is not mistaken for a state read.

Each run uses a new Worker with a30-second bound,128MiB old-generation limit and4MiB stack. Reports are capped at4MiB. Author-side snapshots retain inspection limits:512 scenes,16MiB source,100000 lines,256 directories,16 levels, and four parallel reads. The API's overall30-second deadline includes collection, execution and recheck.

## Packaging and tests

`buildStoryRuntime({write:false,metafile:true})` returns an esbuild result with`outputFiles` and`sourcePaths`. `sourcePaths` lists only real absolute files, including the compiler helper, host adapter, entry module, production imports and original stage initializer read through TypeScript AST; virtual esbuild namespaces are excluded. Record those source hashes when generating`runtime.mjs`.

Copy`kernel.mjs`, `worker.mjs`, `run-route.mjs`, `contract.mjs` and this README into`resources/story-runner`. Generate`load-runtime.mjs` as `export function loadRuntime(){return import('./runtime.mjs');}`. Copy the author adapter`story-execution.mjs` alongside author-tools. The packaged path needs no compiler/vendor checkout/cache writes. The development loader alone compiles into the workspace scratch cache.

`node --test integrations/story-runner/*.test.mjs` covers real production conditions, scope, nested call/return, Chinese scene choices, missing targets, presentation stops/omissions, comments/identities, bounded loops, seeded isolation, cancellation and execution from a precompiled package layout with unchanged package files. Author API/CLI tests independently cover saved-source consistency, fresh choice reruns and structured failure. These host tests do not replace final Studio/EXE observations.

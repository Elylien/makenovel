# Native storage ordering and initialization barrier

Run `node integrations/save-storage-tests/run-tests.mjs`. The runner bundles the production `storageController.ts` and `savesController.ts`, preserving their asynchronous code, queues, debounce, cloning, normalization and field merging. It replaces localforage, Redux dispatch, WebGAL identity and the compatibility-status boundary with controlled test doubles. The unlock cases additionally run the four native script handlers and the native user-data reducer, with audio and rendering boundaries replaced.

The checks cover:

- Slot and fast-save failures do not dispatch success; same-key writes commit in order only after storage acknowledges them, and one failure does not poison the queue.
- Values are cloned when requested. Reads wait for earlier queued writes; a late normal-slot read cannot overwrite a newer write. A superseded fast-save read rejects instead of returning an obsolete snapshot to the restore caller.
- Every native read/write checks the enabled flag, captured namespace and storage epoch. Old queued work cannot enter a new namespace; a late result cannot dispatch into it. The epoch also handles A→B→A and disable→enable initialization cycles.
- Explicit operations reject and report failures. Their returned promises have rejection handlers attached, so historical fire-and-forget menu callers do not create unhandled rejections; callers that await them still receive the failure.
- Debounced and background user persistence skip while initialization is disabled and do not replay those calls after the backup barrier opens.
- `bgm`, `changeBg`, `unlockBgm` and `unlockCg` keep their native in-memory unlocks while preview storage is disabled, perform no disk access in that state, and persist through the versioned controller when enabled.
- Legacy keys are refused even if a caller mistakenly enables storage; new verified namespaces and isolated unverified settings namespaces are recognized.
- User-data normalization writes before committing its Redux replacement. Failed writes preserve memory and original stored content. Late reads/normalization cannot reset newer local user state.
- Player settings merge local changes with the latest stored record. Distinct CG and BGM URLs, read bits in the same scene and separately changed global variables survive concurrent writes. A complete keyboard mapping travels as one option to preserve its cross-action uniqueness constraint.

An already-started localforage write cannot be cancelled after the database has accepted it. A subsequent namespace/epoch change prevents its UI commit and prevents later queued writes from starting, but does not roll back that earlier write. Initialization must complete its pre-write backup before enabling these paths. Other direct native storage writers require their own barrier checks.

## Electron shared-profile regression

Run from the repository root in PowerShell. Supply a fresh directory for each run.

```powershell
$evidenceDir = New-Item -ItemType Directory -Path (Join-Path '.scratch' ('player-user-data-' + [guid]::NewGuid()))
Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
& '.scratch/windows-export/upstream-shell/node_modules/electron/dist/electron.exe' 'integrations/save-storage-tests/two-windows.cjs' $evidenceDir.FullName 2>&1 | Out-Host
if ($LASTEXITCODE -ne 0) { throw 'Electron player storage regression failed.' }
```

Separate renderers run the production reducers and storage controllers with a shared IndexedDB and real Web Locks. A third window reads back the original CG/volume case. The probe then races progress writes, resets settings, clears all data, and checks that a stale window changing its volume keeps the clear effective. The receipt is saved as `result.json`. Hosts without Web Locks retain the local write queue for single-window play.

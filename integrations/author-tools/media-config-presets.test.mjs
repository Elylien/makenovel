import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { loadNative } from './load-native.mjs';
import { createClient, listAssetCatalog, listAssetReferences, importAsset, previewAssetChange, commitAssetChange, readConfig, updateConfig, getPresets, createPresetOperations,
  createProposal, reviewProposal, validateProposal, computeProposalHash, getSchema } from './author-tools.mjs';
const hash = value => createHash('sha256').update(value).digest('hex');
const workspaceId = '1'.repeat(64), gameName = '心动100%';
const original = '\uFEFF; original\r\nGame_name:旧名; comment\r\nGame_key:keep-me;\r\nUnknown: untouched;\r\n';
const scene = 'say:hello; @makenovel-node first\r\nend; @makenovel-node ending\r\n';
function fixture(override) {
  const requests = []; let text = original;
  const client = createClient({ origin: 'http://127.0.0.1:38383', fetchImpl: async (url, init) => {
    const route = new URL(url).pathname.split('/').at(-1), body = init.body && JSON.parse(init.body);
    requests.push({ route, body });
    let result = override?.(route, body);
    if (!result) {
      if (route === 'authorConfig') result = { gameName, path: 'game/config.txt', text, revision: hash(text), workspaceId };
      else if (route === 'updateAuthorConfig') {
        const native = await loadNative(), proposed = native.patchAuthorConfig(text, body.changes), baseRevision = hash(text);
        if (body.mode === 'commit') text = proposed.text;
        result = { gameName, path: 'game/config.txt', ...proposed, workspaceId, mode: body.mode, baseRevision,
          committed: body.mode === 'commit', proposedRevision: hash(proposed.text), ...(body.mode === 'commit' ? { revision: hash(text) } : {}) };
      } else if (route === 'importAuthorAsset') {
        const bytes = Buffer.from(body.contentBase64, 'base64');
        result = { created: true, gameName, path: body.path, revision: hash(bytes), size: bytes.length, workspaceId, requiresReseal: true };
      } else if (route === 'authorAssets') {
        const assets = [{ category: 'background', name: 'harbor.png', path: 'game/background/港口/harbor.png', size: 16, revision: hash('asset') }];
        result = { gameName, workspaceId, assets, unavailableCategories: [], revision: hash(JSON.stringify(assets)), coverage: 'recursive-ordinary-files-with-byte-revisions' };
      } else if (route === 'textSnapshot') result = { text: scene, revision: hash(scene), workspaceId };
      else throw new Error('Unexpected route ' + route);
    }
    return new Response(JSON.stringify(result), { status: 200 });
  } });
  return { client, requests, get text() { return text; } };
}
test('recursive catalog verifies exact revisions and nested category paths', async () => {
  const f = fixture(), catalog = await listAssetCatalog(f.client, { gameName, category: 'background' });
  assert.equal(catalog.assets[0].path, 'game/background/港口/harbor.png');
  assert.equal(f.requests.length, 1);
  await assert.rejects(listAssetCatalog(fixture(() => ({ assets: [] })).client, { gameName }), { code: 'INVALID_SERVER_RESPONSE' });
});
test('recursive catalogs and guarded imports keep percent signs in physical media paths', async () => {
  const entries = ['cover.png', '100% complete.png', 'cover%20night.png', 'cover night.png'];
  const assets = entries.map(name => ({ category: 'background', name, path: `game/background/${name}`, size: 5, revision: hash(name) }));
  const f = fixture(route => route === 'authorAssets' ? { gameName, workspaceId, assets, unavailableCategories: [],
    revision: hash(JSON.stringify(assets)), coverage: 'recursive-ordinary-files-with-byte-revisions' } : undefined);
  assert.deepEqual((await listAssetCatalog(f.client, { gameName, category: 'background' })).assets, assets);
  for (const { path } of assets.slice(1)) {
    const input = { gameName, path, expectedWorkspaceId: workspaceId, contentBase64: Buffer.from('media').toString('base64') };
    assert.equal((await importAsset(f.client, input)).path, path);
    assert.equal(f.requests.at(-1).body.path, path);
  }
});
test('asset reference client preserves source locations and rejects unusable reports', async () => {
  const row = { category: 'vocal', expression: '港口/问候.ogg', path: 'game/vocal/港口/问候.ogg', status: 'missing',
    scenePath: 'game/scene/一章/码头.txt', line: 3, command: 'say', raw: '林:欢迎回来 -港口/问候.ogg;', sceneRevision: hash(scene) };
  const report = { schemaVersion: 1, gameName, workspaceId, scenesScanned: 2, references: [row] };
  const f = fixture(() => report);
  assert.deepEqual(await listAssetReferences(f.client, { gameName }), report);
  assert.deepEqual(f.requests, [{ route: 'authorAssetReferences', body: { gameName } }]);
  for (const invalid of [{ line: 0 }, { scenePath: 'game/scene/../outside.txt' }, { sceneRevision: '' },
    { path: 'game/figure/wrong.png' }, { status: 'missing', path: null }, { status: 'dynamic' }]) {
    const bad = fixture(() => ({ ...report, references: [{ ...row, ...invalid }] }));
    await assert.rejects(listAssetReferences(bad.client, { gameName }), { code: 'INVALID_SERVER_RESPONSE' });
  }
});
test('import transmits explicit absent revision and rejects malformed content/workspaces before network', async () => {
  const f = fixture(), contentBase64 = Buffer.from('binary fixture').toString('base64');
  const result = await importAsset(f.client, { gameName, path: 'game/background/new.png', contentBase64, expectedWorkspaceId: workspaceId });
  assert.equal(result.created, true); assert.equal(f.requests[0].body.expectedRevision, null);
  for (const change of [{ expectedWorkspaceId: undefined }, { expectedRevision: '0'.repeat(64) }, { contentBase64: 'broken==' }, { path: 'game/background/../bad.png' }]) {
    await assert.rejects(importAsset(f.client, { gameName, path: 'game/background/new.png', contentBase64, expectedWorkspaceId: workspaceId, ...change }));
  }
  assert.equal(f.requests.length, 1);
  await assert.rejects(importAsset(fixture(() => ({ created: true })).client, { gameName, path: 'game/background/new.png', contentBase64, expectedWorkspaceId: workspaceId }), { code: 'INVALID_SERVER_RESPONSE' });
});
test('move plans validate distinct paths, changed-file types and journal identity', async () => {
  const path = 'game/figure/a.png', destination = 'game/figure/folder/新.png', id = hash('move');
  const entry = { id, path, destination, state: 'pending', references: 1, createdAt: new Date().toISOString() };
  const catalog = { gameName, workspaceId, assets: [], unavailableCategories: [], moves: [entry],
    revision: hash('[]'), coverage: 'recursive-ordinary-files-with-byte-revisions' };
  assert.deepEqual((await listAssetCatalog(fixture(() => catalog).client, { gameName })).moves, [entry]);
  const history = {schemaVersion:1, gameName, category:'figure', workspaceId, moves:[entry],coverage:'move-history'};
  const historyInput = {gameName, category:'figure',scope:'moves'};
  assert.deepEqual(await listAssetCatalog(fixture(() => history).client,historyInput),history);
  for (const invalid of [{assets:[]},{category:'se'}, {moves:[{ ...entry, id:'../' }]}, {coverage:catalog.coverage}]) {
    await assert.rejects(listAssetCatalog(fixture(() => ({...history,...invalid})).client,historyInput),
      {code:'INVALID_SERVER_RESPONSE'});
  }
  await assert.rejects(listAssetCatalog(fixture(() => history).client,{gameName}),{code:'INVALID_SERVER_RESPONSE'});
  for (const bad of [{ id: '../' }, { state: 'unknown' }, { destination: path }, { references: 129 }]) {
    await assert.rejects(listAssetCatalog(fixture(() => ({ ...catalog, moves: [{ ...entry, ...bad }] })).client, { gameName }),
      { code: 'INVALID_SERVER_RESPONSE' });
  }
  const input = { gameName, path, destination, operation: 'move', expectedWorkspaceId: workspaceId };
  const never = fixture();
  for (const bad of [{ destination: 'game/background/b.png' }, { destination: 'game/figure/A.png' }, { destination: 'game/figure/b.jpg' },
    { moveId: id }, { contentBase64: 'Zg==' }, { operation: 'delete' }, { operation: 'undo-move' }]) {
    await assert.rejects(previewAssetChange(never.client, { ...input, ...bad }), { code: 'INVALID_ARGUMENT' });
  }
  assert.equal(never.requests.length, 0);
  const file = { path: 'game/scene/start.txt', before: hash('a'), after: hash('b') };
  const plan = { schemaVersion: 1, gameName, path, destination, operation: 'move', workspaceId, planHash: hash('plan'),
    current: { revision: hash('image'), size: 2 }, replacement: null, impacts: [], moveId: null, files: [file],
    blockers: [], canCommit: true, committed: false, requiresReseal: false };
  for (const bad of [{ destination: 'game/figure/x.png' }, { moveId: id }, { files: [file, file] }, { files: [{ ...file, path: 'index.html' }] }]) {
    await assert.rejects(previewAssetChange(fixture(() => ({ ...plan, ...bad })).client, input), { code: 'INVALID_SERVER_RESPONSE' });
  }
});

test('batch and folder previews bind every path, directory, impact, file count and media revision', async () => {
  const path = 'game/figure/组', destination = 'game/figure/新组';
  const input = { gameName, path, destination, expectedWorkspaceId: workspaceId, operation: 'move-folder' };
  const mappings = ['1','2'].map(name => ({ path: path+'/'+name+'.png', destination: destination+'/'+name+'.png', size: 1, revision: hash(name) }));
  const current = { size: 2, revision: hash(JSON.stringify(mappings)) };
  const directories = { create: [destination, destination+'/空'], remove:[path,path+'/空'] };
  const report = { schemaVersion: 1, gameName, workspaceId, path, destination, operation: input.operation, mappings, directories,
    current, kind:'folder', replacement:null, files:[], impacts:[], blockers:[], moveId:null, committed:false, canCommit:true, requiresReseal:false, planHash:hash('plan') };
  const server = changes => fixture(() => ({ ...report,...changes })).client;
  assert.deepEqual(await previewAssetChange(server({}),input),report);
  const empty = { mappings: [], current: { size:0, revision:hash('[]') } };
  assert.deepEqual(await previewAssetChange(server(empty),input),{ ...report,...empty });
  await assert.rejects(previewAssetChange(server({ ...empty,directories:{ create:['game/figure/越界'],remove:[path] } }),input),
    {code:'INVALID_SERVER_RESPONSE'});
  for (const bad of [{ kind: 'batch' }, { mappings: [] }, { mappings: [...mappings,mappings[0]] }, { current: {...current,size:1} },
    { mappings:[{...mappings[0],destination:'game/figure/别处.png'}] }, { directories:{...directories,remove:['game/figure']} },
    { directories:{...directories,create:['game/figure/其他']} }, { current: {...current,revision:hash('bad')} }]) {
    await assert.rejects(previewAssetChange(server(bad),input), {code:'INVALID_SERVER_RESPONSE'});
  }
  const {client, requests} = fixture();
  for (const bad of [path,path+'/子目录','game/figure/../外部','game/video/新组']) {
    await assert.rejects(previewAssetChange(client,{...input,destination:bad}),{code:'INVALID_ARGUMENT'});
  }
  assert.equal(requests.length,0);
  const moveId = hash('move');
  const undo = {gameName,path,expectedWorkspaceId:workspaceId,operation:'undo-move',moveId};
  const restored = await previewAssetChange(server({operation:undo.operation,moveId,
    directories:{create:directories.remove,remove:directories.create}}),undo);
  assert.equal(restored.kind,'folder');
});

test('asset change ties a commit to its preview, workspace and replacement bytes', async () => {
  const bytes = Buffer.from([255, 216, 255, 224]), planHash = hash('preview');
  const input = { gameName, path: 'game/background/港口.jpg', operation: 'replace', expectedWorkspaceId: workspaceId, contentBase64: bytes.toString('base64') };
  const plan = { schemaVersion: 1, gameName, path: input.path, operation: input.operation, workspaceId, planHash,
    current: { size: 5, revision: hash('prior') }, replacement: { size: bytes.length, revision: hash(bytes) },
    impacts: [{ sourcePath: 'game/config.txt', line: 2, raw: 'Title_img:港口.jpg;', kind: 'config', certainty: 'direct', reason: 'Title_img' }],
    blockers: [], canCommit: true, committed: false, requiresReseal: false };
  const f = fixture((route, body) => ({ ...plan, committed: body.mode === 'commit', requiresReseal: body.mode === 'commit' }));
  const preview = await previewAssetChange(f.client, input);
  assert.deepEqual(preview, plan);
  const committed = await commitAssetChange(f.client, { ...input, expectedPlanHash: preview.planHash });
  assert.equal(committed.committed, true);
  assert.deepEqual(f.requests, [
    { route: 'authorAssetChange', body: { ...input, mode: 'preview' } },
    { route: 'authorAssetChange', body: { ...input, mode: 'commit', expectedPlanHash: planHash } },
  ]);
  await assert.rejects(commitAssetChange(f.client, input), { code: 'INVALID_ARGUMENT' });
  await assert.rejects(previewAssetChange(f.client, { ...input, expectedPlanHash: planHash }), { code: 'INVALID_ARGUMENT' });
  await assert.rejects(previewAssetChange(f.client, { ...input, operation: 'delete' }), { code: 'INVALID_ARGUMENT' });
  assert.equal(f.requests.length, 2);
  const wrongBytes = fixture(() => ({ ...plan, replacement: plan.current }));
  await assert.rejects(previewAssetChange(wrongBytes.client, input), { code: 'INVALID_SERVER_RESPONSE' });
  await assert.rejects(commitAssetChange(f.client, { ...input, expectedPlanHash: hash('different plan') }), { code: 'INVALID_SERVER_RESPONSE' });
});
test('deletion previews surface possible references and refuse contradictory eligibility', async () => {
  const input = { gameName, path: 'game/vocal/voice.ogg', expectedWorkspaceId: workspaceId, operation: 'delete' };
  const plan = { schemaVersion: 1, gameName, path: input.path, operation: input.operation, workspaceId, planHash: hash('blocked'),
    current: { size: 5, revision: hash('voice') }, replacement: null, canCommit: false, committed: false, requiresReseal: false,
    impacts: [{ kind: 'scene', certainty: 'possible', sourcePath: 'game/scene/start.txt', line: 3, raw: 'say:问好 -{voice}.ogg;', reason: 'dynamic' }], blockers: ['dynamic reference'] };
  const preview = await previewAssetChange(fixture(() => plan).client, input);
  assert.equal(preview.canCommit, false);
  assert.deepEqual(preview.impacts, plan.impacts);
  await assert.rejects(previewAssetChange(fixture(() => ({ ...plan, canCommit: true, blockers: [] })).client, input), { code: 'INVALID_SERVER_RESPONSE' });
});
test('config preview and commit preserve native bytes and validate every returned field', async () => {
  const f = fixture(), config = await readConfig(f.client, { gameName });
  assert.equal(config.fields.Game_key, 'keep-me'); assert.equal(config.text, original);
  const input = { gameName, expectedWorkspaceId: workspaceId, expectedRevision: config.revision, changes: { Game_name: '新的海港', Game_Logo: [] } };
  const preview = await updateConfig(f.client, { ...input, mode: 'preview' });
  assert.equal(preview.committed, false); assert.equal(f.text, original);
  const committed = await updateConfig(f.client, { ...input, mode: 'commit' });
  assert.equal(committed.committed, true); assert.equal(f.text, preview.text);
  assert.ok(f.text.includes('Game_key:keep-me;\r\nUnknown: untouched;'));
  await assert.rejects(updateConfig(f.client, { ...input, mode: 'commit' }), { code: 'REVISION_CONFLICT' });
});
test('config callers cannot change identity, inject options or accept a false commit acknowledgement', async () => {
  const input = { gameName, expectedWorkspaceId: workspaceId, expectedRevision: hash(original), changes: { Game_name: 'new' }, mode: 'commit' };
  const f = fixture();
  for (const changes of [{ Game_key: 'other' }, { Unknown: 'new' }, { Game_name: 'x -key=y' }, JSON.parse('{"__proto__":"x"}')]) await assert.rejects(updateConfig(f.client, { ...input, changes }));
  assert.ok(f.requests.every(x => x.route === 'authorConfig'));
  const bad = fixture(route => route === 'updateAuthorConfig' ? { committed: true } : undefined);
  await assert.rejects(updateConfig(bad.client, input), { code: 'INVALID_SERVER_RESPONSE' });
});
test('shared config parser rejects duplicate fields and retains unknown fields named like object prototypes', async () => {
  const native = await loadNative();
  const value = original + 'constructor:custom;\r\n';
  assert.ok(native.inspectAuthorConfig(value).unknownFields.includes('constructor'));
  assert.throws(() => native.patchAuthorConfig(value + 'Game_name:duplicate;\r\n', { Game_name: 'replace' }), { code: 'AMBIGUOUS_CONFIG' });
  assert.throws(() => native.patchAuthorConfig(value, { Game_name: 'emoji\ud800' }));
  assert.equal(native.patchAuthorConfig(value, { Description: '介绍' }).text, value + 'Description:介绍;\r\n');
});
test('preset discovery and builder use the shared graphical descriptors and bounded parameters', async () => {
  const native = await loadNative(), catalog = await getPresets();
  assert.deepEqual(catalog.presets, native.listPerformancePresets()); assert.equal(catalog.presets.length, 11);
  const built = await createPresetOperations({ preset: { presetId: 'motion-jump', target: 'fig-left' }, beforeNodeId: 'ending' });
  assert.match(built.statement, / -relative=true/); assert.equal(built.operations[0].type, 'insertPreset'); assert.equal(built.committed, false);
  for (const preset of [{ presetId: 'motion-jump', target: 'stage-main' }, { presetId: 'motion-jump', target: 'fig-left', amplitude: 99999 }, { presetId: 'unknown' }, { presetId: 'motion-jump', target: 'fig-left', frames: [] }]) await assert.rejects(createPresetOperations({ preset }), { code: 'INVALID_PRESET_INPUT' });
});
test('preset proposals are replayed and assigned identities while arbitrary motion source remains refused', async () => {
  const f = fixture(), preset = { presetId: 'motion-sway', target: 'fig-center', next: false };
  const { operations, statement } = await createPresetOperations({ preset, beforeNodeId: 'ending' });
  const proposal = await createProposal(f.client, { gameName, operations });
  assert.equal(proposal.operations[0].type, 'insertPreset'); assert.match(proposal.operations[0].newNodeId, /^mn-/);
  assert.ok(proposal.proposedText.includes(statement));
  assert.equal((await reviewProposal(proposal)).proposalHash, proposal.proposalHash);
  assert.equal((await validateProposal(f.client, proposal)).valid, true);
  await assert.rejects(createProposal(f.client, { gameName, operations: [{ type: 'insertBefore', beforeNodeId: 'ending', statement }] }), { code: 'UNSUPPORTED_STATEMENT' });
  const tampered = structuredClone(proposal); tampered.operations[0].preset.amplitude = 45; tampered.proposalHash = computeProposalHash(tampered);
  await assert.rejects(reviewProposal(tampered), { code: 'PROPOSAL_CONTENT_MISMATCH' });
});
test('nested preset resources use the guarded recursive catalog without treating existing folders as files', async () => {
  const f = fixture(), { operations } = await createPresetOperations({ preset: { presetId: 'background-fade', resource: '港口/harbor.png' } });
  const proposal = await createProposal(f.client, { gameName, operations });
  assert.deepEqual(proposal.resources, [{ category: 'background', path: '港口/harbor.png' }]);
  assert.equal((await validateProposal(f.client, proposal)).valid, true);
  assert.ok(f.requests.some(x => x.route === 'authorAssets'));
  assert.equal(getSchema('operations').items.oneOf[3].properties.type.const, 'insertPreset');
});

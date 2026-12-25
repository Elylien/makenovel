import assert from 'node:assert/strict';
import { test } from 'node:test';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { runSnapshots } from '../story-runner/run-route.mjs';
import { diagnoseScene } from '../author-tools/author-tools.mjs';

const url = name => pathToFileURL(path.join(process.env.SAVE_IMPORT_TEST_BUNDLE, `${name}.mjs`)).href;
const backup = await import(url('backup'));
const transaction = await import(url('transaction'));
const scope = { projectId: 'e6bc04c4-3203-4b01-a217-5a71e9b5e7cd', legacyGameKey: 'fixture', legacyGameName: '测试游戏' };
const hash = 'a'.repeat(64);
const namespace = `makenovel-v1:${scope.projectId}:${hash}`;
const older = `makenovel-v1:${scope.projectId}:${'b'.repeat(64)}`;
const meta = { schemaVersion: 1, projectId: scope.projectId, gameKey: scope.legacyGameKey, runtimeCompatibilityId: 'fixture', manifestHash: hash };
const user = () => ({
  scriptManagedGlobalVar: [], globalGameVar: {route:'旧记录'}, gameConfigInit: {}, readHistory: {},
  appreciationData: {cg:[],bgm:[]}, optionData: {
    volumeMain: 75, textSpeed: 50, autoSpeed: 50, vocalVolume: 80, bgmVolume: 80, seVolume: 80, uiSeVolume: 80,
    textboxOpacity: 90, textSize: 1, voiceInterruption: 0, fullScreen: 0, skipAll: false, slPage: 1, textboxFont: 0, language: 0,
  },
});
const snapshot = (index=0) => ({makenovel:structuredClone(meta), index,saveTime:'2026-11-01 10:00:00',previewImage:'',
  sceneData:{sceneUrl:'game/scene/start.txt',sceneName:'start',currentSentenceId:1,sceneStack:[]},
  backlog:[],nowStageState:{PerformList:[]}});
const records = () => [{key:namespace,value:user()},{key:`${namespace}-saves0`,value:snapshot()}];
const archiveOf = async (rows=records(), archiveScope=scope) => {
  const data = new Map(rows.map(r=>[r.key,r.value]));
  return backup.captureSaveBackup({keys:async()=>[...data.keys()],getItem:async k=>structuredClone(data.get(k)??null),
    setItem:async()=>{throw Error('unexpected archive write');}},archiveScope);
};
let count=0;
async function harness() {
  const h = {scope:structuredClone(scope),meta:structuredClone(meta),WebGAL:{gameKey:namespace},enabled:true,epoch:1,restart:false,
    hasLease:true,current:[{key:namespace,value:user()},{key:`${namespace}-saves1`,value:snapshot(1)}],
    checked:[],errors:[],batchChecks:0,versionChecks:0,exclusiveCalls:0,closeCount:0,driver:'idb'};
  h.storage={INDEXEDDB:'idb',ready:async()=>{},driver:()=>h.driver,config:k=>k==='name'?'fixture':'records'};
  globalThis.__saveImportHarness=h;
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:{locks:{}}});
  globalThis.document={baseURI:'http://localhost/'};
  globalThis.indexedDB={open(){const request={};queueMicrotask(()=>{
    request.result={objectStoreNames:{contains:()=>true},close(){h.closeCount++;}};request.onsuccess();});return request;}};
  h.api=await import(`${url('api')}?case=${++count}`);
  return h;
}

test('preflight is read-only, frozen, counts removed slots and ignored revisions, validates all snapshots once', async()=>{
  const h=await harness();const input=await archiveOf([...records(),{key:older,value:user()}]);const original=JSON.stringify(input);
  const plan=await h.api.prepareSaveImport(input);
  assert.equal(plan.recordCount,2);assert.equal(plan.saveSlotCount,1);assert.equal(plan.ignoredRecordCount,1);
  assert.equal(plan.replacedRecordCount,1);assert.equal(plan.removedRecordCount,1);assert.ok(Object.isFrozen(plan));
  assert.equal(h.batchChecks,1);assert.equal(h.checked.length,1);assert.equal(h.commitArgs,undefined);
  assert.equal(h.enabled,true);assert.equal(h.restart,false);assert.equal(JSON.stringify(input),original);
});

test('commit uses detached validated data, retains exportable schema1 undo archive, and latches restart',async()=>{
  const h=await harness();const before=structuredClone(h.current);const input=await archiveOf();
  const plan=await h.api.prepareSaveImport(input);input.payload.records.length=0;
  const result=await h.api.commitSaveImport(plan);
  assert.equal(result.recordCount,2);assert.equal(h.enabled,false);assert.equal(h.restart,true);assert.equal(h.finished,true);
  assert.strictEqual(h.api.getCompletedSaveImport(),result);assert.ok(Object.isFrozen(result));
  const saved=h.commitArgs[6];await backup.verifySaveBackup(saved,scope,true);
  assert.deepEqual(saved.payload.preserved,[]);assert.equal(saved.payload.reason,'before-initialization');
  assert.deepEqual(saved.payload.records.map(r=>({key:r.key,value:backup.decodePlayerBackupValue(r.value)})),before);
  assert.deepEqual(h.current,records());assert.equal(h.exclusiveCalls,1);assert.equal(h.versionChecks,1);
  await assert.rejects(h.api.commitSaveImport(plan),/过期/);
});

test('a scoped backup can be reviewed, committed and undone using the same import path', async () => {
  const h = await harness();
  const data = new Map(records().map(r => [r.key, r.value]));
  data.set(older, user());
  data.set(backup.newBeforeRestoreKey(scope.projectId), { damaged: true });
  const input = await backup.captureVersionBackup({
    keys: async () => [...data.keys()], getItem: async key => structuredClone(data.get(key)),
  }, scope, hash);
  const plan = await h.api.prepareSaveImport(JSON.parse(JSON.stringify(input)));
  assert.equal(plan.recordCount, 2);
  assert.equal(plan.ignoredRecordCount, 0);
  const before = structuredClone(h.current);
  await h.api.commitSaveImport(plan);
  assert.deepEqual(h.current, records());
  const undo = h.commitArgs[6];
  const other = await harness();
  other.current = structuredClone(h.current);
  await other.api.commitSaveImport(await other.api.prepareSaveImport(undo));
  assert.deepEqual(other.current, before);
});
function resetRecords() {
  return [
    ...records(),
    { key: namespace + '-favorites', value: { format: 'makenovel-favorites', schemaVersion: 1, namespace, entries: [] } },
    { key: namespace + '-flowchart', value: ['node-saves1'] },
    { key: namespace + '-flowchart-node-saves1', value: snapshot(-1) },
    { key: namespace + '-saves-fast', value: snapshot(-1) },
    { key: namespace + '-saves1', value: snapshot(1) },
    { key: namespace + '-saves199', value: null },
    { key: namespace + '-saves200', value: snapshot(200) },
  ];
}

for (const kind of ['saves', 'all']) {
  test(kind + ' reset preserves a validated, restorable, same-version undo archive', async () => {
    const h = await harness();
    h.current = resetRecords();
    const before = structuredClone(h.current);
    const plan = await h.api.preparePlayerReset(kind);
    assert(Object.isFrozen(plan));
    assert.equal(plan.reset, kind);
    assert.equal(plan.saveSlotCount, 4);
    assert.deepEqual(plan.slots, { numbered: 2, quick: 1, resume: 1 });
    assert(Object.isFrozen(plan.slots));
    assert.equal(plan.removedRecordCount, kind === 'all' ? before.length : 5);
    assert.equal(h.commitArgs, undefined);
    assert.equal(h.restart, false);
    assert.equal(h.checked.length, 5);
    await assert.rejects(h.api.commitSaveImport({ ...plan, reset: 'all' }), /过期/);
    const result = await h.api.commitSaveImport(plan);
    assert.equal(result.reset, kind);
    assert.equal(result.restartRequired, true);
    assert.equal(h.exclusiveCalls, 1);
    assert.deepEqual(h.current, kind === 'all' ? [] : before.filter(row => !row.key.startsWith(namespace + '-saves')));
    await assert.rejects(h.api.commitSaveImport(plan), /过期/);
    const archive = h.commitArgs[6];
    await backup.verifySaveBackup(archive, scope, true);
    const fresh = await harness();
    fresh.current = structuredClone(h.current);
    await fresh.api.commitSaveImport(await fresh.api.prepareSaveImport(archive));
    const ordered = rows => rows.slice().sort((a, b) => a.key.localeCompare(b.key));
    assert.deepEqual(ordered(fresh.current), ordered(before));
  });
}
test('unknown, incomplete, broken or unverified data never authorizes a reset', async () => {
  for (const rows of [
    [...records(), { key: namespace + '-new-data', value: 1 }],
    [...records(), { key: namespace + '-saves2', value: snapshot(3) }],
    [...records(), { key: namespace + '-favorites', value: { damaged: true } }],
    [...records(), { key: namespace + '-flowchart', value: ['missing'] }],
    [{ key: namespace + '-saves1', value: snapshot(1) }],
    [...records(), { key: older, value: user() }],
  ]) {
    const h = await harness();
    h.current = structuredClone(rows);
    for (const kind of ['all', 'saves']) await assert.rejects(h.api.preparePlayerReset(kind));
    assert.deepEqual(h.current, rows);
    assert.equal(h.commitArgs, undefined);
    assert.equal(h.enabled, true);
  }
  const h = await harness();
  await assert.rejects(h.api.preparePlayerReset('other'), /清除范围/);
  h.current = [{ key: namespace, value: user() }, { key: namespace + '-saves0', value: null }];
  await assert.rejects(h.api.preparePlayerReset('saves'), /没有可清除/);
  h.hasLease = false;
  await assert.rejects(h.api.preparePlayerReset('all'), /窗口锁/);
  assert.equal(h.commitArgs, undefined);
});
test('reset drains writes before review and confirmation, and checks the session twice', async () => {
  const h = await harness();
  let release;
  h.writes = new Promise(resolve => { release = resolve; });
  const reviewing = h.api.preparePlayerReset('all');
  assert.equal(h.closeCount, 0);
  h.current = resetRecords();
  release();
  const plan = await reviewing;
  assert.equal(plan.saveSlotCount, 4);
  h.writeError = Error('pending slot failed');
  await assert.rejects(h.api.commitSaveImport(plan), /pending slot failed/);
  assert.equal(h.restart, false);
  assert.equal(h.checking, false);
  assert.equal(h.commitArgs, undefined);
  h.writeError = undefined;
  const second = await h.api.preparePlayerReset('all');
  h.epoch++;
  await assert.rejects(h.api.commitSaveImport(second), /会话已改变/);
  assert.equal(h.commitArgs, undefined);
});
test('failed transaction or exclusive lock never clears an in-memory subset', async () => {
  for (const stage of ['lockError', 'commitError']) {
    const h = await harness();
    h.current = resetRecords();
    const plan = await h.api.preparePlayerReset('saves');
    h[stage] = stage === 'lockError' ? Error('another player') : new DOMException('quota', 'QuotaExceededError');
    await assert.rejects(h.api.commitSaveImport(plan), stage === 'lockError' ? /another player/ : /存储空间不足/);
    assert.deepEqual(h.current, resetRecords());
    assert.equal(h.restart, true);
    assert.equal(h.finished, false);
    assert.equal(h.api.getCompletedSaveImport(), undefined);
  }
});

test('copied and forged plan summaries cannot authorize writes',async()=>{
  const h=await harness();const plan=await h.api.prepareSaveImport(await archiveOf());
  await assert.rejects(h.api.commitSaveImport({...plan}),/过期/);
  await assert.rejects(h.api.commitSaveImport({id:plan.id}),/过期/);assert.equal(h.commitArgs,undefined);
});
test('changed storage epoch rejects a stale plan without entering restart state',async()=>{
  const h=await harness();const plan=await h.api.prepareSaveImport(await archiveOf());h.epoch++;
  await assert.rejects(h.api.commitSaveImport(plan),/会话已改变/);assert.equal(h.restart,false);assert.equal(h.commitArgs,undefined);
});
test('sealed source validation failure does not begin an import',async()=>{
  const h=await harness();const plan=await h.api.prepareSaveImport(await archiveOf());h.validationError=Error('source changed');
  await assert.rejects(h.api.commitSaveImport(plan),/source changed/);assert.equal(h.restart,false);
  assert.equal(h.checking, false);
  assert.equal(h.enabled, true);
  assert.equal(h.exclusiveCalls, 0);
  h.validationError = undefined;
  await h.api.commitSaveImport(await h.api.prepareSaveImport(await archiveOf()));
  assert.equal(h.finished, true);
});
test('confirming a restore protects the pre-write verification against exit and duplicate confirmations', async () => {
  const h = await harness();
  const first = await h.api.prepareSaveImport(await archiveOf());
  const other = await h.api.prepareSaveImport(await archiveOf());
  const { promise, resolve } = Promise.withResolvers();
  h.validationGate = promise;
  const pending = h.api.commitSaveImport(first);
  try {
    assert.equal(h.checking, true);
    assert.equal(h.enabled, true);
    assert.equal(h.restart, false);
    await assert.rejects(h.api.commitSaveImport(other), /正在恢复/);
    assert.equal(h.checking, true);
    assert.equal(h.exclusiveCalls, 0);
  } finally {
    resolve();
    await pending;
  }
  assert.equal(h.finished, true);
  assert.equal(h.exclusiveCalls, 1);
  assert.equal(h.versionChecks, 1);
  assert.equal(h.checking, false);
  assert.equal(h.committing, false);
});
for(const stage of ['lockError','commitError'])test(`failure at ${stage} remains paused until restart and never reports a receipt`,async()=>{
  const h=await harness();const before=structuredClone(h.current);const plan=await h.api.prepareSaveImport(await archiveOf());
  h[stage]=Error('injected failure');await assert.rejects(h.api.commitSaveImport(plan),/injected failure/);
  assert.equal(h.enabled,false);assert.equal(h.restart,true);assert.equal(h.finished,false);
  assert.equal(h.api.getCompletedSaveImport(),undefined);assert.deepEqual(h.current,before);
});
for(const kind of ['locks','lease','driver'])test(`unsupported ${kind} rejects read-only preflight without disabling ordinary play`,async()=>{
  const h=await harness();if(kind==='locks')navigator.locks=undefined;if(kind==='lease')h.hasLease=false;if(kind==='driver')h.driver='localStorage';
  await assert.rejects(h.api.prepareSaveImport(await archiveOf()),/不支持|没有可用/);assert.equal(h.enabled,true);assert.equal(h.commitArgs,undefined);
});
test('wrong project, unknown archive format, and checksum tampering are rejected',async()=>{
  const h=await harness();const foreign={...scope,projectId:'81d40bd2-2d2e-43f1-bd3f-dc3bf0ebfe44'};
  await assert.rejects(h.api.prepareSaveImport(await archiveOf([],foreign)),/作用域|作品|匹配/);
  await assert.rejects(h.api.prepareSaveImport({format:'other'}));
  const input=await archiveOf();input.checksum.value='0'.repeat(64);await assert.rejects(h.api.prepareSaveImport(input),/摘要/);
  assert.equal(h.commitArgs,undefined);
});
test('another revision or slot-only backup cannot be treated as complete current data',async()=>{
  const h=await harness();await assert.rejects(h.api.prepareSaveImport(await archiveOf([{key:older,value:user()}])),/跨版本/);
  await assert.rejects(h.api.prepareSaveImport(await archiveOf(records().slice(1))),/完整记录/);
});
for(const [field,value] of [['volumeMain',101],['language',99],['slPage',0],['textSize',3],['skipAll','yes'],['textboxFont',-1]])
test(`invalid player option ${field} is rejected before writes`,async()=>{
  const h=await harness();const rows=records();rows[0].value.optionData[field]=value;
  await assert.rejects(h.api.prepareSaveImport(await archiveOf(rows)),/选项|范围/);assert.equal(h.commitArgs,undefined);
});
test('invalid global variables/read history and appreciation data fail preflight',async()=>{
  const h=await harness();for(const mutate of [u=>u.globalGameVar.route={},u=>u.readHistory.route=[],u=>u.appreciationData.cg=[{}]]){
    const rows=records();mutate(rows[0].value);await assert.rejects(h.api.prepareSaveImport(await archiveOf(rows)));
  }
});

test('keyboard preferences survive backup preparation and conflicting bindings are rejected', async () => {
  const h = await harness();
  const rows = records();
  const bindings = { advance: ['KeyJ', 'Enter'], skip: ['Control'], panic: ['Escape'], fullscreen: ['KeyF'] };
  rows[0].value.optionData.keyBindings = bindings;
  assert.ok(await h.api.prepareSaveImport(await archiveOf(rows)));
  bindings.skip = ['KeyJ'];
  await assert.rejects(h.api.prepareSaveImport(await archiveOf(rows)), /键位/);
  assert.equal(h.commitArgs, undefined);
});
test('unrecognized local suffix and non-plain local records are preserved by refusing restoration',async()=>{
  const h=await harness();h.current.push({key:`${namespace}-future-feature`,value:{unknown:true}});
  await assert.rejects(h.api.prepareSaveImport(await archiveOf()),/未知记录/);h.current.pop();h.current[0].value=new Map();
  await assert.rejects(h.api.prepareSaveImport(await archiveOf()),/不支持/);assert.equal(h.commitArgs,undefined);
});
test('non-player tagged types and unsafe object keys remain exportable but cannot be imported',async()=>{
  const h=await harness();for(const unsafe of [new Date(),new Map(),new Set(),new Uint8Array([1]),1n]){
    const rows=records();rows[0].value.extra=unsafe;const archive=await archiveOf(rows);await backup.verifySaveBackup(archive,scope);
    await assert.rejects(h.api.prepareSaveImport(archive),/类型/);
  }
  const rows=records();Object.defineProperty(rows[0].value,'__proto__',{enumerable:true,value:{polluted:true}});
  await assert.rejects(h.api.prepareSaveImport(await archiveOf(rows)),/对象键/);assert.equal({}.polluted,undefined);
});
test('a script-defined prototype variable survives export, preflight and commit', async () => {
  const text = 'setVar:prototype=1 -global;\nsay:原型{prototype};\nend;';
  const scene = { path: 'game/scene/start.txt', text, revision: createHash('sha256').update(text).digest('hex'),
    ...await diagnoseScene(text) };
  const story = await runSnapshots({ input: { gameName: 'roundtrip' }, scenes: [scene] });
  assert.equal(story.status, 'completed');
  assert.equal(story.dialogues.at(-1).text, '原型1');
  const h = await harness();
  const rows = records();
  rows[0].value.globalGameVar = story.finalState.globals;
  rows[0].value.scriptManagedGlobalVar = Object.keys(story.finalState.globals);
  rows[0].value.gameConfigInit = { prototype: 'initial' };
  rows[1].value.nowStageState.GameVar = { prototype: [0, 'draft'] };
  const archive = await archiveOf(rows);
  await backup.verifySaveBackup(archive, scope);
  const plan = await h.api.prepareSaveImport(archive);
  assert.equal((await h.api.commitSaveImport(plan)).recordCount, 2);
  assert.deepEqual(h.current, rows);
});
test('prototype remains rejected outside native variable tables', async () => {
  const h = await harness();
  for (const mutate of [
    rows => { rows[0].value.optionData.prototype = 1; },
    rows => { rows[0].value.extra = { globalGameVar: { prototype: 1 } }; },
    rows => { rows[0].value.globalGameVar.route = { prototype: 1 }; },
    rows => { rows[1].value.extra = { nowStageState: { GameVar: { prototype: 1 } } }; },
  ]) {
    const rows = records();
    mutate(rows);
    await assert.rejects(h.api.prepareSaveImport(await archiveOf(rows)), /对象键/);
  }
  assert.equal(h.commitArgs, undefined);
});
test('small tagged archives cannot allocate enormous sparse arrays or exceed the shared revision expansion budget',async()=>{
  const h=await harness();
  const canonical=v=>Array.isArray(v)?`[${v.map(canonical).join(',')}]`:v!==null&&typeof v==='object'?
    `{${Object.keys(v).sort().map(k=>`${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`:JSON.stringify(v);
  for(const lengths of [[4294967295],[600000,600000]]){
    const input=await archiveOf();
    for(const [index,length] of lengths.entries()) input.payload.records[index].value={type:'array',length,entries:[]};
    input.checksum.value=createHash('sha256').update(canonical(input.payload)).digest('hex');
    assert.ok(JSON.stringify(input).length<20000);
    await assert.rejects(h.api.prepareSaveImport(input),/展开后超过恢复上限/);
    assert.equal(h.enabled,true);assert.equal(h.commitArgs,undefined);
  }
});
for(const [name,mutate] of [
  ['slot index',s=>s.index=1],['remote thumbnail',s=>s.previewImage='https://example.com/image.png'],
  ['current pointer',s=>s.sceneData.currentSentenceId=999],
  ['parent pointer',s=>s.sceneData.sceneStack=[{sceneName:'parent',sceneUrl:'game/scene/parent.txt',continueLine:999}]],
  ['perform command',s=>s.nowStageState.PerformList=[{script:{command:999}}]],['snapshot version',s=>s.makenovel.manifestHash='b'.repeat(64)],
])test(`invalid ${name} is rejected without loading a scene`,async()=>{
  const h=await harness();const rows=records();mutate(rows[1].value);await assert.rejects(h.api.prepareSaveImport(await archiveOf(rows)));
  assert.equal(h.commitArgs,undefined);assert.equal(h.enabled,true);
});
test('flowchart indexes require unique matching nonempty snapshots, including IDs containing saves',async()=>{
  const h=await harness();for(const extra of [
    [{key:`${namespace}-flowchart`,value:['node']}],
    [{key:`${namespace}-flowchart`,value:['node','node']},{key:`${namespace}-flowchart-node`,value:snapshot(-1)}],
    [{key:`${namespace}-flowchart-node-saves0`,value:null}],
  ])await assert.rejects(h.api.prepareSaveImport(await archiveOf([...records(),...extra])));
});
test('valid favorites envelope, flowchart snapshot, quick slot and null deleted slot pass',async()=>{
  const h=await harness();const plan=await h.api.prepareSaveImport(await archiveOf([...records(),
    {key:`${namespace}-favorites`,value:{format:'makenovel-favorites',schemaVersion:1,namespace,entries:[]}},
    {key:`${namespace}-flowchart`,value:['node']},{key:`${namespace}-flowchart-node`,value:snapshot(-1)},
    {key:`${namespace}-saves-fast`,value:snapshot(-1)},{key:`${namespace}-saves2`,value:null},
  ]));assert.equal(plan.saveSlotCount,2);assert.equal(plan.recordCount,7);assert.equal(h.checked.length,3);
});
test('favorites version mismatch is rejected through the production envelope validator',async()=>{
  const h=await harness();await assert.rejects(h.api.prepareSaveImport(await archiveOf([...records(),
    {key:`${namespace}-favorites`,value:{format:'makenovel-favorites',schemaVersion:1,namespace:older,entries:[]}},
  ])),/收藏/);
});
test('lossless comparison distinguishes holes, undefined, null and signed zero',()=>{
  const fingerprint=transaction.importRecordFingerprint;const hole=Array(1);
  assert.notEqual(fingerprint(hole),fingerprint([undefined]));assert.notEqual(fingerprint(undefined),fingerprint(null));
  assert.notEqual(fingerprint(-0),fingerprint(0));assert.equal(fingerprint({b:2,a:1}),fingerprint({a:1,b:2}));
  assert.throws(()=>fingerprint(new Blob()),/不支持/);assert.throws(()=>fingerprint({get value(){throw Error('must not run');}}),/访问器/);
});
test('transaction API refuses cross-namespace/duplicate/unknown keys and unsupported replacement before opening IDB',()=>{
  const database={transaction(){throw Error('must not open');}};
  const undoKey=`makenovel-backup-v1:${scope.projectId}:aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa`;
  for(const replacement of [[{key:older,value:{}}],[{key:namespace,value:{}},{key:namespace,value:{}}],
    [{key:`${namespace}-future`,value:{}}],[{key:namespace,value:new Date()}]])
    assert.throws(()=>transaction.commitImportRecords(database,'records',namespace,[],replacement,undoKey,{}),/未知|不支持/);
});

const root=fileURLToPath(new URL('../../',import.meta.url));
const historicalPath=path.join(root,'docs/evidence/local/round22/native-player-backup.json');
const fixtureRoot=path.join(root,'.local/round23-author/games/audio-recovery');
test('real Round22 native export preflights against unchanged Round23 sealed files with production validators',
  {skip:!existsSync(historicalPath)||!existsSync(fixtureRoot)},async()=>{
  const h=await harness();const inputBytes=await readFile(historicalPath);const input=JSON.parse(inputBytes);
  h.scope=structuredClone(input.payload.scope);
  const firstSlot=input.payload.records.find(r=>r.key.endsWith('-saves-fast'));
  h.meta=backup.decodePlayerBackupValue(firstSlot.value).makenovel;
  h.WebGAL.gameKey=`makenovel-v1:${h.meta.projectId}:${h.meta.manifestHash}`;
  h.current=[];document.baseURI='http://fixture.test/';
  const previousFetch=globalThis.fetch;
  const fetched=[];
  globalThis.fetch=async address=>{
    const request=new URL(address,document.baseURI);assert.equal(request.origin,'http://fixture.test');
    const relative=decodeURIComponent(request.pathname.slice(1));assert.ok(relative.startsWith('game/'));
    const filename=path.resolve(fixtureRoot,relative);assert.ok(filename.startsWith(fixtureRoot+path.sep));
    fetched.push(relative);return new Response(await readFile(filename));
  };
  try{
    const verified=await import(`${url('verified')}?fixture=${++count}`);
    const gameKey=await verified.initializeSaveCompatibility('./game/config.txt',h.scope.legacyGameKey);
    assert.equal(gameKey,h.WebGAL.gameKey);assert.equal(verified.getSaveStatus().ready,true,verified.getSaveStatus().error);
    verified.setSaveStorageEnabled(true);
    const plan=await verified.prepareSaveImport(input);
    assert.equal(plan.recordCount,4);assert.equal(plan.saveSlotCount,3);assert.equal(plan.manifestHash,h.meta.manifestHash);
    assert.equal(plan.ignoredRecordCount,0);assert.equal(h.commitArgs,undefined);
    assert.ok(fetched.includes('game/scene/start.txt'));assert.ok(fetched.includes('game/makenovel-manifest.json'));
    assert.deepEqual(await readFile(historicalPath),inputBytes);
  }finally{globalThis.fetch=previousFetch;}
});

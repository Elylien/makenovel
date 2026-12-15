'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const {createHash} = require('node:crypto');
const {createPlanStore} = require('./figure-plans.cjs');
const projectWrites = { withProjectWrite: (_gameName, save) => save() };

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(),'mn-figure-plan-'));
  t.after(() => fs.rm(root,{recursive:true, force:true}));
  const project = path.join(root,'games','绘本');
  await fs.mkdir(project,{recursive:true});
  const items = ['基准','雨衣'].map((name,i) => ({path:'game/figure/'+name+'.png',revision:String(i+1).repeat(64),anchor:{x:12,y:18}}));
  return {project,items,store:createPlanStore(project,async()=>{},projectWrites)};
}

test('named calibration survives reopen with reference order, exact revisions and independently editable anchors', async t=>{
  const {project,items,store} = await fixture(t);
  assert.deepEqual(await store.list(),[]);
  const first = await store.save({name:'主角',revision:null,items});
  const reopened = createPlanStore(project,async()=>{},projectWrites);
  assert.deepEqual(await reopened.load('主角'),first);
  assert.deepEqual(await reopened.list(),[{name:first.name,revision:first.revision}]);
  const adjusted=items.toReversed().map(item=>({...item,anchor:{x:5,y:13}}));
  const second=await reopened.save({name:'主角',revision:first.revision,items:adjusted});
  assert.deepEqual(second.items,adjusted);
  await assert.rejects(store.save(first),/已更改/);
  await assert.rejects(store.save({name:'主角',revision:null,items}),/同名/);
  const separate=await reopened.save({name:'冬装',revision:null,items});
  assert.deepEqual(separate.items,items);
  assert.deepEqual(await reopened.load('主角'),second);
});

test('invalid source selection and changed source bytes cannot replace a saved scheme', async t=>{
  const {project,items,store}=await fixture(t);
  const saved=await store.save({name:'原稿',revision:null,items});
  const stale=createPlanStore(project,async()=>{throw new Error('图片已变化');},projectWrites);
  await assert.rejects(stale.save(saved),/已变化/);
  await assert.rejects(store.save({...saved,items:[items[0],items[0]]}),/无效/);
  await assert.rejects(store.save({...saved, name:'../原稿'}),/方案名/);
  assert.deepEqual(await store.load('原稿'),saved);
});

test('updates a pre-existing schema 1 plan using its original file-byte revision', async t => {
  const { project, items, store } = await fixture(t);
  const folder = path.join(project, 'makenovel-figure-layouts');
  await fs.mkdir(folder);
  const original = JSON.stringify({ schemaVersion: 1, items }, null, 4).replaceAll('\n', '\r\n') + '\r\n';
  await fs.writeFile(path.join(folder, '旧稿.json'), original);
  const plan = await store.load('旧稿');
  assert.equal(plan.revision, createHash('sha256').update(original).digest('hex'));
  const saved = await store.save({ ...plan, items: items.toReversed() });
  assert.deepEqual((await store.load('旧稿')).items, items.toReversed());
  assert.notEqual(saved.revision, plan.revision);
});

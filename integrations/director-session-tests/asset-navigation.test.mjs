import test from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const { followAssetFolder, followAssetTabs } = await import(pathToFileURL(
  path.join(process.env.DIRECTOR_SESSION_TEST_BUNDLE, 'assetNavigation.mjs')));
const { checkAssetSelection, validEntryName } = await import(pathToFileURL(
  path.join(process.env.DIRECTOR_SESSION_TEST_BUNDLE, 'assetImport.mjs')));

test('picker imports validate the entire batch before upload and preserve literal names', () => {
  for (const good of ['背景 50% #1.png', 'Chapter(1).txt', '脚本%20.txt']) assert(validEntryName(good));
  for (const bad of ['.txt', 'a.', ' ..', 'b ', 'aux.wav', 'a/b', 'c\\d', '%252f', '段'.repeat(86)]) assert(!validEntryName(bad));
  const check = (...names) => checkAssetSelection(names.map(name => ({ name, size: 17 })), ['.png', '.svg']);
  assert.equal(check('背景 50% #1.PNG', '背景;2.sVg'), 'valid');
  assert.equal(check('背景.png', '背景.PNG'), 'duplicate');
  assert.equal(check('e\u0301.png', 'é.png'), 'duplicate');
  assert.equal(check('背景.png', '背景.png.txt'), 'format');
  assert.equal(check('背景.png', '../背景2.png'), 'name');
  assert.equal(check(' 背景.png'), 'name');
  assert.equal(check('.png'), 'format');
  assert.equal(checkAssetSelection([{ name: '角色.png', size: 0 }], ['.png']), 'empty');
});
const scene = {type:'scene', name:'start.txt', path:'scene/start.txt'};
const figure = {type:'asset', name:'A.png', path:'figure/组/A.png'};
const sound = {type:'asset', name:'A.wav', path:'se/组/A.wav'};
const old = {type:'asset', name:'B.png', path:'games/作品/game/figure/组/2/B.png'};
const asset = {gameName:'作品', path:'game/figure/组/A.png'};
const moved = { ...asset, operation:'move', destination:'game/figure/新/C.png' };

test('asset navigation follows just the selected folder and its descendants in both directions', () => {
  const change={ ...asset, path:'game/figure/组', destination:'game/figure/新', operation:'move-folder', kind:'folder' };
  for (const relative of ['', '/空目录','/1/2']) {
    const dest = followAssetFolder(change.path + relative, change);
    assert.equal(dest,change.destination + relative);
    assert.equal(followAssetFolder(dest,{ ...change, operation:'undo-move' }),change.path + relative);
  }
  for (const other of ['game/figure/组2', 'game/figure', 'game/se/组']) assert.equal(followAssetFolder(other, change), other);
  assert.equal(followAssetFolder(change.path,{...change,kind:'batch'}),change.path);
});

test('moving or undoing a group updates old and new project tabs without touching open scenes or other media', () => {
  const change={ ...moved, operation:'move-batch', kind:'batch', mappings:[moved, {
    path:'game/figure/组/2/B.png', destination:'game/figure/新/差分 #1%.png',
  }] };
  const tags = [scene,figure,sound,old];
  const next = followAssetTabs(tags,old,change);
  assert.equal(next.currentTag.path,'figure/新/差分 #1%.png');
  assert.equal(next.currentTag.name,'差分 #1%.png');
  assert.equal(next.tags[0],scene);
  assert.equal(next.tags[2],sound);
  assert.equal(next.tags[1].name,'C.png');
  const restored = followAssetTabs(next.tags,next.currentTag,{...change,operation:'undo-move'});
  assert.deepEqual(restored.tags.slice(0,3),[scene,figure,sound]);
  assert.deepEqual(restored.currentTag,{...old,path:'figure/组/2/B.png'});
  assert.equal(followAssetTabs([scene,sound],scene,change),undefined);
});

test('file changes refresh replaced media and remove only a deleted tab', () => {
  const updated = followAssetTabs([scene,figure],figure,{...asset,operation:'replace',revision:'abc'});
  assert.equal(updated.currentTag.assetRevision,'abc');
  assert.equal(updated.currentTag.path,figure.path);
  assert.equal(followAssetTabs(updated.tags,scene,moved).currentTag,scene);
  const deleted = followAssetTabs(updated.tags,updated.currentTag,{ ...asset,operation:'delete' });
  assert.deepEqual(deleted,{tags:[scene],currentTag:scene});
  assert.deepEqual(followAssetTabs([figure],figure,{...asset,operation:'delete'}),{tags:[],currentTag:null});
});

import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const { readBranchSceneCatalog } = await import(pathToFileURL(path.join(process.env.BRANCH_AUTHORING_BUNDLE, 'catalog.mjs')));
const target = 'games/中文作品/game/scene/start.txt';
const file = name => ({ name, isDir: false });
const dir = name => ({ name, isDir: true });
function mock(t, handler) {
  const old = globalThis.__branchCatalogGet;
  globalThis.__branchCatalogGet = handler;
  t.after(() => { globalThis.__branchCatalogGet = old; });
}
test('catalog reads current work, encodes segments and includes nested supported scene paths', async t => {
  const calls=[];
  mock(t, async (url, options) => {
    calls.push(url); assert.ok(options.signal instanceof AbortSignal);
    return { data: { dirInfo: url.endsWith('/scene')
      ? [file('start.txt'), dir('第二章'), file('note.png'), file('UPPER.TXT'), file('bad;end.txt'), file('.gitkeep')]
      : [file('结局 一.txt')] } };
  });
  assert.deepEqual(await readBranchSceneCatalog(target), ['start.txt','第二章/结局 一.txt']);
  assert.deepEqual(calls, ['/api/assets/readAssets/games/%E4%B8%AD%E6%96%87%E4%BD%9C%E5%93%81/game/scene',
    '/api/assets/readAssets/games/%E4%B8%AD%E6%96%87%E4%BD%9C%E5%93%81/game/scene/%E7%AC%AC%E4%BA%8C%E7%AB%A0']);
});
test('project names with percent or hash are encoded as a single literal path segment', async t => {
  const calls = [];
  mock(t, async url => { calls.push(url); return { data: { dirInfo: [file('start.txt')] } }; });
  assert.deepEqual(await readBranchSceneCatalog('games/100% # %20/game/scene/start.txt'), ['start.txt']);
  assert.deepEqual(calls, ['/api/assets/readAssets/games/100%25%20%23%20%2520/game/scene']);
});
test('invalid source paths cannot issue a catalog request', async t => {
  mock(t, () => { throw Error('Unexpected request'); });
  for (const value of ['games/a/game/scene/../x.txt','games/a/game/scene/a%2fb.txt','games/a/game/scene/','games/a/game/bgm/a.txt','https://other/game/scene/a.txt'])
    await assert.rejects(readBranchSceneCatalog(value), /无法识别/);
});
test('malformed or duplicate server entries reject the whole catalog', async t => {
  for (const dirInfo of [null, [null], [file('../escape.txt')], [file('a.txt'),file('a.txt')], [{name:'x'}]]) {
    mock(t, async () => ({data:{dirInfo}}));
    await assert.rejects(readBranchSceneCatalog(target), /响应无效|无效条目/);
  }
});
test('an IO failure is not misreported as an empty or complete scene catalog', async t => {
  mock(t, async url => {
    if (url.endsWith('/scene')) return {data:{dirInfo:[file('start.txt'),dir('chapter')]}};
    throw Object.assign(Error('missing directory'), {isAxiosError:true});
  });
  await assert.rejects(readBranchSceneCatalog(target), /无法读取场景列表/);
});
test('fresh catalog reads observe removed destinations instead of reusing an old cache', async t => {
  let present=true;
  mock(t, async () => ({data:{dirInfo:present?[file('start.txt'),file('ending.txt')]:[file('start.txt')]}}));
  assert.deepEqual(await readBranchSceneCatalog(target), ['ending.txt','start.txt']);
  present=false;
  assert.deepEqual(await readBranchSceneCatalog(target), ['start.txt']);
});
test('directory recursion and excessive listings have finite limits', async t => {
  mock(t, async () => ({data:{dirInfo:[dir('nested')]}}));
  await assert.rejects(readBranchSceneCatalog(target), /层级过深/);
  mock(t, async () => ({data:{dirInfo:Array.from({length:10001},(_,i)=>file(`file${i}.png`))}}));
  await assert.rejects(readBranchSceneCatalog(target), /内容过多/);
});

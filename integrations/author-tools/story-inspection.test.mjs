import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { AuthorToolError, createClient, getCapabilities, listScenes, inspectStory, searchStory } from './author-tools.mjs';
import { STORY_INSPECTION_LIMITS, createStoryInspector } from './story-inspection.mjs';
import { loadNative } from './load-native.mjs';
const hash = text => createHash('sha256').update(text).digest('hex');
const gameName = '路线工坊%20', workspaceId = hash('story inspection workspace');
const reply = value => new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } });

function fixture(sources, options = {}) {
  const calls = [], reads = new Map(), catalogReads = new Map();
  const directories = new Map([['', []]]);
  for (const relative of Object.keys(sources)) {
    const parts = relative.split('/');
    for (let depth = 0; depth < parts.length; depth++) {
      const dir = parts.slice(0, depth).join('/'), name = parts[depth], isDir = depth < parts.length - 1;
      if (!directories.has(dir)) directories.set(dir, []);
      if (!directories.get(dir).some(entry => entry.name === name)) directories.get(dir).push({ name, isDir });
    }
  }
  let active = 0, maximumActive = 0;
  const client = createClient({ fetchImpl: async (url, init) => {
    calls.push({ url, ...init, body: init.body ? JSON.parse(init.body) : undefined });
    assert.equal(init.headers.Origin, 'http://127.0.0.1:3001');
    assert.equal(init.redirect, 'error');
    if (url.includes('/readGameAssets/')) {
      const parts = url.split('/readGameAssets/')[1].split('/').map(decodeURIComponent);
      assert.deepEqual(parts.slice(0, 3), [gameName, 'game', 'scene']);
      const dir = parts.slice(3).join('/'), count = (catalogReads.get(dir) ?? 0) + 1;
      catalogReads.set(dir, count);
      return reply(options.catalog ? options.catalog(dir, count, directories.get(dir)) : { dirInfo: directories.get(dir) });
    }
    assert.ok(url.endsWith('/textSnapshot'), `Unexpected mutating or unrelated endpoint ${url}`);
    const { path } = JSON.parse(init.body), relative = path.slice('game/scene/'.length);
    const count = (reads.get(path) ?? 0) + 1; reads.set(path, count);
    active++; maximumActive = Math.max(maximumActive, active);
    if (options.delay) await new Promise(resolve => setImmediate(resolve));
    const text = options.text?.(relative, count) ?? sources[relative];
    assert.equal(typeof text, 'string', `Missing fixture ${relative}`);
    const snapshot = { text, revision: hash(text), workspaceId: options.workspace?.(relative, count) ?? workspaceId };
    active--;
    return reply(options.snapshot ? options.snapshot(snapshot) : snapshot);
  } });
  return { client, calls, reads, directories, get maximumActive() { return maximumActive; } };
}
const inspect = f => inspectStory(f.client, { gameName });
const rejects = code => error => error instanceof AuthorToolError && error.code === code;

test('saved search preserves percent scene names, including a directory ending in literal %20', async () => {
  const filenames = ['100% 完成.txt', '支线%20/夜班.txt', '支线 A/夜班.txt'];
  const sources = Object.fromEntries(filenames.map((name, index) => [name, `say:渡口 ${index};`]));
  const f = fixture({ ...sources, '开发100%.md': '渡口注记' });
  const scenes = await listScenes(f.client, { gameName });
  assert.deepEqual(scenes.scenes.map(row => row.relativePath).sort(), [...filenames].sort());
  const report = await searchStory(f.client, { gameName, query: '渡口' });
  assert.deepEqual(report.matches.map(row => row.path).sort(), filenames.map(name => `game/scene/${name}`).sort());
  assert.equal(report.totalMatches, 3);
  assert.ok(f.calls.some(call => call.url.endsWith('/' + encodeURIComponent('支线%20'))));
  assert.equal(f.reads.has('game/scene/开发100%.md'), false);
});

test('literal search pages matching lines in path order and counts every saved occurrence including comments', async () => {
  const source = '\uFEFF; 渡口 渡口\r\nfuturePlugin:渡口;\rsay:结束;';
  const f = fixture({ '章/后记.txt': 'say:渡口;', 'start.txt': source, '.notes.txt': '渡口', 'notes.md': '渡口' });
  const report = await searchStory(f.client, { gameName, query: '渡口', limit: 2 });
  assert.equal(report.workspaceId, workspaceId);
  assert.equal(report.scannedScenes, 2);
  assert.equal(report.totalLines, 3);
  assert.equal(report.totalMatches, 4);
  assert.deepEqual(report.matches[0], {
    path: 'game/scene/start.txt', revision: hash(source), line: 1, column: 3, matchCount: 2,
    excerpt: '; 渡口 渡口', excerptStart: 0, lineLength: 7, ranges: [{ start: 2, end: 4 }, { start: 5, end: 7 }],
  });
  assert.equal(report.matches[1].line, 2);
  const next = await searchStory(f.client, { gameName, query: '渡口', offset: 2, limit: 2 });
  assert.deepEqual(next.matches.map(row => [row.path, row.column]), [['game/scene/章/后记.txt', 5]]);
  assert.equal(next.totalMatches, 4);
  const past = await searchStory(f.client, { gameName, query: '渡口', offset: 20 });
  assert.deepEqual(past.matches, []);
  assert.equal(past.totalLines, 3);
  const legacy = await searchStory(f.client, { gameName, query: '结束' });
  assert.deepEqual(legacy.matches.map(row => [row.line, row.column]), [[3, 5]]);
});

test('paging refuses a different saved search even when the hit count stays at 52', async () => {
  const rows = Array.from({ length: 53 }, (_, i) => 'say:约定 编号' + String(i + 1).padStart(3, '0') + ';');
  const sources = { 'start.txt': rows.slice(0, 52).join('\n') };
  const { client } = fixture(sources);
  const query = { gameName, query: '约定' };
  const first = await searchStory(client, query);
  const continued = { ...query, expectedSearchRevision: first.searchRevision, offset: 50 };
  assert.deepEqual((await searchStory(client, continued)).matches.map(hit => hit.excerpt), rows.slice(50, 52));
  sources['start.txt'] = rows.slice(1).join('\n');
  await assert.rejects(searchStory(client, continued), rejects('SEARCH_CHANGED'));
  await assert.rejects(searchStory(client, { ...continued, offset: 0 }), rejects('SEARCH_CHANGED'));
  const restarted = await searchStory(client, query);
  assert.equal(restarted.totalLines, first.totalLines);
  assert.notEqual(restarted.searchRevision, first.searchRevision);
  assert.equal(restarted.matches.at(-1).excerpt, rows[50]);
});

test('search preserves original Unicode offsets and metacharacters, including astral case pairs and literal spaces', async () => {
  const f = fixture({ 'start.txt': 'İ😀Aa  [.*]|\\$  𐐀𐐨' });
  const find = (query, options) => searchStory(f.client, { gameName, query, ...options });
  const folded = await find('a');
  assert.deepEqual(folded.matches[0].ranges, [{ start: 3, end: 4 }, { start: 4, end: 5 }]);
  assert.equal((await find('a', { caseSensitive: true })).totalMatches, 1);
  const special = (await find('[.*]|\\$')).matches[0];
  assert.deepEqual(special.ranges, [{ start: 7, end: 14 }]);
  const spaces = await find('  ');
  assert.equal(spaces.totalMatches, 2);
  assert.deepEqual((await find('𐐨')).matches[0].ranges, [{ start: 16, end: 18 }, { start: 18, end: 20 }]);
  const empty = await searchStory(fixture({}).client, { gameName, query: '空' });
  assert.equal(empty.workspaceId, null);
  assert.deepEqual(empty.matches, []);
});

test('long lines retain the exact first column, bounded readable context and counts beyond the visible excerpt', async () => {
  const source = 'λ'.repeat(100) + '😀' + 'λ'.repeat(47) + 'a'.repeat(1000);
  const report = await searchStory(fixture({ 'start.txt': source }).client, { gameName, query: 'a' });
  const row = report.matches[0];
  assert.equal(row.column, 150);
  assert.equal(row.lineLength, source.length);
  assert.equal(row.matchCount, 1000);
  assert.equal(report.totalMatches, 1000);
  assert.ok(row.excerpt.length <= 320 && row.excerpt.length >= 318);
  assert.equal(row.excerpt, source.slice(row.excerptStart, row.excerptStart + row.excerpt.length));
  assert.doesNotMatch(row.excerpt, /^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/);
  assert.equal(row.excerptStart + row.ranges[0].start + 1, row.column);
  assert.ok(row.ranges.every(({ start, end }) => row.excerpt.slice(start, end) === 'a'));
});

test('search rejects catalog, workspace or source races even if the changed scene was outside the requested page', async () => {
  const sources = { 'a.txt': 'say:雨;', 'b.txt': 'say:雨;' };
  const find = options => searchStory(fixture(sources, options).client, { gameName, query: '雨', limit: 1 });
  await assert.rejects(find({ text: (file, n) => file === 'b.txt' && n === 2 ? 'end;' : sources[file] }), rejects('SCENE_CHANGED'));
  await assert.rejects(find({ workspace: (file, n) => n === 2 ? hash('different') : workspaceId }), rejects('WORKSPACE_CHANGED'));
  await assert.rejects(find({ catalog: (_dir, n, values) => ({ dirInfo: n === 2 ? values.slice(1) : values }) }), rejects('SCENE_CATALOG_CHANGED'));
  const f = fixture({});
  for (const invalid of [{ query: '' }, { query: 'a\r\nb' }, { query: 'x'.repeat(257) }, { offset: -1 }, { offset: 1.5 }, { limit: 101 }, { caseSensitive: 'true' }]) {
    assert.throws(() => searchStory(f.client, { gameName, query: '雨', ...invalid }), rejects('INVALID_ARGUMENT'));
  }
  assert.equal(f.calls.length, 0);
});

test('recursive catalog lists exact nested Chinese paths, skips dotfiles and does not read or write scenes', async () => {
  const f = fixture({ 'start.txt': 'end;', '第二章/雨夜.txt': 'end;', '.hidden.txt': 'end;', 'notes.md': 'ignored' });
  const result = await listScenes(f.client, { gameName });
  assert.deepEqual(result.scenes, [
    { path: 'game/scene/start.txt', relativePath: 'start.txt', name: 'start.txt' },
    { path: 'game/scene/第二章/雨夜.txt', relativePath: '第二章/雨夜.txt', name: '雨夜.txt' },
  ]);
  assert.equal(result.executed, false); assert.equal(f.reads.size, 0);
  assert.ok(f.calls.every(call => call.method === 'GET'));
});

test('native labels choices calls and changes produce exact saved-source reference locations', async () => {
  const f = fixture({
    'start.txt': '\uFEFF; kept\r\nchoose:(trust>=5)->回忆:recall|[trust>=5]->同行:ending|等待:merge;\r\nlabel:recall;\r\ncallScene:memory.txt;\r\njumpLabel:merge;\r\nlabel:ending;\r\nchangeScene:结局/同行.txt;\r\nlabel:merge;\r\nsay:汇合 -clear;\r\nend;',
    'memory.txt': 'say:记忆;\nreturn;', '结局/同行.txt': 'say:结局;\nend;',
  });
  const report = await inspect(f);
  assert.equal(report.workspaceId, workspaceId); assert.equal(report.executed, false);
  assert.deepEqual(report.summary, { sceneCount: 3, routeCount: 6, dialogueCount: 3, errorCount: 0, warningCount: 2 });
  assert.ok(report.routes.every(route => route.resolution === 'resolved'));
  assert.deepEqual(report.routes.filter(route => route.kind === 'choose').map(route => [route.line, route.label, route.targetLabel, route.condition]), [[2, '回忆', 'recall', '(trust>=5)'], [2, '同行', 'ending', '[trust>=5]'], [2, '等待', 'merge', undefined]]);
  assert.equal(report.routes.find(route => route.kind === 'changeScene').targetPath, 'game/scene/结局/同行.txt');
  assert.deepEqual(report.routes.filter(route => route.kind === 'choose').map(route => [route.rawTarget, route.targetLine]), [
    ['recall', 3], ['ending', 6], ['merge', 8],
  ]);
  assert.equal(report.routes.find(route => route.kind === 'changeScene').targetLine, 1);
  assert.equal(report.scenes.find(scene => scene.name === 'start.txt').labelCount, 3);
  assert.ok([...f.reads.values()].every(count => count === 2));
  assert.ok(f.calls.every(call => call.method === 'GET' || call.url.endsWith('/textSnapshot')));
});

test('missing entry scene, native missing targets, empty labels and duplicate labels are explicit diagnostics', async () => {
  const f = fixture({ 'other.txt': 'label:twice;\nlabel:twice;\nlabel:;\nchoose:甲:twice|乙:missing|坏:;\ncallScene:absent.txt;\nchangeScene:;\nend;' });
  const report = await inspect(f);
  const codes = new Set(report.diagnostics.map(item => item.code));
  for (const code of ['ENTRY_SCENE_MISSING', 'EMPTY_LABEL', 'DUPLICATE_LABEL', 'AMBIGUOUS_LABEL_TARGET', 'LABEL_TARGET_MISSING', 'SCENE_TARGET_MISSING', 'INVALID_ROUTE_TARGET']) assert.ok(codes.has(code), code);
  assert.equal(report.routes.find(item => item.targetLabel === 'twice').resolution, 'ambiguous');
  assert.ok(report.diagnostics.every(item => item.path.startsWith('game/scene/') && item.line >= 1));
});

test('dynamic routes, dynamic labels, external targets and advanced source remain unknown without execution', async () => {
  const f = fixture({ 'start.txt': 'label:{route};\njumpLabel:later;\ncallScene:{next}.txt;\nchangeScene:https://example.invalid/a.txt;\ncustomPlugin:opaque;\nend;' });
  const report = await inspect(f);
  assert.equal(report.summary.errorCount, 0);
  assert.deepEqual(report.routes.map(route => route.resolution), ['unknown', 'dynamic', 'unknown']);
  assert.deepEqual(report.routes.map(route => [route.rawTarget, route.targetLine]), [
    ['later', undefined], ['{next}.txt', undefined], ['https://example.invalid/a.txt', undefined],
  ]);
  for (const code of ['DYNAMIC_LABEL', 'LABEL_TARGET_UNCERTAIN', 'DYNAMIC_ROUTE_TARGET', 'EXTERNAL_SCENE_TARGET', 'AMBIGUOUS_OR_UNREGISTERED_COMMAND']) assert.ok(report.diagnostics.some(item => item.code === code), code);
  assert.ok(f.calls.every(call => new URL(call.url).hostname === '127.0.0.1'));
});

test('static scene targets are relative to game/scene, not the caller folder or a stripped prefix', async () => {
  const f = fixture({ 'start.txt': 'callScene:chapter/start.txt;', 'chapter/start.txt': 'callScene:./child.txt;\ncallScene:game/scene/child.txt;\nchangeScene:../outside.txt;', 'child.txt': 'return;' });
  const report = await inspect(f);
  const nested = report.routes.filter(route => route.sourcePath === 'game/scene/chapter/start.txt');
  assert.equal(nested[0].targetPath, 'game/scene/child.txt'); assert.equal(nested[0].resolution, 'resolved');
  assert.equal(nested[1].targetPath, 'game/scene/game/scene/child.txt'); assert.equal(nested[1].resolution, 'missing');
  assert.equal(nested[2].resolution, 'invalid');
});

test('scene references normalize nested parent segments inside the scene catalog', async () => {
  const f = fixture({ 'start.txt': 'callScene:章节/内页/.././../ending.txt;\nchoose:结账:章节/../ending.txt;\nchangeScene:章节/../absent.txt;\nchangeScene:章节/../../outside.txt;',
    'ending.txt': 'say:完成;\nend;' });
  const report = await inspect(f);
  assert.deepEqual(report.routes.map(({ resolution, targetPath }) => [resolution, targetPath]), [
    ['resolved', 'game/scene/ending.txt'], ['resolved', 'game/scene/ending.txt'],
    ['missing', 'game/scene/absent.txt'], ['invalid', undefined],
  ]);
});

test('dot-containing choose targets follow native scene dispatch instead of being assumed to be labels', async () => {
  const f = fixture({ 'start.txt': 'choose:错误:label.with.dot|继续:plain;\nlabel:label.with.dot;\nlabel:plain;\nend;' });
  const report = await inspect(f);
  assert.equal(report.routes[0].resolution, 'invalid');
  assert.equal(report.routes[1].resolution, 'resolved');
});

test('choice extraction follows native URL truncation, first-arrow use and escaped delimiters', async () => {
  const source = 'choose:外链:https://example.invalid/a.txt|保底:done;\nchoose:(trust>1)->左:done->ignored|保底:done;\nchoose:路\\|口\\:旁:done|保底:done;\nlabel:done;\nend;';
  const native = await loadNative();
  const choices = native.parseNative(source).filter(sentence => sentence.commandRaw === 'choose');
  assert.equal(choices[0].content, '外链:https|保底:done', 'native parser consumes only the first two colon-separated fields');
  const report = await inspect(fixture({ 'start.txt': source }));
  assert.equal(report.routes[0].targetLabel, 'https'); assert.equal(report.routes[0].resolution, 'missing');
  assert.equal(report.routes[2].targetLabel, 'done'); assert.equal(report.routes[2].resolution, 'resolved');
  assert.ok(report.diagnostics.some(issue => issue.code === 'CHOICE_SUFFIX_IGNORED'));
  assert.equal(report.routes[4].label, '路\\|口\\:旁'); assert.equal(report.routes[4].targetLabel, 'done');
  assert.equal(report.routes[4].resolution, 'resolved');
});

test('an unsupported choice prefix is disclosed instead of being claimed as a runtime condition', async () => {
  const report = await inspect(fixture({ 'start.txt': 'choose:trust>1->左:done|保底:done;\nlabel:done;\nend;' }));
  assert.ok(report.diagnostics.some(issue => issue.code === 'CHOICE_CONDITION_IGNORED'));
  assert.ok(report.routes.every(route => route.resolution === 'resolved'));
});

test('an empty catalog returns an explicit missing entry diagnostic and no invented workspace identity', async () => {
  const report = await inspect(fixture({}));
  assert.equal(report.workspaceId, null); assert.equal(report.summary.sceneCount, 0);
  assert.equal(report.diagnostics[0].code, 'ENTRY_SCENE_MISSING');
});

test('mixed workspace snapshots and workspace changes during recheck refuse the whole report', async () => {
  for (const workspace of [(file) => file === 'b.txt' ? hash('other') : workspaceId, (_file, read) => read === 2 ? hash('other') : workspaceId]) {
    const f = fixture({ 'start.txt': 'end;', 'b.txt': 'end;' }, { workspace });
    await assert.rejects(inspect(f), rejects('WORKSPACE_CHANGED'));
  }
});

test('source and catalog races are detected before returning a report', async () => {
  await assert.rejects(inspect(fixture({ 'start.txt': 'end;' }, { text: (_file, read) => read === 2 ? 'say:changed;\nend;' : 'end;' })), rejects('SCENE_CHANGED'));
  await assert.rejects(inspect(fixture({ 'start.txt': 'end;' }, { catalog: (_dir, count, values) => ({ dirInfo: count === 2 ? [...values, { name: 'new.txt', isDir: false }] : values }) })), rejects('SCENE_CATALOG_CHANGED'));
});

test('malformed source snapshots never produce an inspection result', async () => {
  for (const snapshot of [value => ({ ...value, revision: '0'.repeat(64) }), value => ({ ...value, workspaceId: undefined }), value => ({ ...value, text: 'bad\0text' })]) {
    await assert.rejects(inspect(fixture({ 'start.txt': 'end;' }, { snapshot })), error => ['INVALID_SERVER_RESPONSE', 'INVALID_SOURCE'].includes(error.code));
  }
});

test('catalog traversal, encoded paths, duplicate/case-conflicting entries and malformed metadata are refused', async () => {
  for (const dirInfo of [[{ name: '..', isDir: true }], [{ name: '%252e%252e', isDir: true }], [{ name: 'a/b', isDir: false }], [{ name: 'a.txt', isDir: 'false' }], [{ name: 'a.txt', isDir: false }, { name: 'A.txt', isDir: false }]]) {
    const f = fixture({}, { catalog: () => ({ dirInfo }) });
    await assert.rejects(listScenes(f.client, { gameName }), rejects('INVALID_SERVER_RESPONSE'));
  }
  await assert.rejects(listScenes(fixture({}, { catalog: () => ({ dirInfo: null }) }).client, { gameName }), rejects('INVALID_SERVER_RESPONSE'));
});

test('unsafe game and entry paths are refused without HTTP', async () => {
  const f = fixture({});
  for (const name of ['../x', 'bad%252fescape', '.hidden']) assert.throws(() => listScenes(f.client, { gameName: name }), rejects('INVALID_PATH'));
  assert.throws(() => inspectStory(f.client, { gameName, entryPath: '../start.txt' }), rejects('INVALID_PATH'));
  assert.equal(f.calls.length, 0);
});

test('scene-count and depth bounds stop recursive catalogs', async () => {
  const tooMany = fixture({}, { catalog: () => ({ dirInfo: Array.from({ length: 513 }, (_, i) => ({ name: `scene${i}.txt`, isDir: false })) }) });
  await assert.rejects(listScenes(tooMany.client, { gameName }), rejects('INSPECTION_LIMIT'));
  const tooDeep = fixture({}, { catalog: () => ({ dirInfo: [{ name: 'nested', isDir: true }] }) });
  await assert.rejects(listScenes(tooDeep.client, { gameName }), rejects('INSPECTION_LIMIT'));
  assert.equal(tooDeep.calls.length, 17);
});

test('large source and route counts respect bounded output work', async () => {
  await assert.rejects(inspect(fixture({ 'start.txt': '\n'.repeat(100000) })), rejects('INSPECTION_LIMIT'));
  await assert.rejects(inspect(fixture({ 'start.txt': 'jumpLabel:done;\n'.repeat(10001) + 'label:done;' })), rejects('INSPECTION_LIMIT'));
});

test('snapshot requests use at most four concurrent requests and all revisions are rechecked', async () => {
  const f = fixture(Object.fromEntries(Array.from({ length: 11 }, (_, i) => [i ? `s${i}.txt` : 'start.txt', 'end;'])), { delay: true });
  const report = await inspect(f); assert.equal(report.summary.sceneCount, 11);
  assert.equal(f.maximumActive, 4); assert.ok([...f.reads.values()].every(count => count === 2));
});

test('whole-operation deadline rejects even a transport that ignores abort, and aborts the shared signal', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let signal;
  const inspector = createStoryInspector({ request: (_client, _route, _body, context) => { signal = context.signal; return new Promise(() => {}); }, existingGame: value => value, validLiteralSegment: value => typeof value === 'string' && !!value, fail: (code, message) => { throw new AuthorToolError(code, message); }, AuthorToolError });
  const pending = inspector.listScenes({}, { gameName });
  t.mock.timers.tick(STORY_INSPECTION_LIMITS.timeoutMs);
  await assert.rejects(pending, rejects('INSPECTION_TIMEOUT')); assert.equal(signal.aborted, true);
});

test('capability limits and read operation arrays are copies, not mutable implementation policy', () => {
  const capabilities = getCapabilities();
  for (const name of ['listScenes', 'inspectStory', 'runStory']) assert.ok(capabilities.readOperations.includes(name));
  const before = [...capabilities.readOperations];
  capabilities.readOperations.length = 0;
  assert.deepEqual(getCapabilities().readOperations, before);
  capabilities.limits.storyInspection.maxScenes = 99999;
  assert.equal(getCapabilities().limits.storyInspection.maxScenes, 512);
});

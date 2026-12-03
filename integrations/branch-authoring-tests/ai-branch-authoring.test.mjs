import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadConditionalRuntimeHarness } from './conditional-runtime-harness.mjs';

const load = name => import(pathToFileURL(path.join(process.env.BRANCH_AUTHORING_BUNDLE, name + '.mjs')));
const { readAiBranchAuthoring, validateAiBranchDraft, writeAiBranchAuthoring } = await load('aiAuthoring');
const { SceneDocument } = await load('document');
const { nativeRanges } = await load('native');
const { parseAiBranch } = await load('aiProtocol');

const choose = 'choose:留下:stay|[ticket==1]->回家:home|告辞:leave';
const labeled = line => [line, 'label:stay;', 'label:home;', 'label:leave;'].join('\r\n');
const policy = () => ({
  scope: '只判断对邀请的回应。',
  context: '渡船即将靠岸。',
  clarify: '你有什么打算？',
  routes: [
    { id: 'help', target: 'stay', intent: '留下帮忙。' },
    { id: 'decline', target: 'home', intent: '先回家。' },
  ],
});

test('configuring, updating and removing a policy touches only the argument in the identified choose statement', () => {
  const head = '\uFEFFfuturePlugin:opaque -x=nil; 原样保留\r\n; @makenovel-node old-choice\r\n';
  const line = choose + '  -defaultChoose=02 -legacy=raw=value  ; 注释中 -aiBranch=something';
  const source = head + labeled(line);
  const initial = writeAiBranchAuthoring(source, 2, policy());
  assert.ok(initial.startsWith(head + choose + '  -defaultChoose=02 -legacy=raw=value -aiBranch='));
  assert.ok(initial.endsWith(source.slice(source.indexOf('  ; 注释'))));
  assert.deepEqual(readAiBranchAuthoring(initial, 2).config, policy());

  const next = policy();
  next.scope = '请仅选择已知路线。';
  const edited = writeAiBranchAuthoring(initial, 2, next);
  assert.equal(edited, initial.replace(policy().scope, next.scope));
  assert.equal(writeAiBranchAuthoring(edited, 2, next), edited);
  assert.equal(writeAiBranchAuthoring(edited, 2, null), source);
});

test('explicit application registers only an unregistered choice and is a single undoable document edit', async () => {
  const original = '\uFEFF' + labeled(choose + '; 店主备注');
  let disk = { text: original, revision: 'a'.repeat(64) };
  const storage = { read: () => null, write() {}, clear() {} };
  const transport = {
    read: async () => disk,
    async save(text, revision) {
      assert.equal(revision, disk.revision);
      return disk = { text, revision: 'b'.repeat(64) };
    },
  };
  const document = new SceneDocument(transport, storage);
  await document.load();
  const updated = writeAiBranchAuthoring(original, 0, policy());
  assert.equal(updated.match(/@makenovel-node/g).length, 1);
  assert.match(updated, /; 店主备注; @makenovel-node node-[\w-]+\r\n/);
  document.edit(updated, { resyncControls: true });
  assert.equal(disk.text, original);
  assert.equal(document.undo(), true);
  assert.equal(document.getSnapshot().text, original);
  assert.equal(document.redo(), true);
  assert.equal(document.getSnapshot().text, updated);
  assert.equal(await document.save(), true);
  const reopened = new SceneDocument(transport, storage);
  await reopened.load();
  assert.deepEqual(readAiBranchAuthoring(reopened.getSnapshot().text, 0).config, policy());
});

test('native options expose missing, ambiguous, cross-scene and duplicate destinations while retaining fixed-only options', () => {
  const source = [
    'choose:渡\\|口\\:东岸:stay|[ticket==1]->回家:home|日志:archive|明天:next.txt|辞行:exit|另一个出口:exit|未知标签:lost;',
    'label:stay;', 'label:home;', 'label:archive;', 'label:archive;', 'label:exit;',
  ].join('\n');
  const model = readAiBranchAuthoring(source, 0);
  assert.deepEqual(model.choices.slice(0, 2), [{ text: '渡|口:东岸', target: 'stay' }, { text: '回家', target: 'home' }]);
  assert.deepEqual(model.choices.map(route => Boolean(route.reason)), [false, false, true, true, true, true, true]);
  assert.match(model.choices[2].reason, /重名/);
  assert.match(model.choices[4].reason, /同一/);
  assert.match(model.choices[6].reason, /找不到/);
  assert.equal(validateAiBranchDraft(policy(), model.choices), null);
  assert.equal(nativeRanges(writeAiBranchAuthoring(source, 0, policy()))[0].content, nativeRanges(source)[0].content);
});

test('valid shape and outdated target can be repaired without dropping source-only data', () => {
  const original = policy();
  original.routes[0].target = 'oldLabel';
  const source = labeled(choose + ' -aiBranch = ' + JSON.stringify(original) + '  -defaultChoose=02;');
  const read = readAiBranchAuthoring(source, 0);
  assert.deepEqual(read.config, original);
  assert.equal(read.problem, undefined);
  assert.match(validateAiBranchDraft(original, read.choices), /不可用/);
  const updated = writeAiBranchAuthoring(source, 0, policy());
  assert.ok(updated.includes(' -aiBranch = ' + JSON.stringify(policy()) + '  -defaultChoose=02;'));
});

test('unknown JSON fields, malformed data, duplicate policies and explicit source folds stay untouched', () => {
  const valid = JSON.stringify(policy());
  const future = JSON.stringify({ ...policy(), other: 'keep' });
  for (const arg of [' -aiBranch=' + future, ' -aiBranch=broken', ' -aiBranch=' + valid + ' -aiBranch=' + valid, '\\\n -aiBranch=' + valid]) {
    const source = labeled(choose + arg + ';');
    assert.ok(readAiBranchAuthoring(source, 0).problem);
    assert.throws(() => writeAiBranchAuthoring(source, 0, policy()));
    assert.throws(() => writeAiBranchAuthoring(source, 0, null));
  }
  assert.throws(() => readAiBranchAuthoring(labeled(choose + ';'), 1), /选择语句/);
});

test('normal folded choices support adding, replacing and removing an indented policy while retaining comments, identities and options', () => {
  const draft = policy();
  const rows = ['choose:留下:stay', '  |[ticket==1]->回家:home', '  |告辞:leave', '  -defaultChoose=02'];
  const head = rows.join('\r\n');
  const tail = '; 原注释 @makenovel-node folded';
  const source = labeled(head + tail);
  const added = writeAiBranchAuthoring(source, 0, draft);
  assert.ok(added.startsWith(head + ' -aiBranch='));
  assert.equal(nativeRanges(added)[0].endLine, 3);
  assert.equal(writeAiBranchAuthoring(added, 0, null), source);

  const separate = labeled(head + '\r\n   -aiBranch=' + JSON.stringify(draft) + tail);
  const updated = structuredClone(draft);
  updated.context = '用户可输入 pre-concat 或 -concat。';
  const changed = writeAiBranchAuthoring(separate, 0, updated);
  assert.deepEqual(readAiBranchAuthoring(changed, 0).config, updated);
  assert.equal(nativeRanges(changed)[0].endLine, 4);
  assert.ok(changed.startsWith(head + '\r\n   -aiBranch='));
  assert.equal(writeAiBranchAuthoring(changed, 0, null), source);

  const middle = labeled(rows.slice(0, -1).join('\r\n') + '\r\n   -aiBranch=' + JSON.stringify(draft) + '\r\n' + rows.at(-1) + tail);
  assert.equal(writeAiBranchAuthoring(middle, 0, null), source);
});

test('author-side limits match the runtime and include the encoded raw argument budget', () => {
  const source = labeled(choose + ';');
  const { choices } = readAiBranchAuthoring(source, 0);
  const boundary = policy();
  boundary.scope = '甲'.repeat(800); boundary.context = '乙'.repeat(2400); boundary.clarify = '丙'.repeat(240);
  boundary.routes.forEach(route => route.intent = '丁'.repeat(240));
  assert.equal(validateAiBranchDraft(boundary, choices), null);
  const raw = nativeRanges(writeAiBranchAuthoring(source, 0, boundary))[0].args.find(arg => arg.key === 'aiBranch').value;
  assert.deepEqual(parseAiBranch(raw, ['stay', 'home', 'leave']), boundary);
  for (const mutate of [
    d => d.scope = ' ', d => d.context += '乙', d => d.clarify += '问', d => d.routes[1].intent += '丁',
    d => d.routes.pop(), d => d.routes[0].id = '1bad', d => d.routes[1].id = d.routes[0].id,
    d => d.routes[1].target = 'stay', d => d.context = ';'.repeat(2400),
  ]) {
    const draft = structuredClone(boundary);
    mutate(draft);
    assert.ok(validateAiBranchDraft(draft, choices));
    assert.throws(() => writeAiBranchAuthoring(source, 0, draft));
  }
});

test('actual player interpolation and native choose recover authored punctuation and keep fixed-only and disabled alternatives', async () => {
  const draft = policy();
  draft.context = '甲; B -when=false / C\\D / {ticket} / $& / "引用" / A|B\n第二行';
  const source = labeled(choose + ';');
  const authored = writeAiBranchAuthoring(source, 0, draft);
  const harness = await loadConditionalRuntimeHarness();
  try {
    harness.reset(new Map([['game/scene/start.txt', authored]]));
    harness.h.stage.GameVar.ticket = 0;
    // Observe props passed by production choose to the React host boundary.
    harness.h.render = node => node?.props;
    await harness.advance();
    assert.deepEqual(harness.h.tree.config, draft);
    assert.deepEqual(harness.h.tree.getCandidates().map(route => route.id), ['help']);
    assert.deepEqual(harness.h.tree.getOptions().map(route => [route.text, route.enabled]), [
      ['留下', true], ['回家', false], ['告辞', true],
    ]);
  } finally {
    harness.dispose();
  }
});

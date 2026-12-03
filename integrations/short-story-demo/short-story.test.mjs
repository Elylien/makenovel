import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { shortStoryFiles, generateShortStory, AUTHOR_EDITS, ROUTE_CASES, STORY_TITLE } from './generate.mjs';
import { originalFiles, REPO } from '../stage-demo/generate.mjs';
import { verifyGame } from '../game-manifest/manifest.mjs';
import { createClient, diagnoseScene, inspectStory, createProposal, reviewProposal } from '../author-tools/author-tools.mjs';
import { loadNative } from '../author-tools/load-native.mjs';

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const draft = shortStoryFiles('short-story-test');
const sources = [...draft].filter(([name]) => name.startsWith('game/scene/'));
const native = await loadNative();
function clientFor(files) {
  return createClient({ fetchImpl: async (url, init) => {
    const parsed = new URL(url);
    let result;
    if (parsed.pathname.endsWith('/textSnapshot')) {
      const request = JSON.parse(init.body), text = files.get(request.path);
      assert.equal(typeof text, 'string');
      result = { text, revision: hash(text), workspaceId: hash('isolated-short-story-workspace') };
    } else {
      assert.ok(parsed.pathname.includes('/readGameAssets/'), 'No writes or unrelated endpoints allowed');
      const directory = parsed.pathname.split('/readGameAssets/')[1].split('/').slice(1).map(decodeURIComponent).join('/') + '/';
      const entries = new Map();
      for (const filename of files.keys()) if (filename.startsWith(directory)) {
        const remainder = filename.slice(directory.length), [name] = remainder.split('/');
        entries.set(name, { name, isDir: remainder.includes('/') });
      }
      result = { dirInfo: [...entries.values()] };
    }
    return new Response(JSON.stringify(result), { headers: { 'Content-Type': 'application/json' } });
  } });
}

test('production parser and inspection bind three scenes, two choices, nineteen dialogues and every static target', async () => {
  assert.equal(sources.length, 3);
  const report = await inspectStory(clientFor(draft), { gameName: 'short-story-test' });
  assert.deepEqual(report.summary, { sceneCount: 3, routeCount: 5, dialogueCount: 19, errorCount: 0, warningCount: 0 });
  assert.equal(report.executed, false);
  assert.equal(report.scenes.reduce((sum, scene) => sum + scene.choiceCount, 0), 2);
  const identities = new Set();
  for (const [filename, text] of sources) {
    assert.ok(text.startsWith('\uFEFF;'));
    assert.doesNotMatch(text.replaceAll('\r\n', ''), /[\r\n]/);
    const diagnosis = await diagnoseScene(text);
    assert.equal(diagnosis.analysis.valid, true, filename);
    for (const node of diagnosis.nodes) { assert.ok(node.nodeId); assert.ok(!identities.has(node.nodeId)); identities.add(node.nodeId); }
    for (const sentence of native.parseNative(text)) {
      const category = ({ changeBg: 'background', changeFigure: 'figure' })[sentence.commandRaw];
      if (category) assert.ok(draft.has(`game/${category}/${sentence.content}`), sentence.content);
    }
  }
  assert.equal(identities.size, 36);
});

test('each ending explicitly terminates and the four planned combinations describe two distinct complete endings', () => {
  assert.deepEqual(ROUTE_CASES.map(item => [...item.choices]), [[1, 1], [1, 2], [2, 1], [2, 2]]);
  for (const route of ROUTE_CASES) {
    const ending = native.parseNative(draft.get(route.endingPath)).filter(item => item.commandRaw !== 'comment' && !item.isLineBreakHolder);
    assert.equal(ending.at(-1).commandRaw, 'end');
    assert.equal(ending.filter(item => item.commandRaw === 'say').length, 4);
    assert.ok(draft.get('game/scene/start.txt').includes(route.firstChoiceCheckpoint));
    assert.ok(draft.get(route.endingPath).includes(`【${route.endingTitle}】`));
  }
});

test('production proposals revise exactly the three agreed dialogue bodies and preserve all identities and unrelated bytes', async () => {
  for (const edit of AUTHOR_EDITS) {
    const before = draft.get(edit.path);
    const proposal = await createProposal(clientFor(draft), { gameName: 'short-story-test', path: edit.path,
      operations: [{ type: 'patchDialogue', nodeId: edit.nodeId, text: edit.after }] });
    assert.equal(proposal.proposedText, before.replace(edit.before, edit.after));
    assert.equal(proposal.baseText, before);
    const reviewed = await reviewProposal(proposal);
    assert.equal(reviewed.proposalHash, proposal.proposalHash);
    const beforeNodes = (await diagnoseScene(before)).nodes.map(item => item.nodeId);
    assert.deepEqual((await diagnoseScene(proposal.proposedText)).nodes.map(item => item.nodeId), beforeNodes);
    assert.equal(draft.get(edit.path), before, 'Proposal creation must not change the prepared Map');
  }
});

test('backgrounds are original local vectors, reused figures are byte-exact and sound is intentionally absent', () => {
  const originals = originalFiles('short-story-test');
  for (const name of ['lin-neutral.svg', 'yu-neutral.svg']) assert.equal(draft.get(`game/figure/${name}`), originals.get(`game/figure/${name}`));
  const backgrounds = [...draft].filter(([name]) => name.startsWith('game/background/'));
  assert.equal(new Set(backgrounds.map(([, value]) => hash(value))).size, 3);
  for (const [name, value] of draft) if (name.endsWith('.svg')) assert.doesNotMatch(value, /<(?:script|image|foreignObject)|(?:href\s*=|url\s*\()/i, name);
  assert.ok(![...draft.keys()].some(name => /\.(wav|ogg|mp3)$/i.test(name)));
  assert.match(draft.get('game/config.txt'), /Title_bgm:none;/);
  assert.throws(() => shortStoryFiles('bad;injection'), /INVALID_GAME_KEY/);
});

test('fresh generation seals exact draft bytes, records origin and creates independent identities without replacing existing work', async () => {
  const parent = await fs.mkdtemp(path.join(REPO, '.scratch/short-story-'));
  const target = path.join(parent, 'new-author', 'games', 'before-the-light');
  const result = await generateShortStory(target);
  assert.equal(result.title, STORY_TITLE);
  assert.equal(result.sealedGameFiles, 14);
  assert.equal((await verifyGame(target)).manifestHash, result.manifestHash);
  const receiptBytes = await fs.readFile(path.join(target, 'short-story-receipt.json'));
  for (const file of result.preparedFiles) {
    const bytes = await fs.readFile(path.join(target, file.path));
    assert.equal(hash(bytes), file.sha256);
    assert.equal(bytes.length, file.bytes);
  }
  const credits = await fs.readFile(path.join(target, 'ASSET-CREDITS.txt'), 'utf8');
  assert.match(credits, /Not hand-drawn/);
  assert.match(credits, /Sound is intentionally absent/);
  await assert.rejects(generateShortStory(target), /OUTPUT_EXISTS/);
  assert.deepEqual(await fs.readFile(path.join(target, 'short-story-receipt.json')), receiptBytes);
  const file = path.join(parent, 'keep.txt'); await fs.writeFile(file, 'old bytes');
  await assert.rejects(generateShortStory(file), /OUTPUT_EXISTS/);
  assert.equal(await fs.readFile(file, 'utf8'), 'old bytes');
  const another = await generateShortStory(path.join(parent, 'another'));
  assert.notEqual(another.projectId, result.projectId);
  assert.notEqual(another.gameKey, result.gameKey);
});

test('generation rejects a linked ancestor before creating a child project', async () => {
  const parent = await fs.mkdtemp(path.join(REPO, '.scratch/short-story-link-'));
  const actual = path.join(parent, 'actual'), linked = path.join(parent, 'linked');
  await fs.mkdir(actual); await fs.symlink(actual, linked, process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(generateShortStory(path.join(linked, 'nested', 'project')), error => error.code === 'UNSAFE_PATH');
  assert.deepEqual(await fs.readdir(actual), []);
});

test('CLI refuses unsupported or incomplete options before creating output', () => {
  for (const args of [[], ['--output'], ['--unknown', 'new-story']]) {
    const result = spawnSync(process.execPath, ['integrations/short-story-demo/generate.mjs', ...args], { cwd: REPO, encoding: 'utf8' });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Usage:/);
    assert.equal(result.stdout, '');
  }
});

// These run the real CLI processes and native contracts. The temporary HTTP server
// below is an explicit protocol fixture, not a running Terre service or GUI.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdir, mkdtemp, readFile, writeFile, rm, access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const cli = fileURLToPath(new URL('./cli.mjs', import.meta.url));
const scratch = path.join(root, '.scratch');
const hash = text => createHash('sha256').update(text, 'utf8').digest('hex');
const original = '\uFEFF; 只给CLI使用的临时作品\r\nsay:原对白 -speaker=林; 注释 ; @makenovel-node first\r\nend:; @makenovel-node ending\r\n';
const gameName = 'isolated-cli-fixture';
const scenePath = 'game/scene/start.txt';

async function run(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cli, ...args], { cwd: root, windowsHide: true, shell: false });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk; });
    child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
    const timeout = setTimeout(() => { child.kill(); reject(new Error('CLI fixture exceeded 20 seconds.')); }, 20_000);
    child.once('error', error => { clearTimeout(timeout); reject(error); });
    child.once('close', code => { clearTimeout(timeout); resolve({ code, stdout, stderr }); });
  });
}

function success(result) {
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stderr, '');
  return JSON.parse(result.stdout);
}

function refusal(result, code) {
  assert.equal(result.code, 1);
  assert.equal(result.stdout, '');
  const output = JSON.parse(result.stderr);
  assert.equal(output.error.code, code);
  return output;
}

async function fixture(t, source = original) {
  await mkdir(scratch, { recursive: true });
  const directory = await mkdtemp(path.join(scratch, 'author-tools-cli-'));
  t.after(async () => {
    const relative = path.relative(scratch, directory);
    assert.ok(relative && !relative.startsWith('..') && !path.isAbsolute(relative));
    await rm(directory, { recursive: true, force: true });
  });
  let text = source;
  const workspaceId = hash('isolated CLI protocol fixture');
  const requests = [];
  const saves = [];
  const server = createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) body += chunk;
    const payload = body ? JSON.parse(body) : null;
    requests.push({ url: request.url, headers: request.headers, body: payload });
    let status = 200;
    let output;
    if (request.url === '/api/userData/status' && request.method === 'GET') {
      output = { configRoot: 'E:/isolated-cli/config', activeUserDataRoot: 'E:/isolated-cli/author', isPortable: false };
    } else if (request.url === '/api/manageGame/gameList' && request.method === 'GET') {
      output = [{ name: '临时协议作品', dir: gameName }];
    } else if (request.url === '/api/manageGame/textSnapshot' && request.method === 'POST') {
      assert.equal(payload.gameName, gameName);
      assert.equal(payload.path, scenePath);
      output = { text, revision: hash(text), workspaceId };
    } else if (request.url === '/api/manageGame/authorAssets' && request.method === 'POST') {
      assert.deepEqual(payload,{ gameName, category:'figure', scope:'moves' });
      output = { schemaVersion:1, gameName, category:'figure', workspaceId, moves:[], coverage:'move-history' };
    } else if (request.url === '/api/manageGame/authorAssetReferences' && request.method === 'POST') {
      output = { schemaVersion: 1, workspaceId, gameName, scenesScanned: 1, references: [{
        category: 'background', path: null, expression: '{weather}.png', status: 'dynamic',
        scenePath, line: 4, command: 'changeBg', raw: 'changeBg:{weather}.png;', sceneRevision: hash(text),
      }] };
    } else if (request.url === '/api/manageGame/authorAssetChange' && request.method === 'POST') {
      const { operation, path: target, contentBase64, mode } = payload;
      const bytes = contentBase64 && Buffer.from(contentBase64, 'base64');
      output = { schemaVersion: 1, workspaceId, gameName, operation, path: target, planHash: hash('media change'),
        current: { size: 5, revision: hash('prior') }, replacement: bytes ? { size: bytes.length, revision: hash(bytes) } : null,
        impacts: [], blockers: [], canCommit: true, committed: mode === 'commit', requiresReseal: mode === 'commit' };
      if (operation === 'move' || operation === 'undo-move') {
        output.destination = payload.destination || 'game/background/新 封面.jpg';
        output.moveId = payload.moveId || (mode === 'commit' ? hash('move') : null);
        output.files = [{ path: 'game/config.txt', before: hash('before'), after: hash('after') }];
      } else if (operation === 'move-folder' || operation === 'move-batch') {
        const folder = operation === 'move-folder';
        output.kind = folder ? 'folder' : 'batch';
        output.destination = payload.destination ?? payload.mappings[0].destination;
        const list = folder ? [{ path: target + '/x.jpg', destination: payload.destination + '/x.jpg' }] : payload.mappings;
        output.mappings = list.map(item => ({...item, size: 1, revision: hash(item.path)}));
        output.current = { size: list.length, revision: hash(JSON.stringify(output.mappings)) };
        output.moveId = mode === 'commit' ? hash('batch') : null;
        output.files = [];
        output.directories = { create: folder ? [payload.destination] : [], remove: folder ? [target] : [] };
      }
    } else if (request.url === '/api/manageGame/saveTextSnapshot' && request.method === 'POST') {
      saves.push(payload);
      if (payload.expectedRevision !== hash(text) || payload.expectedWorkspaceId !== workspaceId) {
        status = 409;
        output = { code: 'REVISION_CONFLICT', message: 'Protocol fixture revision mismatch.' };
      } else {
        text = payload.text;
        output = { text, revision: hash(text), workspaceId };
      }
    } else {
      status = 404;
      output = { code: 'FIXTURE_UNEXPECTED_ENDPOINT', message: request.url };
    }
    response.writeHead(status, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify(output));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve());
    server.closeAllConnections();
  }));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const operationsFile = path.join(directory, 'operations.json');
  const proposalFile = path.join(directory, 'proposal.json');
  await writeFile(operationsFile, JSON.stringify([{ type: 'patchDialogue', nodeId: 'first', text: '工具审阅后的对白🌧️' }]), 'utf8');
  const propose = ['propose', '--origin', origin, '--game', gameName, '--path', scenePath, '--operations', operationsFile, '--out', proposalFile];
  return { directory, origin, operationsFile, proposalFile, propose, requests, saves, get text() { return text; } };
}

test('CLI capabilities are structured JSON and do not require a service', async () => {
  const capabilities = success(await run(['capabilities']));
  assert.ok(capabilities.operations.includes('patchDialogue'));
  assert.equal(capabilities.transport, 'existing-loopback-terre-api');
});

test('CLI discovery and all command help forms are usable offline and describe input/output effects', async () => {
  const manifest = success(await run(['discover']));
  const top = success(await run(['--help']));
  assert.deepEqual(Object.keys(top.commands), Object.keys(manifest.commands));
  for (const name of Object.keys(manifest.commands)) {
    const help = success(await run([name, '--help']));
    assert.equal(help.command, name);
    assert.deepEqual(help.options, manifest.commands[name].options);
  }
  assert.deepEqual(success(await run(['help', 'commit'])), success(await run(['commit', '--help'])));
  refusal(await run(['help', 'unknown-command']), 'INVALID_ARGUMENT');
  refusal(await run(['source', '--help', '--game', 'unused']), 'INVALID_ARGUMENT');
});

test('CLI schema emits standalone JSON contracts and rejects unknown schema names', async () => {
  const listing = success(await run(['schema']));
  for (const name of listing.schemas) {
    const schema = success(await run(['schema', '--name', name]));
    assert.equal(schema.$schema, 'https://json-schema.org/draft/2020-12/schema');
    assert.ok(schema.title.includes(name));
  }
  refusal(await run(['schema', '--name', 'nonexistent']), 'INVALID_ARGUMENT');
});

test('CLI asset-references prints the saved scene location and target expression', async t => {
  const f = await fixture(t, '; 次日天气\r\n\r\nlabel:morning;\r\nchangeBg:{weather}.png;\r\n');
  const report = success(await run(['asset-references', '--origin', f.origin, '--game', gameName]));
  assert.equal(report.scenesScanned, 1);
  assert.deepEqual(report.references[0], { category: 'background', path: null, expression: '{weather}.png', status: 'dynamic',
    scenePath, line: 4, command: 'changeBg', raw: 'changeBg:{weather}.png;', sceneRevision: hash(f.text) });
  assert.deepEqual(f.requests.map(({ url, body }) => ({ url, body })), [{ url: '/api/manageGame/authorAssetReferences', body: { gameName } }]);
});

test('CLI can request move history without scanning a large directory', async t => {
  const f = await fixture(t);
  const args = ['asset-catalog', '--origin', f.origin, '--game', gameName, '--category','figure','--scope','moves'];
  const report = success(await run(args));
  assert.equal(report.coverage,'move-history');
  assert.deepEqual(report.moves,[]);
  assert.equal(report.assets,undefined);
  assert.equal(f.requests.length,1);
});

test('CLI asset-change selects same-format bytes and sends the plan hash only for commit', async t => {
  const f = await fixture(t), workspace = hash('isolated CLI protocol fixture');
  const file = path.join(f.directory, '新封面.JPEG');
  const bytes = Buffer.from([255, 216, 255, 224]);
  await writeFile(file, bytes);
  const base = ['asset-change', '--origin', f.origin, '--game', gameName, '--workspace', workspace, '--path', 'game/background/封面.jpg'];
  const replace = [...base, '--operation', 'replace', '--file', file];
  const plan = success(await run([...replace, '--mode', 'preview']));
  const commit = success(await run([...replace, '--mode', 'commit', '--plan-hash', plan.planHash]));
  assert.equal(commit.requiresReseal, true);
  assert.equal(f.requests[0].body.contentBase64, bytes.toString('base64'));
  assert.equal(f.requests[0].body.expectedPlanHash, undefined);
  assert.equal(f.requests[1].body.expectedPlanHash, plan.planHash);
  refusal(await run([...base, '--operation', 'delete', '--file', file, '--mode', 'preview']), 'INVALID_ARGUMENT');
  refusal(await run([...base, '--operation', 'replace', '--file', file + '.png', '--mode', 'preview']), 'INVALID_ARGUMENT');
  refusal(await run([...base, '--operation', 'delete', '--mode', 'commit']), 'INVALID_ARGUMENT');
  assert.equal(f.requests.length, 2);
});

test('CLI accepts explicit JSON pairs, exact reviewed batch commits and folder paths', async t => {
  const f = await fixture(t), workspace = hash('isolated CLI protocol fixture');
  const base = ['asset-change', '--origin', f.origin, '--game', gameName, '--workspace', workspace];
  const file = path.join(f.directory, '清单 #%.json');
  const mappings = ['1','2'].map(name => ({ path: 'game/figure/'+name+'.png', destination: 'game/figure/新 图#1%/'+name+'.png' }));
  await writeFile(file, '\uFEFF' + JSON.stringify(mappings));
  const batch = [...base, '--operation','move-batch','--file',file];
  const plan = success(await run([...batch, '--mode','preview']));
  const result = success(await run([...batch, '--mode','commit','--plan-hash',plan.planHash]));
  assert.equal(result.moveId,hash('batch'));
  assert.deepEqual(f.requests[0].body.mappings,mappings);
  assert.equal(f.requests[1].body.path,mappings[0].path);
  assert.equal(f.requests[1].body.expectedPlanHash,plan.planHash);
  const tree = [...base,'--operation','move-folder','--path','game/background/原图','--to','game/background/新图'];
  assert.equal(success(await run([...tree,'--mode','preview'])).kind,'folder');
  refusal(await run([...tree,'--file',file,'--mode','preview']),'INVALID_ARGUMENT');
  refusal(await run([...batch,'--path',mappings[1].path,'--mode','preview']),'INVALID_ARGUMENT');
  await writeFile(file,JSON.stringify([mappings[0],mappings[0]]));
  refusal(await run([...batch,'--mode','preview']),'INVALID_ARGUMENT');
  assert.equal(f.requests.length,3);
});

test('CLI move uses the original asset path for a separately reviewed undo', async t => {
  const f = await fixture(t), workspace = hash('isolated CLI protocol fixture');
  const base = ['asset-change', '--origin', f.origin, '--game', gameName, '--workspace', workspace, '--path', 'game/background/封面.jpg'];
  const target = 'game/background/新 封面.jpg';
  const move = [...base, '--operation', 'move', '--to', target];
  const plan = success(await run([...move, '--mode', 'preview']));
  const done = success(await run([...move, '--mode', 'commit', '--plan-hash', plan.planHash]));
  assert.equal(f.requests[1].body.destination, target);
  assert.equal(done.moveId, hash('move'));
  const undo = [...base, '--operation', 'undo-move', '--move-id', done.moveId];
  const back = success(await run([...undo, '--mode', 'preview']));
  assert.equal(back.files[0].path, 'game/config.txt');
  success(await run([...undo, '--mode', 'commit', '--plan-hash', back.planHash]));
  assert.equal(f.requests[3].body.moveId, done.moveId);
  assert.equal(f.requests[3].body.destination, undefined);
  refusal(await run([...base, '--operation', 'move', '--mode', 'preview']), 'INVALID_ARGUMENT');
  refusal(await run([...move, '--mode', 'preview', '--move-id', done.moveId]), 'INVALID_ARGUMENT');
  refusal(await run([...undo, '--mode', 'preview', '--to', target]), 'INVALID_ARGUMENT');
  assert.equal(f.requests.length, 4);
});

test('CLI doctor checks one selected HTTP service and source without mutating fixture source', async t => {
  const f = await fixture(t);
  const before = f.text;
  const result = success(await run(['doctor', '--origin', f.origin, '--game', gameName, '--path', scenePath]));
  assert.equal(result.origin, f.origin);
  assert.equal(result.source.revision, hash(before));
  assert.equal(result.source.path, scenePath);
  assert.equal(result.readOnly, true);
  assert.equal(f.text, before);
  assert.equal(f.saves.length, 0);
  const requests = f.requests.length;
  refusal(await run(['doctor', '--origin', f.origin, '--path', scenePath]), 'INVALID_ARGUMENT');
  assert.equal(f.requests.length, requests);
});

test('CLI refuses unknown, duplicate and incomplete options with structured errors', async () => {
  for (const args of [
    ['source', '--cookie', 'secret'],
    ['source', '--game', gameName, '--game', 'other'],
    ['source', '--game'],
    ['unknown-command'],
  ]) refusal(await run(args), 'INVALID_ARGUMENT');
});

test('CLI local diagnosis preserves UTF-8 BOM/raw positions and labels itself unexecuted', async t => {
  const f = await fixture(t);
  const filename = path.join(f.directory, 'source.txt');
  const source = '\uFEFFsay:中文🌧️; @makenovel-node first\r\n';
  await writeFile(filename, source, 'utf8');
  const result = success(await run(['diagnose', '--file', filename]));
  assert.equal(result.analysis.valid, true);
  assert.equal(result.analysis.blocks[0].raw, source.slice(0, -2));
  assert.equal(result.analysis.blocks[0].range.start.offset, 0);
  assert.equal(result.executed, false);
  assert.equal(f.requests.length, 0);
  assert.equal(await readFile(filename, 'utf8'), source);
});

test('CLI rejects invalid UTF-8 and malformed JSON before HTTP or output creation', async t => {
  const f = await fixture(t);
  const invalidUtf8 = path.join(f.directory, 'invalid-utf8.txt');
  await writeFile(invalidUtf8, Buffer.from([0xc3, 0x28]));
  refusal(await run(['diagnose', '--file', invalidUtf8]), 'INVALID_UTF8');
  await writeFile(f.operationsFile, '[{"type":', 'utf8');
  refusal(await run(f.propose), 'INVALID_JSON');
  assert.equal(f.requests.length, 0);
  assert.equal(f.saves.length, 0);
  await assert.rejects(access(f.proposalFile), { code: 'ENOENT' });
});

test('CLI proposal output is exclusive and preserves an existing artifact without a source write', async t => {
  const f = await fixture(t);
  const retained = '作者保留的旧提案；不得覆盖\r\n';
  await writeFile(f.proposalFile, retained, 'utf8');
  refusal(await run(f.propose), 'EEXIST');
  assert.equal(await readFile(f.proposalFile, 'utf8'), retained);
  assert.equal(f.text, original);
  assert.equal(f.saves.length, 0);
});

test('CLI serialized proposal is reviewed locally and committed once through HTTP with exact guards', async t => {
  const f = await fixture(t);
  const proposed = success(await run(f.propose));
  assert.equal(proposed.committed, false);
  const proposal = JSON.parse(await readFile(f.proposalFile, 'utf8'));
  assert.equal(proposed.proposalHash, proposal.proposalHash);
  assert.equal(f.text, original);
  assert.equal(f.saves.length, 0);
  const readsBeforeReview = f.requests.length;
  const review = success(await run(['review', '--proposal', f.proposalFile]));
  assert.equal(review.proposalHash, proposal.proposalHash);
  assert.equal(f.requests.length, readsBeforeReview);
  const validation = success(await run(['validate', '--origin', f.origin, '--proposal', f.proposalFile]));
  assert.equal(validation.valid, true);
  assert.equal(f.saves.length, 0);
  refusal(await run(['commit', '--origin', f.origin, '--proposal', f.proposalFile]), 'REVIEW_HASH_REQUIRED');
  assert.equal(f.saves.length, 0);
  const commitArgs = ['commit', '--origin', f.origin, '--proposal', f.proposalFile, '--review-hash', review.proposalHash];
  const receipt = success(await run(commitArgs));
  assert.equal(receipt.committed, true);
  assert.equal(receipt.requiresReseal, true);
  assert.equal(receipt.revision, hash(f.text));
  assert.equal(f.text, original.replace('原对白', '工具审阅后的对白🌧️'));
  assert.deepEqual(f.saves, [{ gameName, path: scenePath, text: proposal.proposedText, expectedRevision: hash(original), expectedWorkspaceId: proposal.workspaceId }]);
  refusal(await run(commitArgs), 'REVISION_CONFLICT');
  assert.equal(f.saves.length, 1);
  assert.equal(await readFile(f.proposalFile, 'utf8'), JSON.stringify(proposal, null, 2) + '\n');
  for (const request of f.requests) {
    assert.equal(request.headers.origin, f.origin);
    assert.equal(request.headers.authorization, undefined);
    assert.equal(request.headers.cookie, undefined);
  }
});

async function storyFixture(t, mutate = false) {
  const requests = [], reads = new Map();
  const sources = {
    'game/scene/start.txt': 'choose:(trust>2)->回忆:memory|继续:done;\nlabel:memory;\ncallScene:chapter/memory.txt;\njumpLabel:done;\nlabel:done;\nend;',
    'game/scene/chapter/memory.txt': 'callScene:missing.txt;\nreturn;',
  };
  const server = createServer(async (request, response) => {
    let body = ''; for await (const chunk of request) body += chunk;
    const payload = body ? JSON.parse(body) : null;
    requests.push({ url: request.url, method: request.method, body: payload });
    let output;
    if (request.url === `/api/manageGame/readGameAssets/${gameName}/game/scene`) output = { dirInfo: [{ name: 'start.txt', isDir: false }, { name: 'chapter', isDir: true }] };
    else if (request.url === `/api/manageGame/readGameAssets/${gameName}/game/scene/chapter`) output = { dirInfo: [{ name: 'memory.txt', isDir: false }] };
    else if (request.url === '/api/manageGame/textSnapshot' && Object.hasOwn(sources, payload?.path)) {
      const count = (reads.get(payload.path) ?? 0) + 1; reads.set(payload.path, count);
      const text = sources[payload.path] + (mutate && count > 1 ? '\n; changed during inspection' : '');
      output = { text, revision: hash(text), workspaceId: hash('CLI story fixture') };
    } else {
      response.writeHead(404, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ code: 'UNEXPECTED_ENDPOINT', message: request.url })); return;
    }
    response.writeHead(200, { 'Content-Type': 'application/json' }); response.end(JSON.stringify(output));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve, reject) => { server.close(error => error ? reject(error) : resolve()); server.closeAllConnections(); }));
  return { requests, reads, origin: `http://127.0.0.1:${server.address().port}` };
}

test('CLI scenes recursively lists saved scene metadata using only catalog reads', async t => {
  const f = await storyFixture(t);
  const result = success(await run(['scenes', '--origin', f.origin, '--game', gameName]));
  assert.deepEqual(result.scenes.map(scene => scene.path), ['game/scene/chapter/memory.txt', 'game/scene/start.txt']);
  assert.equal(result.executed, false);
  assert.equal(f.requests.length, 2); assert.ok(f.requests.every(request => request.method === 'GET'));
});

test('CLI search-story parses literal queries, boolean flags and numeric pages against the saved-source API', async t => {
  const f = await storyFixture(t);
  const common = ['search-story', '--origin', f.origin, '--game', gameName];
  const report = success(await run([...common, '--query', 'LABEL', '--case-sensitive', 'false', '--offset', '1', '--limit', '1']));
  assert.equal(report.totalLines, 3);
  assert.equal(report.totalMatches, 3);
  assert.deepEqual(report.matches.map(row => [row.path, row.line, row.column]), [[scenePath, 4, 5]]);
  assert.equal(success(await run([...common, '--query', 'LABEL', '--search-revision', report.searchRevision])).totalLines, 3);
  refusal(await run([...common, '--query', 'LABEL', '--case-sensitive', 'true', '--search-revision', report.searchRevision]), 'SEARCH_CHANGED');
  const none = success(await run([...common, '--query', 'LABEL', '--case-sensitive', 'true']));
  assert.equal(none.totalMatches, 0);
  assert.equal(success(await run([...common, '--query', '--help'])).query, '--help');
  const before = f.requests.length;
  for (const flag of [['--case-sensitive', 'yes'], ['--offset', '-1'], ['--limit', '2e1']]) {
    refusal(await run([...common, '--query', '标签', ...flag]), 'INVALID_ARGUMENT');
  }
  assert.equal(f.requests.length, before);
  assert.ok(f.requests.every(request => request.method === 'GET' || request.url === '/api/manageGame/textSnapshot'));
});

test('CLI inspect returns content errors as an unexecuted report and rechecks every saved revision', async t => {
  const f = await storyFixture(t);
  const result = success(await run(['inspect', '--origin', f.origin, '--game', gameName, '--entry', scenePath]));
  assert.equal(result.entryPath, scenePath); assert.equal(result.summary.sceneCount, 2);
  assert.equal(result.summary.errorCount, 1); assert.equal(result.summary.warningCount, 1);
  assert.ok(result.diagnostics.some(issue => issue.code === 'SCENE_TARGET_MISSING' && issue.path === 'game/scene/chapter/memory.txt' && issue.line === 1));
  assert.equal(result.executed, false); assert.equal(result.consistency, 'rechecked-snapshots-and-catalog-not-atomic');
  assert.deepEqual([...f.reads.values()], [2, 2]);
  assert.ok(f.requests.every(request => request.method === 'GET' || request.url === '/api/manageGame/textSnapshot'));
});

test('CLI inspect reports revision races as structured errors without partial stdout or writes', async t => {
  const f = await storyFixture(t, true);
  refusal(await run(['inspect', '--origin', f.origin, '--game', gameName]), 'SCENE_CHANGED');
  assert.ok(f.requests.every(request => request.method === 'GET' || request.url === '/api/manageGame/textSnapshot'));
});

test('CLI story commands reject unknown flags and invalid entry paths before accessing HTTP', async t => {
  const f = await storyFixture(t);
  refusal(await run(['scenes', '--origin', f.origin, '--game', gameName, '--path', scenePath]), 'INVALID_ARGUMENT');
  refusal(await run(['inspect', '--origin', f.origin, '--game', gameName, '--entry', '../start.txt']), 'INVALID_PATH');
  assert.equal(f.requests.length, 0);
});

test('CLI run-story reads a JSON plan, reports choice-required, and reruns to completion without saving', async t => {
  const local = await fixture(t), f = await storyFixture(t);
  const plan = path.join(local.directory, 'route-plan.json');
  const input = { gameName, initialVariables: { trust: 0 }, maxSteps: 64 };
  await writeFile(plan, JSON.stringify(input), 'utf8');
  const waiting = success(await run(['run-story', '--origin', f.origin, '--plan', plan]));
  assert.equal(waiting.status, 'choice-required'); assert.deepEqual(waiting.pendingChoice.options.map(option => option.text), ['继续']);
  await writeFile(plan, JSON.stringify({ ...input, choices: [1] }), 'utf8');
  const completed = success(await run(['run-story', '--origin', f.origin, '--plan', plan]));
  assert.equal(completed.status, 'completed'); assert.equal(completed.reason, 'end');
  assert.ok(f.requests.every(request => request.method === 'GET' || request.url === '/api/manageGame/textSnapshot'));
  assert.equal(local.saves.length, 0);
});

test('CLI run-story reports changed snapshots and malformed plans as stderr errors with no partial route report', async t => {
  const local = await fixture(t), f = await storyFixture(t, true);
  const plan = path.join(local.directory, 'route-plan.json');
  await writeFile(plan, JSON.stringify({ gameName, initialVariables: { trust: 0 }, choices: [1] }), 'utf8');
  refusal(await run(['run-story', '--origin', f.origin, '--plan', plan]), 'SCENE_CHANGED');
  await writeFile(plan, JSON.stringify({ gameName, maxSteps: -1 }), 'utf8');
  refusal(await run(['run-story', '--origin', f.origin, '--plan', plan]), 'INVALID_RUN_INPUT');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { fork } from 'node:child_process';
import { randomUUID } from 'node:crypto';

const root = fileURLToPath(new URL('../../', import.meta.url));
const terreRoot = path.join(root, 'vendor/WebGAL_Terre/packages/terre2');
const require = createRequire(path.join(terreRoot, 'package.json'));
const source = path.join(terreRoot, 'src/Modules/webgal-fs/text-file-transaction.ts');
const tsNode = require.resolve('ts-node/register/transpile-only');
process.env.TS_NODE_PROJECT = path.join(terreRoot, 'tsconfig.json');
require(tsNode);
const { TextFileTransactions } = require(source);
const runRoot = path.join(root, '.scratch/fault-recovery-tests', `run-${Date.now()}-${randomUUID()}`);
await fs.mkdir(runRoot, { recursive: true });
console.log(`Real filesystem fixtures retained: ${runRoot}`);
const original = '\uFEFF; Round22 原文\r\n角色:旧对白;\r\n';
const game = '中文 作品';
const scene = 'game/scene/中文 剧本.txt';

async function fixture(name) {
  const gamesRoot = path.join(runRoot, name);
  const target = path.join(gamesRoot, game, scene);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, original, 'utf8');
  const lock = path.join(path.dirname(target), `.${path.basename(target)}.makenovel.lock`);
  return { gamesRoot, target, lock, game, scene, text: '角色:已完成的新对白;\r\n', source, tsNode, terreRoot };
}

function writer(t, fixture, settings = {}) {
  const child = fork(fileURLToPath(new URL('./transaction-worker.cjs', import.meta.url)), [JSON.stringify({ ...fixture, ...settings })], {
    execArgv: [], cwd: terreRoot, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  let stderr = '';
  child.stderr.on('data', data => { stderr += data; });
  const messages = [];
  const listeners = new Set();
  child.on('message', message => { messages.push(message); for (const notify of listeners) notify(message); });
  const completed = new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('close', code => resolve({ code, messages, stderr, pid: child.pid }));
  });
  t.after(() => { if (child.connected) child.disconnect(); });
  return {
    child, messages, completed,
    until(type) {
      const existing = messages.find(message => message.type === type);
      if (existing) return Promise.resolve(existing);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => { listeners.delete(notify); reject(new Error(`Missing ${type}: ${stderr}`)); }, 15000);
        const notify = message => { if (message.type === type) { clearTimeout(timer); listeners.delete(notify); resolve(message); } };
        listeners.add(notify);
      });
    },
  };
}
function response(result) {
  assert.equal(result.code, 0, result.stderr);
  const value = result.messages.find(message => message.type === 'result');
  assert.ok(value, 'worker returned a result');
  return value;
}

test('crash before atomic rename retains complete original bytes and the next process safely reclaims its dead claim', async t => {
  const f = await fixture('before-rename');
  const crashed = await writer(t, f, { mode: 'before-rename' }).completed;
  assert.equal(crashed.code, 81);
  assert.deepEqual(await fs.readFile(f.target), Buffer.from(original, 'utf8'));
  const claims = await fs.readdir(f.lock);
  assert.equal(claims.length, 1);
  assert.match(claims[0], new RegExp(`^claim-v1-${crashed.pid}-`));
  const temporary = (await fs.readdir(path.dirname(f.target))).filter(name => name.endsWith('.tmp'));
  assert.equal(temporary.length, 1);
  assert.equal(await fs.readFile(path.join(path.dirname(f.target), temporary[0]), 'utf8'), f.text);
  const recovered = response(await writer(t, f).completed);
  assert.equal(recovered.status, 200);
  assert.equal(await fs.readFile(f.target, 'utf8'), f.text);
  await assert.rejects(fs.stat(f.lock), { code: 'ENOENT' });
  assert.equal(await fs.readFile(path.join(path.dirname(f.target), temporary[0]), 'utf8'), f.text, 'orphaned data is preserved for inspection');
});

test('crash after atomic rename retains committed bytes, rejects the old revision, and permits a new save after recovery', async t => {
  const f = await fixture('after-rename');
  const transaction = new TextFileTransactions(() => f.gamesRoot, 500);
  const before = await transaction.read(game, scene);
  assert.equal((await writer(t, f, { mode: 'after-rename' }).completed).code, 82);
  assert.equal(await fs.readFile(f.target, 'utf8'), f.text);
  await assert.rejects(transaction.save(game, scene, 'stale', before.revision), error => error.getResponse().code === 'REVISION_CONFLICT');
  const now = await transaction.read(game, scene);
  await transaction.save(game, scene, `${f.text}; 恢复完成\r\n`, now.revision);
  await assert.rejects(fs.stat(f.lock), { code: 'ENOENT' });
});

test('two simultaneous reclaimers and new writers serialize after a real owner crash', async t => {
  const f = await fixture('two-reclaimers');
  assert.equal((await writer(t, f, { mode: 'before-rename' }).completed).code, 81);
  const a = writer(t, f, { text: '角色:恢复者 A;', criticalDelay: 100, retryConflicts: true });
  const b = writer(t, f, { text: '角色:恢复者 B;', criticalDelay: 100, retryConflicts: true });
  let active = 0;
  let overlap = false;
  for (const candidate of [a, b]) candidate.child.on('message', message => {
    if (message.type === 'enter') { active++; if (active > 1) overlap = true; }
    if (message.type === 'leave') active--;
  });
  const results = await Promise.all([a.completed, b.completed]);
  assert.deepEqual(results.map(result => response(result).status), [200, 200]);
  assert.equal(overlap, false);
  assert.equal(active, 0);
  await assert.rejects(fs.stat(f.lock), { code: 'ENOENT' });
});

test('concurrent first claims with delayed ticket publication never enter together', async t => {
  for (let round = 0; round < 3; round++) {
    const f = await fixture(`first-claims-${round}`);
    const workers = Array.from({ length: 4 }, (_, index) => writer(t, f, {
      mode: 'barrier-ticket', text: `角色:writer ${index};`, retryConflicts: true, criticalDelay: 60,
    }));
    let active = 0;
    let overlap = false;
    for (const candidate of workers) candidate.child.on('message', message => {
      if (message.type === 'enter') { active++; if (active > 1) overlap = true; }
      if (message.type === 'leave') active--;
    });
    await Promise.all(workers.map(candidate => candidate.until('choosing')));
    workers.forEach(candidate => candidate.child.send({ type: 'proceed' }));
    const results = await Promise.all(workers.map(candidate => candidate.completed));
    await fs.writeFile(path.join(f.gamesRoot, 'writer-results.json'), JSON.stringify(results, null, 2));
    const responses = results.map(response);
    assert.deepEqual(responses.map(result => result.status), [200, 200, 200, 200],
      `round ${round} writer failures: ${JSON.stringify(responses.filter(result => result.status !== 200))}`);
    assert.equal(overlap, false, `critical-section overlap in round ${round}`);
    assert.equal(active, 0);
    await assert.rejects(fs.stat(f.lock), { code: 'ENOENT' });
  }
});

test('a visible but empty live claim cannot be skipped while its owner is publishing', async t => {
  const f = await fixture('empty-live-claim');
  const active = writer(t, f, { mode: 'pause-empty-claim' });
  await active.until('empty-claim');
  const contender = response(await writer(t, f, { lockWaitMs: 150 }).completed);
  assert.equal(contender.detail.code, 'WRITE_LOCKED');
  assert.equal(await fs.readFile(f.target, 'utf8'), original);
  assert.equal((await fs.readdir(f.lock)).length, 1);
  active.child.send({ type: 'proceed' });
  assert.equal(response(await active.completed).status, 200);
});

test('a live owner inside the transaction is never reclaimed or overwritten', async t => {
  const f = await fixture('active-owner');
  const active = writer(t, f, { mode: 'hold-rename', ownerUUID: 'ffffffff-ffff-4fff-afff-ffffffffffff' });
  await active.until('holding');
  const initialClaims = await fs.readdir(f.lock);
  const contender = writer(t, f, { lockWaitMs: 150, ownerUUID: '00000000-0000-4000-a000-000000000000',
    transientClaimFailure: { operation: 'unlink', count: 1 } });
  const nextTicket = await contender.until('ticket');
  const activeTicket = await active.until('ticket');
  assert.equal(nextTicket.ticket, activeTicket.ticket + 1, 'a new claim takes a later ticket even with an earlier UUID');
  const blocked = await contender.completed;
  assert.equal(response(blocked).detail.code, 'WRITE_LOCKED');
  assert.ok(!blocked.messages.some(message => message.type === 'injected-claim-failure'), 'never attempts to unlink a live owner');
  if (process.platform !== 'win32') {
    const denied = await writer(t, f, { transientClaimFailure: { operation: 'readFile', count: 2 } }).completed;
    assert.equal(response(denied).detail.code, 'TEXT_FILE_IO_ERROR');
    assert.equal(denied.messages.filter(message => message.type === 'injected-claim-failure').length, 1);
  }
  assert.deepEqual(await fs.readdir(f.lock), initialClaims);
  assert.equal(await fs.readFile(f.target, 'utf8'), original);
  active.child.send({ type: 'release' });
  assert.equal(response(await active.completed).status, 200);
});

test('crashes during initial claim or ticket publication leave recoverable partial records', async t => {
  for (const [mode, exitCode] of [['crash-empty-claim', 83], ['crash-ticket-publication', 84], ['crash-partial-claim', 85]]) {
    const f = await fixture(mode);
    const crashed = await writer(t, f, { mode }).completed;
    assert.equal(crashed.code, exitCode);
    const [claim] = await fs.readdir(f.lock);
    assert.equal(await fs.readFile(path.join(f.lock, claim), 'utf8'), mode === 'crash-partial-claim' ? '{"version":1,' : '');
    assert.equal(await fs.readFile(f.target, 'utf8'), original);
    assert.equal(response(await writer(t, f).completed).status, 200);
    await assert.rejects(fs.stat(f.lock), { code: 'ENOENT' });
  }
});

test('a last owner removing the empty directory before new registration causes a safe retry', async t => {
  const f = await fixture('directory-removal-race');
  const next = writer(t, f, { mode: 'directory-removed-before-claim' });
  await next.until('before-claim');
  assert.deepEqual(await fs.readdir(f.lock), []);
  await fs.rmdir(f.lock);
  next.child.send({ type: 'proceed' });
  assert.equal(response(await next.completed).status, 200);
  assert.equal(await fs.readFile(f.target, 'utf8'), f.text);
  await assert.rejects(fs.stat(f.lock), { code: 'ENOENT' });
});

test('unknown legacy lock files remain untouched while reads stay available', async () => {
  const f = await fixture('legacy-lock');
  await fs.writeFile(f.lock, 'legacy or external owner');
  const transaction = new TextFileTransactions(() => f.gamesRoot, 100);
  const snapshot = await transaction.read(game, scene);
  await assert.rejects(transaction.save(game, scene, f.text, snapshot.revision), error => error.getResponse().code === 'WRITE_LOCKED');
  assert.equal(await fs.readFile(f.lock, 'utf8'), 'legacy or external owner');
  assert.equal(await fs.readFile(f.target, 'utf8'), original);
});

test('a complete unknown-version record from a dead PID is preserved instead of guessed as a recoverable claim', async t => {
  const f = await fixture('unknown-dead-claim');
  const crashed = await writer(t, f, { mode: 'before-rename' }).completed;
  assert.equal(crashed.code, 81);
  const [filename] = await fs.readdir(f.lock);
  const claim = path.join(f.lock, filename);
  const record = JSON.parse(await fs.readFile(claim, 'utf8'));
  record.version = 99;
  const raw = JSON.stringify(record);
  await fs.writeFile(claim, raw);
  const transaction = new TextFileTransactions(() => f.gamesRoot, 100);
  const snapshot = await transaction.read(game, scene);
  await assert.rejects(transaction.save(game, scene, f.text, snapshot.revision), error => error.getResponse().code === 'WRITE_LOCKED');
  assert.equal(await fs.readFile(claim, 'utf8'), raw);
  assert.equal(await fs.readFile(f.target, 'utf8'), original);
});

test('an unknown record and a live or reused PID fail closed without deleting its claim', async () => {
  for (const kind of ['unknown', 'live-pid']) {
    const f = await fixture(kind);
    await fs.mkdir(f.lock);
    const name = kind === 'unknown' ? 'future-format.json' : `claim-v1-${process.pid}-${randomUUID()}.json`;
    const claim = path.join(f.lock, name);
    await fs.writeFile(claim, 'unrecognized or incomplete data');
    const transaction = new TextFileTransactions(() => f.gamesRoot, 100);
    const snapshot = await transaction.read(game, scene);
    await assert.rejects(transaction.save(game, scene, f.text, snapshot.revision), error => error.getResponse().code === 'WRITE_LOCKED');
    assert.equal(await fs.readFile(claim, 'utf8'), 'unrecognized or incomplete data');
    assert.equal(await fs.readFile(f.target, 'utf8'), original);
  }
});

test('real Windows read-only failure retains bytes, releases its claim, and allows retry', { skip: process.platform !== 'win32' }, async () => {
  const f = await fixture('read-only');
  const transaction = new TextFileTransactions(() => f.gamesRoot, 500);
  const snapshot = await transaction.read(game, scene);
  await fs.chmod(f.target, 0o444);
  try {
    await assert.rejects(transaction.save(game, scene, f.text, snapshot.revision), error => error.getResponse().code === 'TEXT_FILE_IO_ERROR');
    assert.equal(await fs.readFile(f.target, 'utf8'), original);
    await assert.rejects(fs.stat(f.lock), { code: 'ENOENT' });
  } finally { await fs.chmod(f.target, 0o666); }
  await transaction.save(game, scene, f.text, snapshot.revision);
  assert.equal(await fs.readFile(f.target, 'utf8'), f.text);
});

test('Windows delete-pending reads and deletions retry only the dead owner path and complete recovery', { skip: process.platform !== 'win32' }, async t => {
  for (const operation of ['unlink', 'readFile']) {
    const f = await fixture(`transient-${operation}`);
    assert.equal((await writer(t, f, { mode: 'before-rename' }).completed).code, 81);
    const result = await writer(t, f, { transientClaimFailure: { operation, count: 2 } }).completed;
    assert.equal(response(result).status, 200);
    assert.equal(result.messages.filter(message => message.type === 'injected-claim-failure').length, 2);
    assert.equal(await fs.readFile(f.target, 'utf8'), f.text);
    await assert.rejects(fs.stat(f.lock), { code: 'ENOENT' });
  }
});

test('Windows read sharing failures never skip or remove a live writer claim', { skip: process.platform !== 'win32' }, async t => {
  for (const count of [2, 1000000]) {
    const f = await fixture(`live-claim-read-${count}`);
    const owner = writer(t, f, { mode: 'hold-rename' });
    await owner.until('holding');
    const [filename] = await fs.readdir(f.lock);
    const claim = path.join(f.lock, filename);
    const originalClaim = await fs.readFile(claim);
    const result = await writer(t, f, {
      lockWaitMs: 400, transientClaimFailure: { operation: 'readFile', count },
    }).completed;
    const outcome = response(result);
    const injections = result.messages.filter(message => message.type === 'injected-claim-failure');
    assert.ok(injections.length > 1, JSON.stringify(outcome));
    if (count === 2) {
      assert.equal(injections.length, 2);
      assert.equal(outcome.detail.code, 'WRITE_LOCKED');
      assert.ok(result.messages.some(message => message.type === 'ticket'));
    } else {
      assert.equal(outcome.status, 403);
      assert.equal(outcome.detail.ioCode, 'EPERM');
      assert.ok(outcome.at - injections[0].at < 1500, 'read errors respect the original lock deadline');
    }
    assert.deepEqual(await fs.readdir(f.lock), [filename]);
    assert.deepEqual(await fs.readFile(claim), originalClaim);
    assert.equal(await fs.readFile(f.target, 'utf8'), original);
    owner.child.send({ type: 'release' });
    assert.equal(response(await owner.completed).status, 200);
    assert.equal(await fs.readFile(f.target, 'utf8'), f.text);
    await assert.rejects(fs.stat(f.lock), { code: 'ENOENT' });
  }
});

test('persistent dead-claim access denial has a deadline and preserves both the claim and original source', { skip: process.platform !== 'win32' }, async t => {
  const f = await fixture('permanent-dead-claim-denial');
  assert.equal((await writer(t, f, { mode: 'before-rename' }).completed).code, 81);
  const [filename] = await fs.readdir(f.lock);
  const claim = path.join(f.lock, filename);
  const originalClaim = await fs.readFile(claim);
  const result = await writer(t, f, { lockWaitMs: 120, transientClaimFailure: { operation: 'unlink', count: 1000000 } }).completed;
  const failed = response(result);
  assert.equal(failed.detail.code, 'TEXT_FILE_IO_ERROR');
  assert.equal(failed.detail.ioCode, 'EPERM');
  const injections = result.messages.filter(message => message.type === 'injected-claim-failure');
  assert.ok(injections.length > 1);
  assert.ok(failed.at - injections[0].at < 1500, 'retries are bounded by the lock deadline');
  assert.deepEqual(await fs.readFile(claim), originalClaim);
  assert.equal(await fs.readFile(f.target, 'utf8'), original);
  assert.equal(response(await writer(t, f).completed).status, 200);
});

test('owned-claim release retries are bounded, and a permanent post-commit failure remains recoverable', { skip: process.platform !== 'win32' }, async t => {
  for (const count of [2, 1000000]) {
    const f = await fixture(`owned-release-${count}`);
    const result = await writer(t, f, { ownClaimReleaseFailures: count }).completed;
    const outcome = response(result);
    const injections = result.messages.filter(message => message.type === 'injected-own-release-failure');
    assert.equal(await fs.readFile(f.target, 'utf8'), f.text);
    if (count === 2) {
      assert.equal(outcome.status, 200);
      assert.equal(injections.length, 2);
      await assert.rejects(fs.stat(f.lock), { code: 'ENOENT' });
    } else {
      assert.equal(outcome.detail.code, 'TEXT_FILE_IO_ERROR');
      assert.equal(outcome.detail.committed, true, 'failure reports that target bytes already committed');
      assert.ok(outcome.at - injections[0].at < 1500);
      assert.equal((await fs.readdir(f.lock)).length, 1);
      assert.equal(response(await writer(t, f).completed).status, 200);
      await assert.rejects(fs.stat(f.lock), { code: 'ENOENT' });
    }
  }
});

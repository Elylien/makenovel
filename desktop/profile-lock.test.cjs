'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { acquireProfileLock } = require('./profile-lock.cjs');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const fixtureWorkers = new Map();

const workerProgram = `
const fs = require('node:fs');
const path = require('node:path');
const config = JSON.parse(process.argv[1]);
const pauseBuffer = new Int32Array(new SharedArrayBuffer(4));
const oldReaddir = fs.readdirSync;
let paused = false;
fs.readdirSync = (...args) => {
  const result = oldReaddir(...args);
  if (config.barrier && !paused && String(args[0]).endsWith('.makenovel-desktop-claims')) {
    paused = true;
    fs.writeFileSync(config.ready, 'ready');
    const deadline = Date.now() + 10000;
    while (!fs.existsSync(config.proceed)) {
      if (Date.now() >= deadline) throw new Error('test barrier timeout');
      Atomics.wait(pauseBuffer, 0, 0, 10);
    }
  }
  return result;
};
const oldOpen = fs.openSync;
fs.openSync = (...args) => {
  const handle = oldOpen(...args);
  if (config.crashEmpty && args[1] === 'wx' && path.basename(String(args[0])).startsWith('claim-v1-')) process.exit(18);
  if (config.crashTicket && args[1] === 'w' && path.basename(String(args[0])).startsWith('claim-v1-')) process.exit(19);
  if (config.crashMarkerTemp && args[1] === 'wx' && path.basename(String(args[0])).endsWith('.tmp')) process.exit(20);
  return handle;
};
const oldLink = fs.linkSync;
fs.linkSync = (...args) => {
  if (config.competingMarker) fs.writeFileSync(args[1], JSON.stringify({ pid: process.pid, token: 'legacy-contender' }), { flag: 'wx' });
  const result = oldLink(...args);
  if (config.crashMarkerPublished) process.exit(21);
  return result;
};
const oldUnlink = fs.unlinkSync;
let unlinkFailures = config.transientUnlinks ?? 0;
fs.unlinkSync = (...args) => {
  if (unlinkFailures > 0 && path.basename(String(args[0])).startsWith('claim-v1-')) {
    unlinkFailures--;
    const error = new Error('test transient Windows delete-sharing failure');
    error.code = 'EPERM';
    throw error;
  }
  return oldUnlink(...args);
};
process.on('disconnect', () => process.exit(90));
try {
  const release = require(config.module).acquireProfileLock(config.root);
  if (config.crash) process.exit(17);
  process.send({ type: 'acquired', pid: process.pid });
  process.on('message', message => {
    if (message.type === 'release') {
      release();
      process.send({ type: 'released' }, () => process.exit(0));
    }
  });
} catch (error) {
  process.send({ type: 'refused', message: error.message }, () => process.exit(0));
}
`;

function isolatedRoot(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'makenovel-lock-recovery-'));
  fixtureWorkers.set(root, []);
  t.after(async () => {
    for (const item of fixtureWorkers.get(root)) if (item.child.connected) item.child.disconnect();
    await Promise.all(fixtureWorkers.get(root).map(item => item.completed));
    fixtureWorkers.delete(root);
    fs.rmSync(root, { recursive: true, force: true });
  });
  return root;
}
function worker(t, root, options = {}) {
  const child = spawn(process.execPath, ['-e', workerProgram, JSON.stringify({ module: require.resolve('./profile-lock.cjs'), root, ...options })],
    { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
  const messages = [];
  let stderr = '';
  child.stderr.on('data', data => { stderr += data; });
  const listeners = new Set();
  child.on('message', message => { messages.push(message); for (const listener of listeners) listener(message); });
  const completed = new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', code => resolve({ code, stderr, pid: child.pid }));
  });
  fixtureWorkers.get(root).push({ child, completed });
  function until(type) {
    const previous = messages.find(message => message.type === type);
    if (previous) return Promise.resolve(previous);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { listeners.delete(notify); reject(new Error('Missing ' + type + ': ' + stderr)); }, 15000);
      const notify = message => {
        if (message.type === type) { clearTimeout(timer); listeners.delete(notify); resolve(message); }
      };
      listeners.add(notify);
    });
  }
  return { child, messages, completed, until };
}
async function waitForFiles(files) {
  const deadline = Date.now() + 10000;
  while (!files.every(file => fs.existsSync(file))) {
    if (Date.now() >= deadline) throw new Error('Worker barrier was not reached.');
    await delay(10);
  }
}

test('a live profile lock refuses a second writer and is released only by its owner', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'makenovel-lock-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const release = acquireProfileLock(root);
  assert.throws(() => acquireProfileLock(root), /另一个/);
  release();
  const releaseAgain = acquireProfileLock(root);
  const file = path.join(root, '.makenovel-desktop-lock.json');
  const owner = JSON.parse(fs.readFileSync(file, 'utf8'));
  fs.writeFileSync(file, JSON.stringify({ ...owner, token: 'other-owner' }));
  releaseAgain();
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).token, 'other-owner');
});

test('an unreadable lock is retained for diagnosis instead of guessing ownership', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'makenovel-lock-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, '.makenovel-desktop-lock.json');
  fs.writeFileSync(file, 'unknown');
  assert.throws(() => acquireProfileLock(root), /无法读取/);
  assert.equal(fs.readFileSync(file, 'utf8'), 'unknown');
});

test('a desktop crash leaves recoverable owner records and two independent reclaimers never overlap', async t => {
  const root = isolatedRoot(t);
  const crashed = await worker(t, root, { crash: true }).completed;
  assert.equal(crashed.code, 17, crashed.stderr);
  const marker = path.join(root, '.makenovel-desktop-lock.json');
  assert.equal(JSON.parse(fs.readFileSync(marker, 'utf8')).pid, crashed.pid);
  const barrierRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'makenovel-lock-barrier-'));
  t.after(() => fs.rmSync(barrierRoot, { recursive: true, force: true }));
  const proceed = path.join(barrierRoot, 'proceed');
  const a = worker(t, root, { barrier: true, ready: path.join(barrierRoot, 'a'), proceed });
  const b = worker(t, root, { barrier: true, ready: path.join(barrierRoot, 'b'), proceed });
  await waitForFiles([path.join(barrierRoot, 'a'), path.join(barrierRoot, 'b')]);
  fs.writeFileSync(proceed, 'go');
  const acquiredDeadline = Date.now() + 10000;
  while (![...a.messages, ...b.messages].some(message => message.type === 'acquired')) {
    if (Date.now() >= acquiredDeadline) throw new Error('No contender acquired the recovered lock.');
    await delay(10);
  }
  const winnerMessage = [...a.messages, ...b.messages].find(message => message.type === 'acquired');
  const winner = winnerMessage.pid === a.child.pid ? a : b;
  const loser = winner === a ? b : a;
  const winnerMarker = fs.readFileSync(marker, 'utf8');
  const refusal = await loser.until('refused');
  assert.match(refusal.message, /另一个/);
  assert.equal(loser.messages.some(message => message.type === 'acquired'), false);
  assert.equal(fs.readFileSync(marker, 'utf8'), winnerMarker, 'loser cannot unlink or overwrite the live winner marker');
  assert.equal(JSON.parse(winnerMarker).pid, winner.child.pid);
  winner.child.send({ type: 'release' });
  assert.equal((await winner.completed).code, 0);
  assert.equal((await loser.completed).code, 0);
  assert.equal(fs.existsSync(marker), false);
  assert.equal(fs.existsSync(path.join(root, '.makenovel-desktop-claims')), false);
});

for (const phase of ['crashEmpty', 'crashTicket']) test(`a crash during ${phase} publication is recovered without guessing live ownership`, async t => {
  const root = isolatedRoot(t);
  const result = await worker(t, root, { [phase]: true }).completed;
  assert.equal(result.code, phase === 'crashEmpty' ? 18 : 19);
  const claims = path.join(root, '.makenovel-desktop-claims');
  assert.equal(fs.readdirSync(claims).length, 1);
  const release = acquireProfileLock(root);
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, '.makenovel-desktop-lock.json'), 'utf8')).pid, process.pid);
  release();
  assert.equal(fs.existsSync(claims), false);
});

test('an independent live holder is rejected immediately and its marker is untouched', async t => {
  const root = isolatedRoot(t);
  const active = worker(t, root);
  await active.until('acquired');
  const marker = path.join(root, '.makenovel-desktop-lock.json');
  const before = fs.readFileSync(marker);
  const began = Date.now();
  assert.throws(() => acquireProfileLock(root), /另一个/);
  assert.ok(Date.now() - began < 1000, 'a live marker does not enter the five-second contention wait');
  assert.deepEqual(fs.readFileSync(marker), before);
  active.child.send({ type: 'release' });
  assert.equal((await active.completed).code, 0);
});

test('unknown claims and corrupt legacy markers remain available for inspection', t => {
  const root = isolatedRoot(t);
  const claims = path.join(root, '.makenovel-desktop-claims');
  fs.mkdirSync(claims);
  const unknown = path.join(claims, 'future-format.json');
  fs.writeFileSync(unknown, 'preserve');
  assert.throws(() => acquireProfileLock(root), /未知/);
  assert.deepEqual(fs.readdirSync(claims), ['future-format.json']);
  assert.equal(fs.readFileSync(unknown, 'utf8'), 'preserve');
  const marker = path.join(root, '.makenovel-desktop-lock.json');
  fs.writeFileSync(marker, 'null');
  assert.throws(() => acquireProfileLock(root), /格式/);
  assert.equal(fs.readFileSync(marker, 'utf8'), 'null');
});

test('a live or reused PID in an incomplete claim is never reclaimed', t => {
  const root = isolatedRoot(t);
  const claims = path.join(root, '.makenovel-desktop-claims');
  fs.mkdirSync(claims);
  const record = path.join(claims, `claim-v1-${process.pid}-${randomUUID()}.json`);
  fs.writeFileSync(record, 'partial record');
  assert.throws(() => acquireProfileLock(root), /另一个/);
  assert.equal(fs.readFileSync(record, 'utf8'), 'partial record');
  assert.deepEqual(fs.readdirSync(claims), [path.basename(record)]);
});

test('a legacy JSON marker from a confirmed dead process is migrated under the new claim', async t => {
  const root = isolatedRoot(t);
  const result = await worker(t, root, { crash: true }).completed;
  assert.equal(result.code, 17);
  const claims = path.join(root, '.makenovel-desktop-claims');
  fs.rmSync(claims, { recursive: true }); // Only this test's exited fixture records.
  const marker = path.join(root, '.makenovel-desktop-lock.json');
  assert.equal(JSON.parse(fs.readFileSync(marker, 'utf8')).pid, result.pid);
  const release = acquireProfileLock(root);
  const current = JSON.parse(fs.readFileSync(marker, 'utf8'));
  assert.equal(current.pid, process.pid);
  assert.equal(fs.readdirSync(claims).length, 1);
  release();
  assert.equal(fs.existsSync(marker), false);
  assert.equal(fs.existsSync(claims), false);
});

test('a complete unknown-version claim is preserved even when its PID has exited', async t => {
  const root = isolatedRoot(t);
  const result = await worker(t, root, { crash: true }).completed;
  assert.equal(result.code, 17);
  const claims = path.join(root, '.makenovel-desktop-claims');
  const file = path.join(claims, fs.readdirSync(claims)[0]);
  const previous = JSON.parse(fs.readFileSync(file, 'utf8'));
  const unknown = JSON.stringify({ ...previous, version: 999 });
  fs.writeFileSync(file, unknown);
  const marker = path.join(root, '.makenovel-desktop-lock.json');
  const oldMarker = fs.readFileSync(marker);
  assert.throws(() => acquireProfileLock(root), /未知/);
  assert.equal(fs.readFileSync(file, 'utf8'), unknown);
  assert.deepEqual(fs.readFileSync(marker), oldMarker);
  assert.deepEqual(fs.readdirSync(claims), [path.basename(file)]);
});

for (const phase of ['crashMarkerTemp', 'crashMarkerPublished']) test(`a ${phase} crash cannot leave partial fixed-name ownership JSON`, async t => {
  const root = isolatedRoot(t);
  const result = await worker(t, root, { [phase]: true }).completed;
  assert.equal(result.code, phase === 'crashMarkerTemp' ? 20 : 21);
  const marker = path.join(root, '.makenovel-desktop-lock.json');
  if (phase === 'crashMarkerTemp') assert.equal(fs.existsSync(marker), false);
  else assert.equal(JSON.parse(fs.readFileSync(marker, 'utf8')).pid, result.pid);
  const orphanedTemporary = fs.readdirSync(root).find(name => name.endsWith('.tmp'));
  assert.ok(orphanedTemporary);
  const originalTemporaryBytes = fs.readFileSync(path.join(root, orphanedTemporary));
  const release = acquireProfileLock(root);
  assert.equal(JSON.parse(fs.readFileSync(marker, 'utf8')).pid, process.pid);
  release();
  assert.equal(fs.existsSync(marker), false);
  assert.equal(fs.existsSync(path.join(root, '.makenovel-desktop-claims')), false);
  assert.deepEqual(fs.readFileSync(path.join(root, orphanedTemporary)), originalTemporaryBytes, 'previous crash artifacts remain available for inspection');
});

test('exclusive marker publication never overwrites an older-client contender arriving during publication', async t => {
  const root = isolatedRoot(t);
  const contender = worker(t, root, { competingMarker: true });
  assert.match((await contender.until('refused')).message, /另一个/);
  assert.equal((await contender.completed).code, 0);
  const marker = path.join(root, '.makenovel-desktop-lock.json');
  assert.deepEqual(JSON.parse(fs.readFileSync(marker, 'utf8')), { pid: contender.child.pid, token: 'legacy-contender' });
  assert.deepEqual(fs.readdirSync(root), ['.makenovel-desktop-lock.json']);
});

test('transient Windows claim deletion failures are retried on the same dead-owner path', async t => {
  const root = isolatedRoot(t);
  assert.equal((await worker(t, root, { crash: true }).completed).code, 17);
  const recovered = worker(t, root, { transientUnlinks: 3 });
  await recovered.until('acquired');
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, '.makenovel-desktop-lock.json'), 'utf8')).pid, recovered.child.pid);
  recovered.child.send({ type: 'release' });
  assert.equal((await recovered.completed).code, 0);
  assert.deepEqual(fs.readdirSync(root), []);
});

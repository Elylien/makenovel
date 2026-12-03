'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const busyMessage = '此作品库已被另一个 MakeNovel 桌面实例使用，请先关闭该实例。';
const pauseBuffer = new Int32Array(new SharedArrayBuffer(4));
function isAlive(pid) {
  try { process.kill(pid, 0); return true; }
  catch (error) { return error.code !== 'ESRCH'; }
}
function unlinkClaim(file) {
  // Windows can briefly report EPERM while another reader/reclaimer closes a
  // handle to this exact immutable claim. Never broaden the deletion target.
  const deadline = Date.now() + 500;
  while (true) {
    try { fs.unlinkSync(file); return; }
    catch (error) {
      if (error.code === 'ENOENT') return;
      if (!['EPERM', 'EACCES', 'EBUSY'].includes(error.code) || Date.now() >= deadline) throw error;
      Atomics.wait(pauseBuffer, 0, 0, 10);
    }
  }
}
function readOwner(lockPath) {
  let owner;
  try {
    const stat = fs.lstatSync(lockPath);
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('not a regular marker');
    owner = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw new Error(`作品库锁文件无法读取，请核对没有其他实例后保留该文件并联系维护者：${lockPath}`);
  }
  if (!owner || !Number.isSafeInteger(owner.pid) || owner.pid < 1 || typeof owner.token !== 'string') throw new Error('作品库锁文件格式不正确。');
  return owner;
}

// Fixed-name reclamation has an ABA race: a second reclaimer can unlink a
// newly acquired marker. Independent PID+UUID claims use bakery tickets to
// serialize that operation. Retain the JSON marker for older desktop versions.
function acquireClaim(profileRoot) {
  const directory = path.join(profileRoot, '.makenovel-desktop-claims');
  const token = randomUUID();
  const filename = `claim-v1-${process.pid}-${token}.json`;
  const claimPath = path.join(directory, filename);
  const deadline = Date.now() + 5000;
  let registered = false;
  function pause() {
    if (Date.now() >= deadline) throw new Error(busyMessage);
    Atomics.wait(pauseBuffer, 0, 0, 20);
  }
  function release() {
    if (registered) {
      unlinkClaim(claimPath);
      registered = false;
    }
    // Never recursively remove a directory another process may have joined.
    try { fs.rmdirSync(directory); }
    catch (error) { if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(error.code)) throw error; }
  }
  function writeClaim(ticket, flags) {
    const handle = fs.openSync(claimPath, flags);
    registered = true;
    try {
      fs.writeFileSync(handle, JSON.stringify({ version: 1, pid: process.pid, token, ticket }));
      fs.fsyncSync(handle);
    } finally { fs.closeSync(handle); }
  }
  function claims() {
    const result = [];
    for (const name of fs.readdirSync(directory)) {
      const match = /^claim-v1-([1-9]\d*)-([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\.json$/.exec(name);
      const pid = match ? Number(match[1]) : 0;
      if (!match || !Number.isSafeInteger(pid)) throw new Error('作品库包含未知锁记录，请保留并联系维护者。');
      const file = path.join(directory, name);
      let raw;
      try {
        const stat = fs.lstatSync(file);
        if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('作品库包含无效锁记录。');
        raw = fs.readFileSync(file, 'utf8');
      } catch (error) { if (error.code === 'ENOENT') continue; throw error; }
      let value;
      try { value = JSON.parse(raw); } catch { /* An interrupted publisher can leave partial JSON. */ }
      if (value !== undefined && (!value || value.version !== 1 || value.pid !== pid || value.token !== match[2] || !Number.isSafeInteger(value.ticket) || value.ticket < 0)) {
        throw new Error('作品库包含未知锁记录，请保留并联系维护者。');
      }
      if (!isAlive(pid)) {
        // Only this immutable name is removed. PID reuse or inaccessible PIDs
        // remain live/unknown and deliberately keep their protection.
        unlinkClaim(file);
        continue;
      }
      // Empty/partial live claims are still choosing their ticket.
      const ticket = value?.ticket ?? 0;
      result.push({ name, ticket });
    }
    return result;
  }
  try {
    while (!registered) {
      try { fs.mkdirSync(directory); } catch (error) { if (error.code !== 'EEXIST') throw error; }
      let stat;
      try { stat = fs.lstatSync(directory); }
      catch (error) { if (error.code === 'ENOENT') { pause(); continue; } throw error; }
      if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('作品库锁目录无效，请保留并联系维护者。');
      try { writeClaim(0, 'wx'); }
      catch (error) { if (!registered && error.code === 'ENOENT') { pause(); continue; } throw error; }
    }
    const ticket = Math.max(0, ...claims().map(claim => claim.ticket)) + 1;
    if (!Number.isSafeInteger(ticket)) throw new Error('作品库锁序号无效。');
    writeClaim(ticket, 'w');
    while (true) {
      const current = claims();
      if (!current.some(claim => claim.name === filename)) throw new Error('作品库锁记录已丢失。');
      if (!current.some(claim => claim.name !== filename &&
        (claim.ticket === 0 || claim.ticket < ticket || (claim.ticket === ticket && claim.name < filename)))) return { token, release };
      pause();
    }
  } catch (error) {
    if (registered) release();
    throw error;
  }
}

function acquireProfileLock(profileRoot) {
  fs.mkdirSync(profileRoot, { recursive: true });
  const lockPath = path.join(profileRoot, '.makenovel-desktop-lock.json');
  // Reject an ordinary live owner immediately. Every stale-marker mutation
  // happens only after acquiring the independent claim.
  const existing = readOwner(lockPath);
  if (existing && isAlive(existing.pid)) throw new Error(busyMessage);
  const claim = acquireClaim(profileRoot);
  const owner = { pid: process.pid, token: claim.token, createdAt: new Date().toISOString() };
  const temporaryPath = path.join(profileRoot, `.makenovel-desktop-lock.${process.pid}.${claim.token}.tmp`);
  try {
    const previous = readOwner(lockPath);
    if (previous) {
      if (isAlive(previous.pid)) throw new Error(busyMessage);
      fs.unlinkSync(lockPath);
    }
    // Publish a complete marker without replacing an old-version contender.
    // Opening the fixed marker with wx and then writing could leave partial
    // JSON after a crash; such unknown legacy markers must remain protected.
    const handle = fs.openSync(temporaryPath, 'wx');
    try { fs.writeFileSync(handle, JSON.stringify(owner), 'utf8'); fs.fsyncSync(handle); }
    finally { fs.closeSync(handle); }
    try { fs.linkSync(temporaryPath, lockPath); }
    catch (error) {
      if (error.code === 'EEXIST') throw new Error(busyMessage);
      throw new Error(`无法安全发布作品库锁，请使用支持硬链接的本地磁盘；原有标记未被覆盖。（${error.code ?? 'UNKNOWN'}）`);
    }
  } catch (error) { claim.release(); throw error; }
  finally {
    // A crashed publisher may leave its own temporary data for inspection.
    // Never scan for or remove a different publisher's temporary files.
    try { fs.unlinkSync(temporaryPath); } catch (error) { if (error.code !== 'ENOENT') console.error('MakeNovel lock temporary cleanup:', error.message); }
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    try {
      const current = readOwner(lockPath);
      if (current?.token === owner.token) fs.unlinkSync(lockPath);
    } finally { claim.release(); }
  };
}

module.exports = { acquireProfileLock };

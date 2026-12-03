'use strict';
// Test-only synchronization and abrupt termination around REAL filesystem I/O.
const fs = require('node:fs/promises');
const path = require('node:path');
const config = JSON.parse(process.argv[2]);
if (config.ownerUUID) require('node:crypto').randomUUID = () => config.ownerUUID;
process.env.TS_NODE_PROJECT = path.join(config.terreRoot, 'tsconfig.json');
require(config.tsNode);
const waitFor = name => new Promise(resolve => {
  const listener = message => { if (message?.type === name) { process.off('message', listener); resolve(); } };
  process.on('message', listener);
});
process.on('disconnect', () => process.exit(90));
const send = message => { if (process.connected) process.send(message); };
for (const operation of ['unlink', 'readFile']) {
  const original = fs[operation];
  let failures = config.transientClaimFailure?.operation === operation ? config.transientClaimFailure.count : 0;
  let ownFailures = operation === 'unlink' ? config.ownClaimReleaseFailures ?? 0 : 0;
  fs[operation] = async (...args) => {
    const match = /^claim-v1-(\d+)-/.exec(path.basename(String(args[0])));
    if (failures > 0 && match && Number(match[1]) !== process.pid) {
      failures--;
      send({ type: 'injected-claim-failure', operation, at: Date.now() });
      throw Object.assign(new Error('Test boundary: Windows delete-pending claim'), { code: 'EPERM' });
    }
    if (ownFailures > 0 && match && Number(match[1]) === process.pid) {
      ownFailures--;
      send({ type: 'injected-own-release-failure', at: Date.now() });
      throw Object.assign(new Error('Test boundary: Windows owned claim still open'), { code: 'EPERM' });
    }
    return original(...args);
  };
}
const rename = fs.rename;
fs.rename = async (from, to) => {
  if (path.resolve(to) !== path.resolve(config.target)) return rename(from, to);
  send({ type: 'enter' });
  if (config.mode === 'before-rename') process.exit(81);
  if (config.mode === 'hold-rename') {
    const release = waitFor('release');
    send({ type: 'holding' });
    await release;
  }
  await new Promise(resolve => setTimeout(resolve, config.criticalDelay ?? 25));
  const result = await rename(from, to);
  if (config.mode === 'after-rename') process.exit(82);
  send({ type: 'leave' });
  return result;
};
const readdir = fs.readdir;
let scanned = false;
fs.readdir = async (...args) => {
  const result = await readdir(...args);
  if (config.mode === 'barrier-ticket' && !scanned && String(args[0]).endsWith('.makenovel.lock')) {
    scanned = true;
    const proceed = waitFor('proceed');
    send({ type: 'choosing' });
    await proceed;
  }
  return result;
};
const open = fs.open;
let paused = false;
fs.open = async (...args) => {
  if (config.mode === 'directory-removed-before-claim' && !paused && args[1] === 'wx' && path.basename(String(args[0])).startsWith('claim-v1-')) {
    paused = true;
    const proceed = waitFor('proceed');
    send({ type: 'before-claim' });
    await proceed;
  }
  const handle = await open(...args);
  if (path.basename(String(args[0])).startsWith('claim-v1-')) {
    if (config.mode === 'crash-empty-claim' && args[1] === 'wx') process.exit(83);
    if (config.mode === 'crash-ticket-publication' && args[1] === 'w') process.exit(84);
    if (config.mode === 'crash-partial-claim' && args[1] === 'wx') { await handle.writeFile('{"version":1,'); process.exit(85); }
    if (args[1] === 'w') {
      const write = handle.writeFile.bind(handle);
      handle.writeFile = async (...values) => {
        const result = await write(...values);
        send({ type: 'ticket', ...JSON.parse(String(values[0])) });
        return result;
      };
    }
  }
  if (config.mode === 'pause-empty-claim' && !paused && args[1] === 'wx' && path.basename(String(args[0])).startsWith('claim-v1-')) {
    paused = true;
    const proceed = waitFor('proceed');
    send({ type: 'empty-claim' });
    await proceed;
  }
  return handle;
};
const { TextFileTransactions } = require(config.source);
// Keep the underlying operation for failed workers. Production HTTP responses
// intentionally do not expose absolute filesystem paths.
class ObservedTransactions extends TextFileTransactions {
  fileError(error, committed) {
    if (error.syscall) this.lastIoError = { code: error.code, syscall: error.syscall, path: error.path, dest: error.dest };
    return super.fileError(error, committed);
  }
}
(async () => {
  const transaction = new ObservedTransactions(() => config.gamesRoot, config.lockWaitMs ?? 5000);
  for (let attempt = 0; attempt < 20; attempt++) {
    try {
      const snapshot = await transaction.read(config.game, config.scene);
      const saved = await transaction.save(config.game, config.scene, config.text, snapshot.revision);
      send({ type: 'result', status: 200, saved, attempt });
      return;
    } catch (error) {
      const detail = error.getResponse?.();
      if (config.retryConflicts && detail?.code === 'REVISION_CONFLICT') continue;
      send({ type: 'result', status: error.getStatus?.(), detail, io: transaction.lastIoError, error: error.message, at: Date.now() });
      return;
    }
  }
  throw new Error('Retry budget exhausted');
})().then(() => { process.disconnect(); process.exit(0); }, error => {
  console.error(error); process.exit(1);
});

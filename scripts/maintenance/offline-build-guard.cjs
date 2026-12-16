'use strict';
// Defense in depth for the known Node build tools. Keep local IPC pipes
// (e.g. tsx) available. This does not claim to sandbox native executables.
const fs = require('node:fs');
const net = require('node:net');
const dns = require('node:dns');
const dgram = require('node:dgram');
const path = require('node:path');
const os = require('node:os');
const { fileURLToPath } = require('node:url');
const root = process.env.MAKENOVEL_BUILD_ROOT;
const record = fs.appendFileSync;
// tsx creates \\?\pipe\<TEMP>\tsx-<user>\<pid>.pipe before launching its
// child, and uses fs.rm(force) on that IPC name. Never allow arbitrary pipes.
const tsxHome = path.join(os.tmpdir(), 'tsx-' + os.userInfo().username);
function tsxPipe(name) {
  return process.platform === 'win32' && typeof name === 'string' && name.includes('\\pipe\\') &&
    [String.raw`\\?\pipe`, String.raw`\\.\pipe`].some(prefix => name.startsWith(prefix + '\\' + tsxHome + '\\') &&
      /^\d+\.pipe$/.test(name.slice(prefix.length + tsxHome.length + 2)));
}

function blocked() {
  record(path.join(__dirname, 'network-attempts.txt'), 'blocked\n');
  throw new Error('Network access is disabled in the offline fork build.');
}

// Yarn 1.22.22 needs process.binding, which is unavailable with Node 22's
// permission model. Check ordinary file mutation calls in the toolchain as a
// guardrail in addition to using independent copies and empty user profiles.
function writable(value) {
  if (typeof value === 'number') return;
  const filename = value instanceof URL ? fileURLToPath(value) : String(value);
  const relative = path.relative(root, path.resolve(filename));
  if (path.isAbsolute(relative) || relative === '..' || relative.startsWith('..' + path.sep)) {
    record(path.join(__dirname, 'outside-write-attempts.txt'), 'blocked\n');
    throw new Error('File write outside the isolated build directory.');
  }
}

const writeFlags = fs.constants.O_WRONLY | fs.constants.O_RDWR | fs.constants.O_CREAT | fs.constants.O_TRUNC | fs.constants.O_APPEND;
for (const api of [fs, fs.promises]) {
  for (const name of ['writeFile', 'appendFile', 'createWriteStream', 'open', 'mkdir', 'mkdtemp', 'rename', 'rm',
    'rmdir', 'unlink', 'truncate', 'copyFile', 'cp', 'symlink', 'link', 'chmod', 'chown', 'utimes']) {
    for (const method of [name, name + 'Sync']) {
      const original = api[method];
      if (!original) continue;
      api[method] = function (target, ...args) {
        const write = name === 'open' && (typeof args[0] === 'number' ? args[0] & writeFlags : typeof args[0] === 'string' && /[wa+]/.test(args[0]));
        if (name === 'rename' || name === 'link' || name === 'symlink') writable(args[0]);
        if (name === 'copyFile' || name === 'cp') writable(args[0]);
        else if (name === 'rm' && args[0]?.force && !args[0].recursive && tsxPipe(target)) {
          // Local IPC cleanup only.
        } else if (name !== 'open' || write) writable(target);
        return original.call(this, target, ...args);
      };
    }
  }
}

const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const target = Array.isArray(args[0]) ? args[0][0] : args[0];
  const pipe = typeof target === 'string' ? target : target?.path;
  if (!tsxPipe(pipe)) blocked();
  return connect.apply(this, args);
};
for (const api of [dns, dns.promises]) {
  for (const key of Object.keys(api)) if (/^(lookup|resolve|reverse)/.test(key)) api[key] = blocked;
}
dgram.createSocket = blocked;
globalThis.fetch = blocked;
require('node:module').syncBuiltinESMExports();

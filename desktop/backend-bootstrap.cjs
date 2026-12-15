'use strict';
// The bundled Node process owns the backend. Losing its parent IPC channel
// closes the backend even if the desktop main process crashes.
let shuttingDown = false;
function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  const timeout = setTimeout(() => process.exit(0), 5000);
  timeout.unref();
  if (process.listenerCount('SIGTERM') > 0) process.emit('SIGTERM', 'SIGTERM');
  else process.exit(0);
}
process.on('message', message => {
  if (message?.type === 'makenovel-shutdown') shutdown();
});
process.on('disconnect', shutdown);
if (!process.env.MAKENOVEL_BACKEND_ENTRY || !process.send) {
  throw new Error('The MakeNovel backend must be launched by its desktop supervisor.');
}
require(process.env.MAKENOVEL_BACKEND_ENTRY);

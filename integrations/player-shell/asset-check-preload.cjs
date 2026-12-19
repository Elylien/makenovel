// The locked game's preload still owns its original API. Only this game's
// top frame can request a check, never a path, contents or storage access.
if (process.isMainFrame && location.protocol === 'file:' &&
    location.pathname.endsWith('/app.asar/public/index.html')) {
  const { contextBridge, ipcRenderer } = require('electron');
  // Closing can race the latest autosave. Reserve one turn for a fresh
  // check, never share its predecessor's result. A busy or stalled host
  // still leaves the renderer its full file verification path.
  let reading = false;
  let resume;
  async function check() {
    if (resume) return null;
    if (reading) {
      const ready = await new Promise(resolve => {
        const timer = setTimeout(() => {
          resume = undefined;
          resolve(false);
        }, 500);
        resume = () => {
          clearTimeout(timer);
          resolve(true);
        };
      });
      if (!ready) return null;
    }
    reading = true;
    try {
      return await ipcRenderer.invoke('makenovel:check-assets-v1');
    } finally {
      const next = resume;
      resume = undefined;
      if (next) next();
      else reading = false;
    }
  }
  contextBridge.exposeInMainWorld('__makenovelCheckAssetsV1', check);
}

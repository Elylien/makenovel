'use strict';

/** Defer the final quit beyond Electron's cancelled will-quit native callback. */
function createQuitLifecycle({ stopBackend, releaseProfileLock, quit, onError = console.error }) {
  let state = 'idle';
  function report(error) {
    try { onError(error); } catch (reportError) { console.error('MakeNovel quit diagnostic failed:', reportError); }
  }
  async function finish() {
    try { await stopBackend(); }
    catch (error) { report(error); }
    finally {
      try { releaseProfileLock(); } catch (error) { report(error); }
      // An already-exited backend settles in a microtask. Calling app.quit()
      // there can reenter Browser::Quit while its is_quitting_ flag is still
      // true: Electron resets it only after the cancelled OnWillQuit returns.
      // A full event-loop turn also covers absent backends and startup failures.
      setImmediate(() => { state = 'ready'; quit(); });
    }
  }
  return {
    get finishing() { return state !== 'idle'; },
    handleWillQuit(event) {
      if (state === 'ready') return;
      event.preventDefault();
      if (state !== 'idle') return;
      state = 'stopping';
      void finish();
    },
  };
}

module.exports = { createQuitLifecycle };

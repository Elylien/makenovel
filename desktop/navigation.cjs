'use strict';
const { classifyNavigation } = require('./config.cjs');

function createNavigationGuard({ origin, kind, openGameWindow, showBlockedLink }) {
  // Electron 45 exposes these fields on the event; older Electron versions
  // pass the same information as positional arguments. will-redirect fires
  // for iframe redirects too, unlike the main-frame-only will-navigate.
  return (event, legacyUrl, _legacyIsInPlace, legacyIsMainFrame) => {
    const url = typeof event.url === 'string' ? event.url : legacyUrl;
    const isMainFrame = typeof event.isMainFrame === 'boolean'
      ? event.isMainFrame : legacyIsMainFrame !== false;
    if (!isMainFrame) {
      // Keep editor previews in their original frame. In particular, Terre's
      // /games/name -> /games/name/ redirect must not cancel the iframe or
      // create a separate player window. Other local author frames remain local.
      let local = false;
      try { const target = new URL(url); local = target.origin === origin && !target.username && !target.password; } catch {}
      if (!local) event.preventDefault();
      return;
    }
    const target = classifyNavigation(url, origin);
    const allowed = kind === 'editor' ? target === 'editor' : target === 'game' || target === 'preview';
    if (allowed) return;
    event.preventDefault();
    if (kind === 'editor' && (target === 'game' || target === 'preview')) openGameWindow(url);
    else showBlockedLink();
  };
}

module.exports = { createNavigationGuard };

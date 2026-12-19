// Verify this installation's own assets. The renderer supplies neither a file
// name nor a list of expected hashes. Bind even a failed row to the exact
// ordered (path, length, SHA-256) inventory it belongs to.
const fs = require('node:fs/promises');
const path = require('node:path');
const { fileURLToPath } = require('node:url');
const { createHash } = require('node:crypto');

const CHANNEL = 'makenovel:check-assets-v1';
const MAX_ENTRY = 16 * 1024 * 1024;
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

function safeAsset(item) {
  return item && Number.isSafeInteger(item.size) && item.size >= 0 &&
    typeof item.sha256 === 'string' && /^[0-9a-f]{64}$/.test(item.sha256) &&
    typeof item.path === 'string' && item.path.startsWith('game/') &&
    item.path.toLowerCase() !== 'game/makenovel-manifest.json' &&
    item.path.split('/').every(part => part && !/[. ]$/u.test(part) &&
      !/[<>:"\\|?*\u0000-\u001f\u007f]/u.test(part) &&
      !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(part));
}

async function checkAssets(root) {
  const file = path.join(root, 'game', 'makenovel-manifest.json');
  const stat = await fs.lstat(file);
  // Unsupported inventories use the existing full renderer check.
  if (!stat.isFile() || stat.size > MAX_ENTRY) return null;
  const manifest = JSON.parse((await fs.readFile(file, 'utf8')).replace(/^\uFEFF/, ''));
  if (manifest?.schemaVersion !== 1 || !Array.isArray(manifest.files) ||
      !manifest.files.length || !manifest.files.every(safeAsset)) return null;

  const checked = manifest.files.filter(row => row.size <= MAX_ENTRY);
  let cursor = 0;
  let failed = -1;
  // Bound the reads in flight and wait for both readers even on failure.
  async function readNext() {
    while (cursor < checked.length && failed === -1) {
      const index = cursor++;
      const row = checked[index];
      const source = path.join(root, row.path);
      try {
        const info = await fs.lstat(source);
        if (!info.isFile() || info.size !== row.size) { failed = index; return; }
        const bytes = await fs.readFile(source);
        if (bytes.length !== row.size || sha256(bytes) !== row.sha256) failed = index;
      } catch {
        failed = index;
      }
    }
  }
  await Promise.all([readNext(), readNext()]);
  const digest = sha256(JSON.stringify(checked.map(row => [row.path, row.size, row.sha256])));
  return { digest, failed };
}

function registerAssetCheck({ session, ipcMain, appRoot, owns }) {
  if (path.basename(appRoot) !== 'app.asar' || !session.getPreloads || !session.setPreloads) return;
  const root = path.join(appRoot, 'public');
  const entry = path.join(root, 'index.html');
  const preload = path.join(appRoot, 'asset-check-preload.cjs');
  let reading = false;
  ipcMain.handle(CHANNEL, async (event, ...args) => {
    if (args.length || reading) return null;
    try {
      const { sender, senderFrame } = event;
      if (!senderFrame || senderFrame !== sender.mainFrame || sender.session !== session ||
          !owns(sender) || fileURLToPath(senderFrame.url) !== entry) return null;
    } catch { return null; }
    reading = true;
    try { return await checkAssets(root); }
    catch { return null; }
    finally { reading = false; }
  });
  try {
    session.setPreloads([...session.getPreloads(), preload]);
  } catch {
    ipcMain.removeHandler(CHANNEL);
  }
}

module.exports = { checkAssets, registerAssetCheck };

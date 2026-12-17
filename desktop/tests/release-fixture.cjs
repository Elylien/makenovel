'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { createHash } = require('node:crypto');

const sha = value => createHash('sha256').update(value).digest('hex');
const scene = 'game/scene/start.txt', cover = 'game/background/drawing.png', ledger = 'makenovel-asset-credits.json';
const gameName = '示例工程';

async function fixture(t) {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'publish-review-'));
  t.after(async () => {
    if (path.dirname(temp) !== path.resolve(os.tmpdir()) || !path.basename(temp).startsWith('publish-review-')) throw new Error('Wrong fixture');
    await fs.rm(temp, { recursive: true, force: true });
  });
  const gamesRoot = path.join(temp, 'games'), root = path.join(gamesRoot, gameName);
  const target = path.join(temp, 'delivery'), backupRoot = path.join(temp, 'backup');
  await fs.mkdir(target);
  const file = name => path.join(root, name);
  const put = async (name, text) => {
    await fs.mkdir(path.dirname(file(name)), { recursive: true });
    await fs.writeFile(file(name), text);
  };
  await put('game/config.txt', 'Game_name:示例工程;\nGame_key:fixture-key;\nTitle_img:drawing.png;\nTitle_bgm:none;\n');
  await put(scene, 'say:测试;\nend;\n');
  await put(cover, 'picture');
  const entry = { status: 'ready', revision: sha('picture'), author: 'author', credit: 'public line', license: 'internal agreement', source: 'private record' };
  const setCredits = values => put(ledger, JSON.stringify({ schemaVersion: 1, entries: { [cover]: { ...entry, ...values } } }));
  await setCredits({});
  const actual = await fs.realpath(gamesRoot);
  const workspaceId = sha(process.platform === 'win32' ? actual.toLowerCase() : actual);
  const revision = async name => sha(await fs.readFile(file(name)));
  const [manifest, offline, writer, reader, review, service] = await Promise.all([
    import('../../integrations/game-manifest/manifest.mjs'), import('../../integrations/game-manifest/offline-branches.mjs'),
    import('../../integrations/game-manifest/pack-writer.mjs'), import('../../integrations/game-manifest/pack-reader.mjs'),
    import('../release-review.mjs'), import('../release-service.mjs'),
  ]);
  const references = [], diagnostics = [], moves = [];
  const tools = {
    async listAssetCatalog() {
      return { gameName, workspaceId, revision: sha('catalog'), moves,
        assets: [{ category: 'background', path: cover, revision: await revision(cover) }] };
    },
    async inspectStory() {
      return { gameName, workspaceId, scenes: [{ path: scene, revision: await revision(scene) }], diagnostics,
        summary: { sceneCount: 1, routeCount: 0, dialogueCount: 1 } };
    },
    async listAssetReferences() { return { gameName, workspaceId, references }; },
  };
  const context = { kind: 'pack', manifest, offline, reader, writer, gameName, root, gamesRoot, backupRoot, tools };
  return { context, temp, target, put, file, setCredits, references, diagnostics, moves,
    check: async () => (await review.reviewRelease(context)).report,
    submit: (report, settings = {}) => service.publishRelease(context,
      { token: report.token, destination: target, includeCredits: false, ...settings }) };
}

// This reader is limited to the generated small, known test entries.
async function readEntries(filename, yauzl) {
  const entries = new Map();
  await new Promise((resolve, reject) => {
    yauzl.open(filename, { lazyEntries: true }, (err, reader) => {
      if (err) return reject(err);
      reader.on('error', reject);
      reader.on('end', resolve);
      reader.on('entry', entry => reader.openReadStream(entry, (error, stream) => {
        if (error) return reject(error);
        const chunks = [];
        stream.on('error', reject);
        stream.on('data', data => chunks.push(data));
        stream.on('end', () => {
          entries.set(entry.fileName.slice(entry.fileName.indexOf('/') + 1), Buffer.concat(chunks));
          reader.readEntry();
        });
      }));
      reader.readEntry();
    });
  });
  return entries;
}

module.exports = { fixture, sha, scene, cover, readEntries };

// Run with the player Electron binary. Only the already verified scene and
// compatibility metadata are supplied; storage, Web Locks and IPC are native.
const { app, BrowserWindow } = require('electron');
const { createRequire } = require('node:module');
const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const repo = path.resolve(__dirname, '../..');
const source = path.join(repo, 'vendor/WebGAL/packages/webgal/src');
const requireGame = createRequire(path.join(repo, 'vendor/WebGAL/package.json'));
const windows = [];
const isolated = process.argv[2];
if (!path.isAbsolute(isolated || '')) throw Error('Supply a fresh absolute test directory.');
app.setPath('userData', path.join(isolated, 'profile'));
app.disableHardwareAcceleration();
const watchdog = setTimeout(() => { console.error('Two-window test timed out'); app.exit(1); }, 30000);

async function run() {
  const meta = { schemaVersion: 1, projectId: '11111111-1111-4111-8111-111111111111', gameKey: 'test',
    runtimeCompatibilityId: 'test', manifestHash: 'a'.repeat(64) };
  const namespace = 'makenovel-v1:' + meta.projectId + ':' + meta.manifestHash;
  const mocks = {
    '@/Core/WebGAL': 'export const WebGAL={gameKey:' + JSON.stringify(namespace) + '};',
    '@/Core/parser/sceneParser': 'export { SCRIPT_CONFIG, ADD_NEXT_ARG_LIST } from "webgal-parser";',
    './makenovelCompatibility': `export const captureSaveCompatibility=()=>(${JSON.stringify(meta)});
      export const getSaveStorageEpoch=()=>1,isSaveStorageEnabled=()=>true,setSaveStorageEnabled=()=>{},
        getSaveUnavailableMessage=m=>m,reportSaveError=console.error,readVerifiedVocalAsset=()=>new Uint8Array();
      export const assertCompatibleSnapshot=async()=>({rawScene:'say:车票; @makenovel-node ticket'});
      export const sha256=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');`,
  };
  await requireGame('esbuild').build({
    stdin: { contents: `import * as favorites from './makenovelFavorites';import * as session from './playerStorageSession';
      import localforage from 'localforage';
      localforage.config({name:'two-windows',storeName:'player'});
      globalThis.fixture={favorites,session,storage:localforage};`, resolveDir: path.join(source, 'Core/controller/storage') },
    outfile: path.join(isolated, 'fixture.js'), bundle: true, format: 'iife', platform: 'browser',
    tsconfig: path.join(source, '../tsconfig.json'), plugins: [{ name: 'story-fixture', setup(build) {
      build.onResolve({filter: /.*/}, args => Object.hasOwn(mocks, args.path) ? {path: args.path, namespace:'story'} : undefined);
      build.onLoad({filter: /.*/,namespace:'story'}, args => ({contents:mocks[args.path],resolveDir:source}));
    }}],
  });
  await fs.writeFile(path.join(isolated, 'index.html'), '<meta charset="utf-8"><script src="fixture.js"></script>');
  async function page() {
    const window = new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});
    windows.push(window);
    await window.loadFile(path.join(isolated, 'index.html'));
    await invoke(window, async ns => {
      await fixture.session.initializePlayerStorageSession(ns);
      await fixture.storage.ready();
      if (fixture.storage.driver() !== fixture.storage.INDEXEDDB || !navigator.locks) throw Error('Native storage unavailable');
      window.otherWrites = 0;
      fixture.favorites.subscribeFavorites(fromOtherWindow => { if (fromOtherWindow) window.otherWrites++; });
    }, namespace);
    return window;
  }
  function invoke(window, fn, ...args) { return window.webContents.executeJavaScript('(' + fn + ')(...' + JSON.stringify(args) + ')'); }
  const first = await page(), second = await page();
  const add = (window, text) => invoke(window, (meta, text) => fixture.favorites.favoriteBacklog({ makenovel: meta,
    saveScene:{currentSentenceId:1,sceneName:'start.txt',sceneUrl:'./game/scene/start.txt'},
    currentStageState:{showText:text,showName:'车站',vocal:''} }), meta, text);
  await Promise.all([add(first, '到站'), add(second, '离站')]);
  const lists = await Promise.all(windows.map(window => invoke(window, async () =>
    (await fixture.favorites.loadFavorites()).map(item => item.text).sort())));
  const expected = ['到站', '离站'];
  assert.deepEqual(lists, [expected, expected]);
  const otherWrites = await Promise.all(windows.map(window => invoke(window, async () => {
    const until = performance.now() + 1500;
    while (!window.otherWrites && performance.now() < until) await new Promise(resolve => setTimeout(resolve, 20));
    return window.otherWrites;
  })));
  const reopened = await page();
  const persisted = await invoke(reopened, async () => (await fixture.favorites.loadFavorites()).map(item => item.text).sort());
  assert.deepEqual(persisted, expected);
  const receipt = {electron:process.versions.electron, chrome:process.versions.chrome, lists, otherWrites, persisted};
  await fs.writeFile(path.join(isolated, 'result.json'), JSON.stringify(receipt,null,2));
  assert.deepEqual(otherWrites, [1,1], 'Both open subscribers should see the other window commit');
  console.log(JSON.stringify(receipt));
}
app.on('window-all-closed', () => {});
app.whenReady().then(run).then(() => { clearTimeout(watchdog); windows.forEach(win => win.destroy()); app.exit(0); },
  error => { console.error(error.stack); clearTimeout(watchdog); app.exit(1); });

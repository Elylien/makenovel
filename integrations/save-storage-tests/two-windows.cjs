// Exercise production storage, Redux reducers, IndexedDB and Web Locks in separate Electron renderers.
const { app, BrowserWindow } = require('electron');
const { createRequire } = require('node:module');
const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const repo = path.resolve(__dirname, '../..');
const source = path.join(repo, 'vendor/WebGAL/packages/webgal/src');
const requireGame = createRequire(path.join(repo, 'vendor/WebGAL/package.json'));
const output = process.argv[2];
if (!path.isAbsolute(output || '')) throw Error('Supply a fresh absolute test directory.');
const namespace = 'makenovel-v1:11111111-1111-4111-8111-111111111111:' + 'a'.repeat(64);
app.setPath('userData', path.join(output, 'profile'));
app.disableHardwareAcceleration();
const watchdog = setTimeout(() => { console.error('Two-window player storage test timed out'); app.exit(1); }, 30000);
const windows = [];
function invoke(win, fn, ...args) {
  return win.webContents.executeJavaScript('(' + fn + ')(...' + JSON.stringify(args) + ')');
}
async function page() {
  const win = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false } });
  windows.push(win);
  await win.loadFile(path.join(output, 'index.html'));
  await invoke(win, async ns => {
    await f.session.initializePlayerStorageSession(ns);
    await f.storage.ready();
    if (f.storage.driver() !== f.storage.INDEXEDDB || !navigator.locks) throw Error('Native storage unavailable');
    await f.user.getStorageAsync();
  }, namespace);
  return win;
}
async function run() {
  const mocks = {
    '@/Core/WebGAL': 'export const WebGAL={gameKey:' + JSON.stringify(namespace) + '};',
    '../../util/logger': 'export const logger={info(){}};',
    '@/store/store': `import { configureStore } from '@reduxjs/toolkit';import reducer from '@/store/userDataReducer';
      export const webgalStore=configureStore({reducer:{userData:reducer}});`,
    './makenovelCompatibility': `export const getSaveStorageEpoch=()=>1,isSaveStorageEnabled=()=>true,
      setSaveStorageEnabled=()=>{},reportSaveError=console.error;`,
  };
  await requireGame('esbuild').build({
    stdin: { contents: `import * as user from './storageController';import * as session from './playerStorageSession';
      import storage from 'localforage';import {webgalStore} from '@/store/store';import * as actions from '@/store/userDataReducer';
      storage.config({name:'player-user-data',storeName:'records'});
      window.f={user,session,storage,actions,dispatch:webgalStore.dispatch,state:()=>webgalStore.getState().userData};`,
    resolveDir: path.join(source, 'Core/controller/storage') },
    outfile: path.join(output, 'bundle.js'), bundle: true, format: 'iife', platform: 'browser',
    tsconfig: path.join(source, '../tsconfig.json'), plugins: [{ name: 'player-fixture', setup(build) {
      build.onResolve({ filter: /.*/ }, args => Object.hasOwn(mocks, args.path) ? { path: args.path, namespace: 'fixture' } : undefined);
      build.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ contents: mocks[args.path], resolveDir: source }));
    } }],
  });
  await fs.writeFile(path.join(output, 'index.html'), '<meta charset="utf-8"><script src="bundle.js"></script>');
  const first = await page(), second = await page();
  const asset = (win, name) => invoke(win, name => {
    f.dispatch(f.actions.unlockCgInUserData({ name, url: name + '.png', series: '港口' }));
    return f.user.setStorageAsync();
  }, name);
  const setOption = (win, key, value) => invoke(win, (key, value) => {
    f.dispatch(f.actions.setOptionData({ key, value }));
    return f.user.setStorageAsync();
  }, key, value);
  const read = win => invoke(win, () => {
    const { appreciationData, optionData, readHistory, globalGameVar, scriptManagedGlobalVar } = f.state();
    return { cg: appreciationData.cg.map(x => x.name).sort(), bgm: appreciationData.bgm.map(x => x.name).sort(),
      volume: optionData.volumeMain, speed: optionData.textSpeed,
      history: readHistory.start ? atob(readHistory.start).charCodeAt(0) : 0,
      globalGameVar, managed: [...scriptManagedGlobalVar].sort() };
  });
  await asset(first, '码头');
  await setOption(second, 'volumeMain', 42);
  const reopened = await page();
  const afterVolume = await read(reopened);
  assert.deepEqual(afterVolume.cg, ['码头']); assert.equal(afterVolume.volume, 42);
  async function progress(win, name, mask) {
    return invoke(win, (name, mask) => {
      f.dispatch(f.actions.unlockCgInUserData({ name, url: name + '.png', series: '港口' }));
      f.dispatch(f.actions.unlockBgmInUserData({ name, url: name + '.ogg', series: '港口' }));
      f.dispatch(f.actions.setReadHistory({ key: 'start', value: btoa(String.fromCharCode(mask)) }));
      f.dispatch(f.actions.setScriptManagedGlobalVar({ key: name, value: mask }));
      return f.user.setStorageAsync();
    }, name, mask);
  }
  await Promise.all([progress(first, '雨', 1), progress(second, '雾', 4)]);
  await invoke(reopened, () => f.user.getStorageAsync());
  const concurrent = await read(reopened);
  assert.deepEqual(concurrent, { cg: ['码头', '雾', '雨'].sort(), bgm: ['雾', '雨'].sort(),
    volume: 42, speed: 50, history: 5, globalGameVar: { 雨: 1, 雾: 4 }, managed: ['雾', '雨'].sort() });
  await setOption(first, 'textSpeed', 83);
  // Second may not have observed first's setting at the time of this explicit reset.
  await invoke(second, () => { f.dispatch(f.actions.resetOptionSet()); return f.user.setStorageAsync('reset-options'); });
  await invoke(reopened, () => f.user.getStorageAsync());
  const resetOptions = await read(reopened);
  assert.deepEqual(resetOptions, { ...concurrent, volume: 100, speed: 50 });
  await invoke(first, () => { f.dispatch(f.actions.resetAllData()); return f.user.setStorageAsync('reset-all'); });
  // Progress from before Clear All is still in the other live window's Redux state.
  await setOption(second, 'volumeMain', 65);
  const afterClear = await read(await page());
  assert.deepEqual(afterClear, { cg: [], bgm: [], volume: 65, speed: 50, history: 0, globalGameVar: {}, managed: [] });
  const receipt = { electron: process.versions.electron, chrome: process.versions.chrome,
    afterVolume, concurrent, resetOptions, afterClear };
  await fs.writeFile(path.join(output, 'result.json'), JSON.stringify(receipt, null, 2));
  console.log(JSON.stringify(receipt));
}
app.on('window-all-closed', () => {});
app.whenReady().then(run).then(() => { clearTimeout(watchdog); windows.forEach(w => w.destroy()); app.exit(0); },
  error => { console.error(error.stack); clearTimeout(watchdog); app.exit(1); });

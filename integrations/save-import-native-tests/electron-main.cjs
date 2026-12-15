const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');

const [runRoot, phase] = process.argv.slice(2);
if (!runRoot || !['write', 'reopen'].includes(phase)) throw new Error('Expected isolated run directory and phase');
app.setPath('userData', path.join(runRoot, 'profile'));
app.disableHardwareAcceleration();
// Test cases intentionally destroy all windows between isolated renderer groups.
app.on('window-all-closed', () => {});
const cases = [];
const windows = new Set();
const namespace = `makenovel-v1:11111111-1111-4111-8111-111111111111:${'a'.repeat(64)}`;
const backupKey = 'makenovel-backup-v1:11111111-1111-4111-8111-111111111111:22222222-2222-4222-8222-222222222222';
const foreignKey = `makenovel-v1:33333333-3333-4333-8333-333333333333:${'b'.repeat(64)}`;
const fixture = { namespace, backupKey, foreignKey, storeName: 'player_records' };
let activeCase = phase + ' startup';
const watchdog = setTimeout(() => { console.error('Native integration watchdog expired during ' + activeCase); app.exit(1); }, 75000);
function execute(window, fn, ...args) {
  return window.webContents.executeJavaScript(`(${fn.toString()})(...${JSON.stringify(args)})`);
}
async function page() {
  const window = new BrowserWindow({ show: false, webPreferences: {
    contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false,
  } });
  windows.add(window);
  window.on('closed', () => windows.delete(window));
  await window.loadFile(path.join(runRoot, 'index.html'));
  assert.equal(await execute(window, () => globalThis.nativeImportReady && !!navigator.locks && !!indexedDB), true);
  return window;
}
async function test(name, operation) {
  activeCase = name;
  watchdog.refresh();
  console.log('Native case: ' + name);
  const started = Date.now();
  const details = await operation();
  cases.push({ name, status: 'passed', elapsedMs: Date.now() - started, ...(details ? {details} : {}) });
}
async function pair(operation) {
  const first = await page(); const second = await page();
  try { return await operation(first, second); }
  finally { first.destroy(); second.destroy(); }
}
const acquire = (window) => execute(window, async ns => {
  const t = nativeImportTest;
  await t.session.initializePlayerStorageSession(ns);
  t.compatibility.setSaveStorageEnabled(true);
  t.check(t.session.hasPlayerStorageSession(ns), 'Shared session missing');
}, namespace);
const probe = window => execute(window, ns => navigator.locks.request(`makenovel-player-storage:${ns}`, {mode:'exclusive',ifAvailable:true}, lock => !!lock), namespace);

app.whenReady().then(async () => {
  if (phase === 'reopen') {
    const window = await page();
    await test('committed data and undo archive survive complete Electron process restart', async () => {
      const rows = await execute(window, () => nativeImportTest.allRecords());
      const expected = JSON.parse(await fs.readFile(path.join(runRoot, 'persistent-expected.json'), 'utf8'));
      assert.deepEqual(rows, expected);
      assert(rows.some(row => row.key === backupKey));
      return {records: rows.length, processId: process.pid};
    });
  } else {
    const window = await page();
    await test('atomic replacement preserves foreign namespace and keeps prior data archive', () => execute(window, async f => {
      const t = nativeImportTest;
      const oldRows = [{key:f.namespace,value:{label:'old',values:[null,1]}},{key:`${f.namespace}-saves2`,value:{label:'old-slot'}},
        {key:f.foreignKey,value:{label:'foreign'}},{key:`${f.namespace}0`,value:{label:'prefix-neighbor'}}];
      await t.seed(oldRows);
      const db = await t.database();
      try {
        const expected = await t.transaction.readImportRecords(db,f.storeName,f.namespace);
        const replacement = [{key:f.namespace,value:{label:'new'}},{key:`${f.namespace}-saves1`,value:{label:'new-slot'}}];
        const archive = {fixture:'transaction boundary undo',records:expected};
        await t.transaction.commitImportRecords(db,f.storeName,f.namespace,expected,replacement,f.backupKey,archive);
        const rows = await t.allRecords();
        const actual = new Map(rows.map(row => [row.key,row.value]));
        t.check(actual.size===5,'Wrong record count');
        t.check(!actual.has(`${f.namespace}-saves2`) && actual.get(`${f.namespace}-saves1`).label==='new-slot','Replacement incomplete');
        t.check(actual.get(f.foreignKey).label==='foreign' && actual.get(`${f.namespace}0`).label==='prefix-neighbor','Foreign records altered');
        t.check(JSON.stringify(actual.get(f.backupKey))===JSON.stringify(archive),'Undo archive changed');
        return {records:rows.length};
      } finally { db.close(); }
    }, fixture));

    await test('real IndexedDB abort after first replacement put rolls back every write and archive', () => execute(window, async f => {
      const t=nativeImportTest;
      await t.seed([{key:f.namespace,value:{label:'before-abort'}},{key:`${f.namespace}-saves2`,value:{label:'old-slot'}},{key:f.foreignKey,value:{label:'foreign'}}]);
      const before=JSON.stringify(t.fingerprint(await t.allRecords()));
      const db=await t.database(); const original=IDBObjectStore.prototype.put; let injected=false, rejected=false;
      try {
        const expected=await t.transaction.readImportRecords(db,f.storeName,f.namespace);
        IDBObjectStore.prototype.put=function(value,key) {
          const request=original.call(this,value,key);
          if (key===f.namespace && value?.label==='abort-target') {
            const tx=this.transaction;
            request.addEventListener('success',()=>{injected=true;tx.abort();},{once:true});
          }
          return request;
        };
        try { await t.transaction.commitImportRecords(db,f.storeName,f.namespace,expected,[{key:f.namespace,value:{label:'abort-target'}},{key:`${f.namespace}-saves1`,value:{label:'new'}}],f.backupKey,{fixture:'must roll back'}); }
        catch { rejected=true; }
      } finally { IDBObjectStore.prototype.put=original;db.close(); }
      t.check(injected && rejected,'Real transaction abort was not observed');
      t.check(JSON.stringify(t.fingerprint(await t.allRecords()))===before,'Abort changed persisted records');
      return {abortAfterSuccessfulPut:true};
    },fixture));

    await test('existing undo archive UUID collision aborts replacement without overwriting archive', () => execute(window, async f => {
      const t=nativeImportTest;
      await t.seed([{key:f.namespace,value:{label:'old'}},{key:f.backupKey,value:{label:'older-archive'}}]);
      const before=JSON.stringify(t.fingerprint(await t.allRecords()));const db=await t.database();let rejected=false;
      try { const expected=await t.transaction.readImportRecords(db,f.storeName,f.namespace);
        try { await t.transaction.commitImportRecords(db,f.storeName,f.namespace,expected,[{key:f.namespace,value:{label:'new'}}],f.backupKey,{label:'overwrite'}); } catch { rejected=true; }
      } finally { db.close(); }
      t.check(rejected && JSON.stringify(t.fingerprint(await t.allRecords()))===before,'Collision did not preserve prior data');
    },fixture));

    for (const mode of ['changed-value','added-record','removed-record']) {
      await test(`transaction CAS rejects ${mode} since snapshot while preserving concurrent edit`, () => execute(window, async(f,mode)=>{
        const t=nativeImportTest;await t.seed([{key:f.namespace,value:{label:'snapshot'}},{key:`${f.namespace}-saves2`,value:{label:'slot'}}]);
        const db=await t.database();let rejected=false;
        try { const expected=await t.transaction.readImportRecords(db,f.storeName,f.namespace);
          if(mode==='changed-value')await t.storage.setItem(f.namespace,{label:'concurrent'});
          if(mode==='added-record')await t.storage.setItem(`${f.namespace}-saves3`,{label:'concurrent'});
          if(mode==='removed-record')await t.storage.removeItem(`${f.namespace}-saves2`);
          const before=JSON.stringify(t.fingerprint(await t.allRecords()));
          try{await t.transaction.commitImportRecords(db,f.storeName,f.namespace,expected,[{key:f.namespace,value:{label:'new'}}],f.backupKey,{fixture:'forbidden'});}catch{rejected=true;}
          t.check(rejected && JSON.stringify(t.fingerprint(await t.allRecords()))===before,'CAS failure changed records');
        } finally {db.close();}
      },fixture,mode));
    }
    await test('transaction API refuses foreign replacement, duplicate records and unknown keys before writing', () => execute(window,async f=>{
      const t=nativeImportTest;await t.seed([{key:f.namespace,value:{label:'keep'}}]);const db=await t.database();
      try {const expected=await t.transaction.readImportRecords(db,f.storeName,f.namespace);const before=JSON.stringify(t.fingerprint(await t.allRecords()));
        for(const replacement of [[{key:f.foreignKey,value:'bad'}],[...expected,...expected],[{key:`${f.namespace}-future-data`,value:'bad'}]]){
          let rejected=false;try{await t.transaction.commitImportRecords(db,f.storeName,f.namespace,expected,replacement,f.backupKey,{fixture:'bad'});}catch{rejected=true;}
          t.check(rejected,'Unsafe transaction accepted');
        }
        t.check(JSON.stringify(t.fingerprint(await t.allRecords()))===before,'Rejected API call changed data');
      }finally{db.close();}
    },fixture));
    await test('unsupported existing Blob data is preserved when synchronous comparison rejects import',()=>execute(window,async f=>{
      const t=nativeImportTest;await t.seed([{key:f.namespace,value:new Blob(['preserve-binary'],{type:'text/plain'})}]);const db=await t.database();let rejected=false;
      try{const expected=await t.transaction.readImportRecords(db,f.storeName,f.namespace);try{await t.transaction.commitImportRecords(db,f.storeName,f.namespace,expected,[],f.backupKey,{fixture:'bad'});}catch{rejected=true;}}finally{db.close();}
      const rows=await t.allRecords();t.check(rejected && rows.length===1 && await rows[0].value.text()==='preserve-binary','Blob data changed');
    },fixture));
    await test('undo archive is recognized by normal backup export and can atomically reverse restoration',()=>execute(window,async f=>{
      const t=nativeImportTest;const scope={projectId:f.namespace.split(':')[1],legacyGameKey:'native-import-test'};
      const initial=[{key:f.namespace,value:{label:'undo-old'}},{key:`${f.namespace}-saves2`,value:null},{key:f.foreignKey,value:{label:'undo-foreign'}}];
      await t.seed(initial);const db=await t.database();
      try{
        const expected=await t.transaction.readImportRecords(db,f.storeName,f.namespace);
        const prior=await t.backup.captureSaveBackup(t.storage,scope,'before-initialization');
        await t.transaction.commitImportRecords(db,f.storeName,f.namespace,expected,[{key:f.namespace,value:{label:'undo-new'}}],f.backupKey,prior);
        const exported=await t.backup.captureSaveBackup(t.storage,scope,'manual-export');
        await t.backup.verifySaveBackup(exported,scope);
        const retained=exported.payload.preserved.find(item=>item.key===f.backupKey)?.archive;
        t.check(retained?.checksum.value===prior.checksum.value,'Normal export did not preserve the undo archive');
        const replacement=retained.payload.records.map(row=>({key:row.key,value:t.backup.decodePlayerBackupValue(row.value)}));
        const current=await t.transaction.readImportRecords(db,f.storeName,f.namespace);
        const reverseArchive=await t.backup.captureSaveBackup(t.storage,scope,'before-initialization');
        const reverseKey='makenovel-backup-v1:11111111-1111-4111-8111-111111111111:44444444-4444-4444-8444-444444444444';
        await t.transaction.commitImportRecords(db,f.storeName,f.namespace,current,replacement,reverseKey,reverseArchive);
        const active=(await t.allRecords()).filter(row=>!row.key.startsWith('makenovel-backup-v1:'));
        t.check(JSON.stringify(t.fingerprint(active))===JSON.stringify(t.fingerprint(initial)),'Undo did not restore exact prior current-version data');
        await t.backup.verifySaveBackup(await t.backup.captureSaveBackup(t.storage,scope,'manual-export'),scope);
        return{preservedUndoCopies:2,foreignRecordsUnchanged:true};
      }finally{db.close();}
    },fixture));
    window.destroy();

    await test('another real renderer with shared session rejects import before operation',()=>pair(async(first,second)=>{
      await acquire(first);await acquire(second);
      const result=await execute(first,async ns=>{const t=nativeImportTest;t.compatibility.beginSaveImport();let entered=false,error='';
        try{await t.session.withExclusivePlayerImport(ns,async()=>{entered=true;});}catch(e){error=e.message;}
        return{entered,error,enabled:t.compatibility.isSaveStorageEnabled(),restart:t.compatibility.isSaveImportRestartRequired()};},namespace);
      assert.equal(result.entered,false);assert(result.error.includes('其他游戏窗口'));assert.equal(result.enabled,false);assert.equal(result.restart,true);
      return result;
    }));
    await test('new real renderer fails fast while exclusive import lock is held',()=>pair(async(first,second)=>{
      await acquire(first);
      await execute(first,ns=>{const t=nativeImportTest;t.compatibility.beginSaveImport();
        window.entered=new Promise(resolve=>window.markEntered=resolve);window.hold=new Promise(resolve=>window.releaseHold=resolve);
        window.importing=t.session.withExclusivePlayerImport(ns,async()=>{window.markEntered();await window.hold;});return true;},namespace);
      await execute(first,()=>window.entered);
      const result=await execute(second,async ns=>{const t=nativeImportTest;const started=performance.now();let error='';try{await t.session.initializePlayerStorageSession(ns);}catch(e){error=e.message;}return{error,elapsedMs:performance.now()-started,enabled:t.compatibility.isSaveStorageEnabled()};},namespace);
      assert(result.error.includes('正在恢复'));assert(result.elapsedMs<2000);assert.equal(result.enabled,false);
      await execute(first,async()=>{window.releaseHold();await window.importing;});return result;
    }));

    for(const mode of ['import','reinitialize','pagehide']) {
      await test(`already-issued storage write retains shared lease until drain during ${mode}`,()=>pair(async(first,second)=>{
        await acquire(first);
        await execute(first,ns=>{const t=nativeImportTest;const original=t.storage.setItem.bind(t.storage);
          window.writeStarted=new Promise(resolve=>window.markWriteStarted=resolve);window.writeDelay=new Promise(resolve=>window.releaseWrite=resolve);
          t.storage.setItem=async(...args)=>{window.markWriteStarted();await window.writeDelay;return original(...args);};
          window.writing=t.session.setPlayerStorage(ns,{label:'drained-native-write'},()=>{if(!t.compatibility.isSaveStorageEnabled())throw new Error('stale write');});
          return true;},namespace);
        await execute(first,()=>window.writeStarted);
        await execute(first,(ns,mode)=>{const t=nativeImportTest;window.operationEntered=false;
          if(mode==='import'){t.compatibility.beginSaveImport();window.pending=t.session.withExclusivePlayerImport(ns,async()=>{window.operationEntered=true;window.observed=await t.storage.getItem(ns);});}
          if(mode==='reinitialize'){window.pending=t.session.initializePlayerStorageSession(ns).then(()=>{window.operationEntered=true;});}
          if(mode==='pagehide'){window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}));window.pending=t.session.settlePlayerStorageWrites();}
          return true;},namespace,mode);
        assert.equal(await probe(second),false,'Lease released before old write completed');
        assert.equal(await execute(first,()=>window.operationEntered),false);
        await execute(first,async()=>{window.releaseWrite();await window.writing;await window.pending;});
        if(mode==='import')assert.equal(await execute(first,()=>window.observed.label),'drained-native-write');
        if(mode==='reinitialize')assert.equal(await probe(second),false,'Replacement shared lease missing');
        if(mode==='pagehide'){
          assert.equal(await probe(second),true,'Pagehide did not release drained lease');
          const enabled=await execute(first,()=>{window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));return nativeImportTest.compatibility.isSaveStorageEnabled();});assert.equal(enabled,false);
        }
        return{exclusiveBlockedUntilWriteSettled:true};
      }));
    }
    await test('import latch rejects later enable attempts and queued stale writes',async()=>{
      const last=await page();try{return await execute(last,async()=>{const t=nativeImportTest;t.compatibility.setSaveStorageEnabled(true);
        const epoch=t.compatibility.getSaveStorageEpoch();let touched=false;
        t.storage.setItem=async()=>{touched=true;};
        const pending=t.session.setPlayerStorage('stale',{value:1},()=>{if(!t.compatibility.isSaveStorageEnabled()||t.compatibility.getSaveStorageEpoch()!==epoch)throw new Error('stale');});
        t.compatibility.beginSaveImport();t.compatibility.setSaveStorageEnabled(true);let rejected=false;try{await pending;}catch{rejected=true;}
        t.check(rejected&&!touched&&!t.compatibility.isSaveStorageEnabled(),'Queued old-state write passed import latch');return{rejected,touched};});}finally{last.destroy();}
    });
    await test('throwing UI subscriber cannot interrupt import latch or successful completion status',async()=>{
      const last=await page();try{return await execute(last,()=>{const t=nativeImportTest;
        t.compatibility.subscribeSaveStatus(()=>{throw new Error('injected broken UI subscriber');});
        t.compatibility.setSaveStorageEnabled(true);t.compatibility.beginSaveImport();
        t.check(t.compatibility.getSaveStatus().importInProgress===true,'Pending state was not published');
        t.compatibility.finishSaveImport(true);const status=t.compatibility.getSaveStatus();
        t.check(status.importCompleted===true && status.importInProgress===false && !t.compatibility.isSaveStorageEnabled(),'Subscriber corrupted completion state');
        return{importCompleted:status.importCompleted,restartRequired:status.restartRequired};
      });}finally{last.destroy();}
    });
    await test('drain timeout keeps shared lease and prevents import while old write remains pending',()=>pair(async(first,second)=>{
      await acquire(first);
      const result=await execute(first,async ns=>{const t=nativeImportTest;const original=t.storage.setItem.bind(t.storage);
        let started;const start=new Promise(resolve=>started=resolve);const delay=new Promise(resolve=>window.releaseTimedWrite=resolve);
        t.storage.setItem=async(...args)=>{started();await delay;return original(...args);};
        window.timedWriting=t.session.setPlayerStorage(ns,{label:'timeout-delayed'},()=>{if(!t.compatibility.isSaveStorageEnabled())throw Error('stale');});
        await start;t.compatibility.beginSaveImport();let entered=false,error='';const before=performance.now();
        try{await t.session.withExclusivePlayerImport(ns,async()=>{entered=true;});}catch(e){error=e.message;}
        return{entered,error,elapsedMs:performance.now()-before,enabled:t.compatibility.isSaveStorageEnabled()};
      },namespace);
      assert.equal(result.entered,false);assert.equal(result.enabled,false);assert(result.error.includes('未释放窗口锁'));
      assert(result.elapsedMs>=9900&&result.elapsedMs<15000);assert.equal(await probe(second),false);
      await execute(first,async()=>{window.releaseTimedWrite();await window.timedWriting;});
      assert.equal(await probe(second),false,'Timed-out import must not silently release its retained session');return result;
    }));
    await test('exclusive acquisition timeout rejects a delayed real-lock callback before mutation',()=>pair(async(first,second)=>{
      await acquire(first);
      const result=await execute(first,async ns=>{const t=nativeImportTest;const original=navigator.locks.request.bind(navigator.locks);
        navigator.locks.request=(name,options,callback)=>options.mode==='exclusive'
          ?new Promise(resolve=>setTimeout(resolve,5500)).then(()=>original(name,options,callback))
          :original(name,options,callback);
        t.compatibility.beginSaveImport();let entered=false,error='';const before=performance.now();
        try{await t.session.withExclusivePlayerImport(ns,async()=>{entered=true;});}catch(e){error=e.message;}
        const elapsedMs=performance.now()-before;
        await new Promise(resolve=>setTimeout(resolve,800));navigator.locks.request=original;
        return{entered,error,elapsedMs,enabled:t.compatibility.isSaveStorageEnabled()};
      },namespace);
      assert.equal(result.entered,false);assert.equal(result.enabled,false);assert(result.error.includes('窗口锁响应超时'));
      assert(result.elapsedMs>=4900&&result.elapsedMs<7500);assert.equal(await probe(second),true);return result;
    }));
    const finalPage=await page();
    await test('commit complete persists an exact replacement and undo fixture for restart verification',async()=>{
      const rows=await execute(finalPage,async f=>{const t=nativeImportTest;await t.seed([{key:f.namespace,value:{label:'restart-old'}},{key:f.foreignKey,value:{label:'restart-foreign'}}]);const db=await t.database();
        try{const expected=await t.transaction.readImportRecords(db,f.storeName,f.namespace);await t.transaction.commitImportRecords(db,f.storeName,f.namespace,expected,[{key:f.namespace,value:{label:'restart-new'}},{key:`${f.namespace}-saves1`,value:{label:'restart-slot'}}],f.backupKey,{fixture:'restart-undo',records:expected});return t.allRecords();}finally{db.close();}},fixture);
      await fs.writeFile(path.join(runRoot,'persistent-expected.json'),JSON.stringify(rows));return{records:rows.length,processId:process.pid};
    });
  }
  await fs.writeFile(path.join(runRoot,`${phase}.json`),JSON.stringify({status:'passed',phase,versions:process.versions,cases},null,2)+'\n');
  for(const window of windows)window.destroy();clearTimeout(watchdog);app.exit(0);
}).catch(async error=>{
  console.error(error.stack||error);
  await fs.writeFile(path.join(runRoot,`${phase}.json`),JSON.stringify({status:'failed',phase,cases,error:error.stack||String(error)},null,2)+'\n').catch(()=>{});
  for(const window of windows)window.destroy();clearTimeout(watchdog);app.exit(1);
});

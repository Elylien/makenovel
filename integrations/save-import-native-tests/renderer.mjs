import * as transaction from 'makenovel:transaction';
import * as session from 'makenovel:session';
import * as compatibility from 'makenovel:compatibility';
import * as backup from 'makenovel:backup';
import localforage from 'localforage';

localforage.config({ name: 'makenovel-round23-native-import', storeName: 'player_records' });
const check = (condition, message) => { if (!condition) throw new Error(message); };
async function database() {
  await localforage.ready();
  check(localforage.driver() === localforage.INDEXEDDB, 'Native integration requires IndexedDB');
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(localforage.config('name'));
    request.onerror = () => reject(request.error);
    request.onupgradeneeded = () => { request.transaction.abort(); reject(new Error('Expected existing localforage database')); };
    request.onsuccess = () => resolve(request.result);
  });
}
async function allRecords() {
  const db = await database();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('player_records', 'readonly');
      const rows = [];
      const request = tx.objectStore('player_records').openCursor();
      request.onsuccess = () => { const cursor = request.result; if (cursor) { rows.push({key:cursor.key,value:cursor.value}); cursor.continue(); } };
      tx.oncomplete = () => resolve(rows);
      tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}
async function seed(rows) {
  const db = await database();
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction('player_records', 'readwrite');
      const store = tx.objectStore('player_records');
      store.clear();
      for (const row of rows) store.put(row.value, row.key);
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}
function fingerprint(rows) {
  return rows.map(row => [row.key, transaction.importRecordFingerprint(row.value)]).sort((a,b) => String(a[0]).localeCompare(String(b[0])));
}
globalThis.nativeImportTest = { transaction, session, compatibility, backup, storage: localforage, database, allRecords, seed, fingerprint, check };
globalThis.nativeImportReady = true;

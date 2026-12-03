// Tiny IndexedDB wrapper. Stores: assets (the performer's own files, keyed by SHA-256), projects, templates,
// brandKit, settings. Kept separate from the built-in library, which lives in app/library/ and is replaced on updates.
const DB = 'flyer-builder', VERSION = 1, STORES = ['assets', 'projects', 'templates', 'brandKit', 'settings'];
let dbp;

function open() {
  dbp ??= new Promise((res, rej) => {
    const r = indexedDB.open(DB, VERSION);
    r.onupgradeneeded = () => { for (const s of STORES) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}

async function tx(store, mode, fn) {
  const db = await open();
  return new Promise((res, rej) => {
    const t = db.transaction(store, mode), req = fn(t.objectStore(store));
    t.oncomplete = () => res(req?.result);
    t.onerror = () => rej(t.error);
  });
}

export const idbGet = (store, key) => tx(store, 'readonly', s => s.get(key));
export const idbPut = (store, key, val) => tx(store, 'readwrite', s => s.put(val, key));
export const idbDel = (store, key) => tx(store, 'readwrite', s => s.delete(key));
export const idbAll = store => tx(store, 'readonly', s => s.getAll());

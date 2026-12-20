// Tiny IndexedDB wrapper: gallery media + imported LUTs.
let dbp = null;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const r = indexedDB.open('incursion-db', 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      d.createObjectStore('media', { keyPath: 'id', autoIncrement: true });
      d.createObjectStore('luts', { keyPath: 'name' });
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  return dbp;
}

function tx(store, mode, fn) {
  return open().then(d => new Promise((resolve, reject) => {
    const t = d.transaction(store, mode);
    const rq = fn(t.objectStore(store));
    t.oncomplete = () => resolve(rq ? rq.result : undefined);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}

export const addMedia = m => tx('media', 'readwrite', s => s.add(m));
export const listMedia = () => tx('media', 'readonly', s => s.getAll()).then(a => a.sort((x, y) => y.created - x.created));
export const deleteMedia = id => tx('media', 'readwrite', s => s.delete(id));

export const putLut = l => tx('luts', 'readwrite', s => s.put(l));
export const listLuts = () => tx('luts', 'readonly', s => s.getAll());
export const deleteLut = name => tx('luts', 'readwrite', s => s.delete(name));

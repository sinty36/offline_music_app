// All music lives in IndexedDB on this device. Nothing is uploaded.
const NAME = 'offline-music';
let dbPromise;

function open() {
  dbPromise ||= new Promise((resolve, reject) => {
    const req = indexedDB.open(NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const store of ['tracks', 'files', 'art', 'playlists']) db.createObjectStore(store, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

// Runs `work` in one transaction and resolves once it has been committed.
async function tx(stores, mode, work) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(stores, mode);
    const request = work((name) => t.objectStore(name));
    t.oncomplete = () => resolve(request?.result);
    t.onerror = t.onabort = () => reject(t.error || new Error('Storage failed'));
  });
}

export const get = (store, id) => tx([store], 'readonly', (s) => s(store).get(id));
export const all = (store) => tx([store], 'readonly', (s) => s(store).getAll());
export const put = (store, value) => tx([store], 'readwrite', (s) => s(store).put(value));
export const del = (store, id) => tx([store], 'readwrite', (s) => s(store).delete(id));

// Track info and audio are saved together, so one never exists without the other.
export const putTrack = (track, blob, art) =>
  tx(['tracks', 'files', 'art'], 'readwrite', (s) => {
    s('tracks').put(track);
    s('files').put({ id: track.id, blob });
    if (art) s('art').put(art);
  });

export const delTrack = (id) =>
  tx(['tracks', 'files'], 'readwrite', (s) => {
    s('tracks').delete(id);
    s('files').delete(id);
  });

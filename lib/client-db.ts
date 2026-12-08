/** Tiny promise wrapper over IndexedDB: the device-side copy of all data (works offline). */

const DB_NAME = "my-tasks";
const DB_VERSION = 2; // 2: the notes store

export type StoreName = "spaces" | "tasks" | "attachments" | "notes" | "settings" | "outbox" | "blobs" | "meta" | "voice";

const KEY_PATHS: Record<StoreName, string> = {
  spaces: "id",
  tasks: "id",
  attachments: "id",
  notes: "id",
  settings: "key",
  outbox: "key",
  blobs: "id",
  meta: "key",
  voice: "id",
};

let dbPromise: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        for (const [name, keyPath] of Object.entries(KEY_PATHS)) {
          if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    dbPromise.catch(() => {
      dbPromise = null;
    });
  }
  return dbPromise;
}

function wrap<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function idbGetAll<T>(store: StoreName): Promise<T[]> {
  const db = await open();
  return wrap(db.transaction(store).objectStore(store).getAll() as IDBRequest<T[]>);
}

export async function idbGet<T>(store: StoreName, key: string): Promise<T | undefined> {
  const db = await open();
  return wrap(db.transaction(store).objectStore(store).get(key) as IDBRequest<T | undefined>);
}

export async function idbPutMany(store: StoreName, values: unknown[]): Promise<void> {
  if (!values.length) return;
  const db = await open();
  const tx = db.transaction(store, "readwrite");
  const os = tx.objectStore(store);
  for (const v of values) os.put(v);
  await done(tx);
}

export const idbPut = (store: StoreName, value: unknown) => idbPutMany(store, [value]);

export async function idbDelete(store: StoreName, key: string): Promise<void> {
  const db = await open();
  const tx = db.transaction(store, "readwrite");
  tx.objectStore(store).delete(key);
  await done(tx);
}

/**
 * Local-first persistence for Studio-owned resources.
 * Uses IndexedDB, falls back to localStorage, then to in-memory storage.
 */
import type { StudioExport } from './types';

export const STORE_NAMES = [
  'datasets',
  'examples',
  'prompts',
  'promptCommits',
  'evaluators',
  'experiments',
  'queues',
  'queueItems',
  'dashboards',
  'alerts',
  'automations',
  'insights',
  'modelConfigs',
  'savedViews',
  'settings',
] as const;

export type StoreName = (typeof STORE_NAMES)[number];

const DB_NAME = 'ish-studio';
const DB_VERSION = 1;
const LS_PREFIX = 'ish.studio.';

let dbPromise: Promise<IDBDatabase | null> | null = null;
const memory = new Map<StoreName, unknown[]>();

function hasWindow(): boolean {
  return typeof window !== 'undefined';
}

function notify(name: StoreName): void {
  if (!hasWindow()) return;
  try {
    window.dispatchEvent(new CustomEvent('ish:repo', { detail: { name } }));
  } catch {
    // CustomEvent is unavailable in some test environments
  }
}

function openDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        for (const name of STORE_NAMES) {
          if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

/** Test helper: forget the open connection so a fresh database can be opened. */
export async function resetIdbConnection(): Promise<void> {
  const db = await dbPromise?.catch(() => null);
  try {
    db?.close();
  } catch {
    // ignore
  }
  dbPromise = null;
  memory.clear();
}

function lsRead<T>(name: StoreName): T[] {
  if (!hasWindow()) return [...((memory.get(name) as T[] | undefined) ?? [])];
  try {
    const raw = window.localStorage.getItem(LS_PREFIX + name);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [...((memory.get(name) as T[] | undefined) ?? [])];
  }
}

function lsWrite(name: StoreName, items: unknown[]): void {
  memory.set(name, items);
  if (!hasWindow()) return;
  try {
    window.localStorage.setItem(LS_PREFIX + name, JSON.stringify(items));
  } catch {
    // quota or disabled storage: keep the in-memory copy
  }
}

async function idbAll<T>(store: StoreName): Promise<T[]> {
  const db = await openDb();
  if (!db) throw new Error('no-idb');
  return new Promise<T[]>((resolve, reject) => {
    try {
      const tx = db.transaction(store, 'readonly');
      const req = tx.objectStore(store).getAll();
      req.onsuccess = () => resolve((req.result ?? []) as T[]);
      req.onerror = () => reject(req.error);
    } catch (err) {
      reject(err);
    }
  });
}

async function idbWrite(store: StoreName, op: (objectStore: IDBObjectStore) => void): Promise<void> {
  const db = await openDb();
  if (!db) throw new Error('no-idb');
  return new Promise<void>((resolve, reject) => {
    try {
      const tx = db.transaction(store, 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
      op(tx.objectStore(store));
    } catch (err) {
      reject(err);
    }
  });
}

async function readAll<T>(name: StoreName): Promise<T[]> {
  try {
    return await idbAll<T>(name);
  } catch {
    return lsRead<T>(name);
  }
}

async function putOne<T extends { id: string }>(name: StoreName, item: T): Promise<void> {
  try {
    await idbWrite(name, (os) => os.put(item));
  } catch {
    const items = lsRead<T>(name);
    const index = items.findIndex((entry) => entry.id === item.id);
    if (index >= 0) items[index] = item;
    else items.push(item);
    lsWrite(name, items);
  }
  notify(name);
}

async function putMany<T extends { id: string }>(name: StoreName, items: T[]): Promise<void> {
  if (!items.length) return;
  try {
    await idbWrite(name, (os) => {
      for (const item of items) os.put(item);
    });
  } catch {
    const current = lsRead<T>(name);
    const byId = new Map(current.map((entry) => [entry.id, entry]));
    for (const item of items) byId.set(item.id, item);
    lsWrite(name, [...byId.values()]);
  }
  notify(name);
}

async function deleteOne(name: StoreName, id: string): Promise<void> {
  try {
    await idbWrite(name, (os) => os.delete(id));
  } catch {
    lsWrite(
      name,
      lsRead<{ id: string }>(name).filter((entry) => entry.id !== id),
    );
  }
  notify(name);
}

async function deleteMany(name: StoreName, ids: string[]): Promise<void> {
  if (!ids.length) return;
  const set = new Set(ids);
  try {
    await idbWrite(name, (os) => {
      for (const id of ids) os.delete(id);
    });
  } catch {
    lsWrite(
      name,
      lsRead<{ id: string }>(name).filter((entry) => !set.has(entry.id)),
    );
  }
  notify(name);
}

async function clearStore(name: StoreName): Promise<void> {
  try {
    await idbWrite(name, (os) => os.clear());
  } catch {
    lsWrite(name, []);
  }
  notify(name);
}

export interface Store<T extends { id: string }> {
  name: StoreName;
  list(): Promise<T[]>;
  get(id: string): Promise<T | undefined>;
  put(item: T): Promise<T>;
  remove(id: string): Promise<void>;
  bulkPut(items: T[]): Promise<void>;
  bulkRemove(ids: string[]): Promise<void>;
  clear(): Promise<void>;
}

/** Create a typed repository backed by a local object store. */
export function createStore<T extends { id: string }>(name: StoreName): Store<T> {
  return {
    name,
    list: () => readAll<T>(name),
    async get(id) {
      const items = await readAll<T>(name);
      return items.find((item) => item.id === id);
    },
    async put(item) {
      await putOne(name, item);
      return item;
    },
    remove: (id) => deleteOne(name, id),
    bulkPut: (items) => putMany(name, items),
    bulkRemove: (ids) => deleteMany(name, ids),
    clear: () => clearStore(name),
  };
}

/* --------------------------- Export and import -------------------------- */

export async function exportStudioData(): Promise<StudioExport> {
  const stores: Record<string, unknown[]> = {};
  for (const name of STORE_NAMES) {
    stores[name] = await readAll<unknown>(name);
  }
  return { format: 'ish-studio-export', version: 1, exportedAt: new Date().toISOString(), stores };
}

export async function exportStudioJson(): Promise<string> {
  return JSON.stringify(await exportStudioData(), null, 2);
}

export async function importStudioData(input: string | StudioExport): Promise<{ imported: number }> {
  let parsed: StudioExport;
  if (typeof input === 'string') {
    try {
      parsed = JSON.parse(input) as StudioExport;
    } catch {
      throw new Error('The file is not valid JSON.');
    }
  } else {
    parsed = input;
  }
  if (!parsed || parsed.format !== 'ish-studio-export' || typeof parsed.stores !== 'object' || parsed.stores == null) {
    throw new Error('The file is not an ISH Studio export.');
  }
  let imported = 0;
  for (const name of STORE_NAMES) {
    const rows = parsed.stores[name];
    if (!Array.isArray(rows)) continue;
    const valid = rows.filter((row) => row && typeof row === 'object' && typeof (row as { id?: unknown }).id === 'string');
    if (valid.length) {
      await putMany(name, valid as { id: string }[]);
      imported += valid.length;
    }
  }
  return { imported };
}

export async function clearAllStudioData(): Promise<void> {
  for (const name of STORE_NAMES) await clearStore(name);
}

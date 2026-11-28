/**
 * Website only (Phase 47): keep data in a folder the user picks, via the File System
 * Access API (Chrome/Edge). The folder handle is remembered in IndexedDB.
 */

type DirHandle = any; // FileSystemDirectoryHandle (not in every TS lib)

const DB_NAME = 'finpulse-web';
const STORE = 'handles';
const KEY = 'dataFolder';

export const isFolderStorageSupported = (): boolean =>
  typeof window !== 'undefined' && 'showDirectoryPicker' in window;

function idb<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB_NAME, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const req = run(open.result.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result as T);
      req.onerror = () => reject(req.error);
    };
  });
}

let root: DirHandle | null = null;
const listeners = new Set<() => void>();
export const onFolderChange = (fn: () => void) => { listeners.add(fn); return () => listeners.delete(fn); };
const changed = () => listeners.forEach((fn) => fn());

/** Name of the chosen folder, or null if none is usable right now. */
export const getFolderName = (): string | null =>
  root ? (isFolderStorageSupported() ? root.name || 'Data folder' : 'Browser storage') : null;

/**
 * Firefox/Safari have no folder picker: use the browser's own private storage (same API).
 * Data then stays inside this browser on this computer.
 */
async function useBrowserStorage(): Promise<DirHandle> {
  root = await navigator.storage.getDirectory();
  navigator.storage.persist?.().catch(() => undefined); // ask the browser not to clear it
  changed();
  return root;
}

/** Remembered folder from an earlier visit (permission may still need a click). */
export async function getSavedFolder(): Promise<DirHandle | null> {
  try { return (await idb<DirHandle>('readonly', (s) => s.get(KEY))) || null; } catch { return null; }
}

/** Let the user pick (or re-pick) the data folder. Must run from a click. */
export async function pickFolder(): Promise<string> {
  const handle = await (window as any).showDirectoryPicker({ id: 'finpulse-data', mode: 'readwrite' });
  await idb('readwrite', (s) => s.put(handle, KEY));
  root = handle;
  changed();
  return handle.name;
}

/**
 * Get a writable folder: the one in use, else the remembered one (asking permission again),
 * else a new pick. Asking needs a recent click, which a Save button provides.
 */
export async function ensureFolder(): Promise<DirHandle> {
  if (root) return root;
  if (!isFolderStorageSupported()) return useBrowserStorage();
  const saved = await getSavedFolder();
  if (saved) {
    const opts = { mode: 'readwrite' };
    if ((await saved.queryPermission(opts)) === 'granted' || (await saved.requestPermission(opts)) === 'granted') {
      root = saved;
      changed();
      return root;
    }
  }
  try {
    await pickFolder();
    return root!;
  } catch {
    throw new Error('Data folder chunein (upar "Data folder" button), phir dobara try karein.');
  }
}

let restoring: Promise<void> | null = null;

/** Use the remembered folder silently if the browser still allows it (checked once per page load). */
export function restoreFolder(): Promise<void> {
  restoring ??= (async () => {
    if (!isFolderStorageSupported()) { await useBrowserStorage(); return; }
    const saved = await getSavedFolder();
    if (!root && saved && (await saved.queryPermission({ mode: 'readwrite' })) === 'granted') {
      root = saved;
      changed();
    }
  })().catch(() => undefined);
  return restoring;
}

async function dirFor(parts: string[], create: boolean): Promise<DirHandle> {
  let dir = await ensureFolder();
  for (const p of parts) dir = await dir.getDirectoryHandle(p, { create });
  return dir;
}

const split = (path: string) => {
  const parts = path.split('/').filter(Boolean);
  return { dirs: parts.slice(0, -1), file: parts[parts.length - 1] };
};

export async function readJson<T>(path: string, fallback: T): Promise<T> {
  const { dirs, file } = split(path);
  try {
    const dir = await dirFor(dirs, false);
    const f = await (await dir.getFileHandle(file)).getFile();
    return JSON.parse(await f.text()) as T;
  } catch (e: any) {
    if (e?.name === 'NotFoundError') return fallback;
    throw e;
  }
}

/** File bytes, or null if the file (or the folder) is not there yet. */
export async function readBytes(path: string): Promise<Uint8Array | null> {
  const { dirs, file } = split(path);
  try {
    const dir = await dirFor(dirs, false);
    return new Uint8Array(await (await (await dir.getFileHandle(file)).getFile()).arrayBuffer());
  } catch (e: any) {
    if (e?.name === 'NotFoundError') return null;
    throw e;
  }
}

export async function writeFile(path: string, data: string | Blob | Uint8Array): Promise<void> {
  const { dirs, file } = split(path);
  const dir = await dirFor(dirs, true);
  const w = await (await dir.getFileHandle(file, { create: true })).createWritable();
  await w.write(data);
  await w.close();
}

export const writeJson = (path: string, value: unknown) => writeFile(path, JSON.stringify(value, null, 2));

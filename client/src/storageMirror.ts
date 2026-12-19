// Reliable persistence for everything the user writes or places in the
// app (text, photos, voice notes, transactions, trades, tasks, habits —
// every section).
//
// The app state lives in localStorage (`setlifest_*` keys), which is
// synchronous but small (~5 MB) and evictable: once trade photos/voice
// notes fill it, a save used to fail silently and the newest data was
// gone on the next open. This module mirrors every `setlifest_*`
// localStorage write into IndexedDB (far larger quota) and restores
// from that mirror before the app mounts, so:
//   - every change is written to localStorage immediately (same tick),
//     and mirrored to IndexedDB right after (coalesced per key, flushed
//     on pagehide / tab-hidden / blur);
//   - if a localStorage write fails (quota), the value still lives in
//     the mirror and in an in-memory overlay, so the app keeps reading
//     the newest value and the next open restores it;
//   - if the browser evicts localStorage, the mirror brings everything
//     back on the next open;
//   - deletions are mirrored as tombstones, so removed data stays
//     removed (the one-time wipe and backup restores go through the
//     same patched writes and are mirrored like everything else).
// The browser is also asked for persistent storage so the data is not
// treated as evictable cache.

const DB_NAME = 'setlifest_storage_v1';
const DB_STORE = 'kv';
const KEY_PREFIX = 'setlifest_';
// Set after a full mirror restore reconciled localStorage. While it
// stands (and the main state is present), startup can paint at once
// and reconcile in the background instead of reading every mirrored
// record (photos included) before first paint. Cleared whenever a
// localStorage write fails on quota — that is the one case where the
// newest value may live only in the mirror.
const MIRROR_OK_KEY = 'setlifest_mirror_ok_v1';

type MirrorRecord = {
  key: string;
  value: string | null; // null = tombstone (deleted)
  updatedAt: number;
};

const overlay = new Map<string, string>();
const pending = new Map<string, MirrorRecord>();
let flushTimer: number | null = null;
let writeChain: Promise<unknown> = Promise.resolve();
let installed = false;
// Keys written this session: a background restore must never roll
// them back to the mirrored (older) value.
const sessionDirty = new Set<string>();

function isAppKey(key: unknown): key is string {
  return typeof key === 'string' && key.startsWith(KEY_PREFIX);
}

function dbOpen(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(DB_STORE)) {
        req.result.createObjectStore(DB_STORE, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function dbRun<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  const db = await dbOpen();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(DB_STORE, mode);
      const req = run(tx.objectStore(DB_STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

// Write every pending record in one transaction.
export function flushStorageMirror(): Promise<void> {
  if (flushTimer !== null) {
    window.clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (pending.size === 0) return writeChain.then(() => undefined);
  const records = [...pending.values()];
  pending.clear();
  writeChain = writeChain
    .then(async () => {
      const db = await dbOpen();
      try {
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(DB_STORE, 'readwrite');
          const store = tx.objectStore(DB_STORE);
          for (const record of records) store.put(record);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error);
        });
      } finally {
        db.close();
      }
    })
    .catch(() => {
      // Mirror write failed (private mode / quota): localStorage still
      // holds the value; re-queue so the next flush retries.
      for (const record of records) {
        if (!pending.has(record.key)) pending.set(record.key, record);
      }
    });
  return writeChain.then(() => undefined);
}

function queueMirror(key: string, value: string | null) {
  pending.set(key, { key, value, updatedAt: Date.now() });
  if (flushTimer !== null) window.clearTimeout(flushTimer);
  // Coalesce bursts (typing, drags) into one IndexedDB write, still
  // effectively immediate; pagehide/hidden flushes synchronously-ish.
  flushTimer = window.setTimeout(() => {
    void flushStorageMirror();
  }, 120);
}

const rawGetItem = Storage.prototype.getItem;
const rawSetItem = Storage.prototype.setItem;
const rawRemoveItem = Storage.prototype.removeItem;
const rawClear = Storage.prototype.clear;
const rawKey = Storage.prototype.key;

function allVisibleKeys(): string[] {
  const keys = new Set<string>();
  try {
    for (let i = 0; ; i++) {
      const key = rawKey.call(window.localStorage, i);
      if (key === null) break;
      keys.add(key);
    }
  } catch {
    /* storage unavailable */
  }
  for (const key of overlay.keys()) keys.add(key);
  return [...keys];
}

// Patch localStorage so every app write is mirrored and reads always
// see the newest value (overlay wins when localStorage could not hold
// it). Non-app keys and sessionStorage are untouched.
export function installStorageMirror() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  const local = window.localStorage;

  Storage.prototype.getItem = function (key: string) {
    if (this === local && isAppKey(key) && overlay.has(key)) {
      return overlay.get(key) ?? null;
    }
    return rawGetItem.call(this, key);
  };
  Storage.prototype.setItem = function (key: string, value: string) {
    if (this !== local || !isAppKey(key)) {
      rawSetItem.call(this, key, value);
      return;
    }
    const text = String(value);
    sessionDirty.add(key);
    overlay.set(key, text);
    try {
      rawSetItem.call(this, key, text);
    } catch {
      try { rawRemoveItem.call(local, MIRROR_OK_KEY); } catch { /* ignore */ }
      // Quota: the mirror + overlay keep the newest value safe, so the
      // save still counts; free the refetchable caches and retry once.
      for (const cacheKey of [
        'setlifest_forex_calendar_v1',
        'setlifest_usd_rate_v1'
      ]) {
        if (cacheKey !== key) {
          try {
            rawRemoveItem.call(this, cacheKey);
          } catch {
            /* ignore */
          }
          overlay.delete(cacheKey);
          queueMirror(cacheKey, null);
        }
      }
      try {
        rawSetItem.call(this, key, text);
      } catch {
        /* overlay + IndexedDB mirror hold it */
      }
    }
    queueMirror(key, text);
  };
  Storage.prototype.removeItem = function (key: string) {
    rawRemoveItem.call(this, key);
    if (this === local && isAppKey(key)) {
      sessionDirty.add(key);
      overlay.delete(key);
      queueMirror(key, null);
    }
  };
  Storage.prototype.clear = function () {
    if (this === local) {
      for (const key of allVisibleKeys()) {
        if (isAppKey(key)) queueMirror(key, null);
      }
      overlay.clear();
    }
    rawClear.call(this);
  };
  Storage.prototype.key = function (index: number) {
    if (this !== local) return rawKey.call(this, index);
    return allVisibleKeys()[index] ?? null;
  };
  try {
    Object.defineProperty(local, 'length', {
      configurable: true,
      get: () => allVisibleKeys().length
    });
  } catch {
    /* length stays native; enumeration still sees overlay via key() */
  }

  const flush = () => {
    void flushStorageMirror();
  };
  window.addEventListener('pagehide', flush);
  window.addEventListener('beforeunload', flush);
  window.addEventListener('blur', flush);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush();
  });
  // Ask the browser to keep this origin's storage (not evictable cache).
  try {
    void navigator.storage?.persist?.().catch(() => undefined);
  } catch {
    /* not supported: the mirror still applies */
  }
}

// Restore the mirror into localStorage/overlay before the app reads
// its state. The mirror is at least as new as any patched write, so a
// differing value means localStorage lost or could not hold the newest
// save. On the very first run the mirror is seeded from whatever
// localStorage already holds, so existing data gains its backup at
// once. Resolves even when IndexedDB is unavailable (localStorage
// alone then behaves exactly as before).
export async function restoreStorageMirror(): Promise<void> {
  installStorageMirror();
  let records: MirrorRecord[] = [];
  try {
    records = await dbRun<MirrorRecord[]>('readonly', (store) =>
      store.getAll()
    );
  } catch {
    return;
  }
  const mirrored = new Set<string>();
  for (const record of records) {
    if (!record || !isAppKey(record.key)) continue;
    if (sessionDirty.has(record.key)) continue;
    mirrored.add(record.key);
    if (record.value === null) {
      overlay.delete(record.key);
      try {
        rawRemoveItem.call(window.localStorage, record.key);
      } catch {
        /* ignore */
      }
      continue;
    }
    if (typeof record.value !== 'string') continue;
    overlay.set(record.key, record.value);
    let current: string | null = null;
    try {
      current = rawGetItem.call(window.localStorage, record.key);
    } catch {
      current = null;
    }
    if (current !== record.value) {
      try {
        rawSetItem.call(window.localStorage, record.key, record.value);
      } catch {
        /* overlay serves the value; mirror keeps it durable */
      }
    }
  }
  // Seed the mirror with pre-existing localStorage data it has never
  // seen (first run of this build).
  for (const key of allVisibleKeys()) {
    if (!isAppKey(key) || mirrored.has(key)) continue;
    let value: string | null = null;
    try {
      value = rawGetItem.call(window.localStorage, key);
    } catch {
      value = null;
    }
    if (typeof value === 'string') queueMirror(key, value);
  }
  void flushStorageMirror();
  try {
    rawSetItem.call(window.localStorage, MIRROR_OK_KEY, '1');
  } catch {
    /* flag is an optimisation only */
  }
}

// True when startup may paint immediately: a previous restore
// reconciled storage and the main state is in localStorage. The
// caller still runs restoreStorageMirror() in the background.
export function storageMirrorFastPath(mainKey: string): boolean {
  try {
    return (
      rawGetItem.call(window.localStorage, MIRROR_OK_KEY) === '1' &&
      !!rawGetItem.call(window.localStorage, mainKey)
    );
  } catch {
    return false;
  }
}

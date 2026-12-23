// Reliable persistence for everything the user writes or places in the
// app (text, photos, voice notes, transactions, tasks, habits —
// every section).
//
// The app state lives in localStorage (`setlifest_*` keys), which is
// synchronous but small (~5 MB) and evictable: once photos fill it, a
// save used to fail silently and the newest data was gone on the next
// open. This module mirrors every `setlifest_*` localStorage write
// into IndexedDB (far larger quota) and reconciles the two on open.
//
// v1.7.1 data-loss fix: the mirror used to win unconditionally on
// restore. If an IndexedDB flush had not landed before the app was
// killed (or a flush failed), the mirror held an OLDER value than
// localStorage, and the next open rolled localStorage back to that
// stale copy — habit ticks from days earlier simply vanished. Now
// every local write stamps a per-key timestamp in a small meta entry,
// and restore only lets the mirror replace a local value when the
// mirror record is at least as new as the last local write (the
// quota case, where localStorage could not hold the newest value).
// A newer local value always wins and is pushed back into the mirror
// to heal it. Legacy data with no timestamp yet also keeps the local
// value; the mirror only fills in keys that are missing locally
// (eviction), never overwrites ones that are present.
//
// Writes: localStorage immediately (same tick), mirror right after
// (short coalescing for typing/drag bursts, flushed on pagehide /
// tab-hidden / blur / native pause). Deletions are mirrored as
// tombstones with the same timestamp rule, so removed data stays
// removed without a stale tombstone deleting newer local data.
// The browser is also asked for persistent storage so the data is
// not treated as evictable cache.

const DB_NAME = 'setlifest_storage_v1';
const DB_STORE = 'kv';
const KEY_PREFIX = 'setlifest_';
// Set after a full mirror restore reconciled localStorage. While it
// stands (and the main state is present), startup can paint at once
// and reconcile in the background instead of reading every mirrored
// record (photos included) before first paint. Cleared whenever a
// localStorage write fails on quota — that is the one case where the
// newest value may live only in the mirror. Safe with the timestamp
// rule above: a background reconcile can no longer roll a newer
// local value back to a stale mirror record.
const MIRROR_OK_KEY = 'setlifest_mirror_ok_v1';
// Per-key last-local-write timestamps ({ key: ms epoch }). Device
// bookkeeping only: never mirrored itself, excluded from backups.
const MIRROR_META_KEY = 'setlifest_mirror_meta_v1';

type MirrorRecord = {
  key: string;
  value: string | null; // null = tombstone (deleted)
  updatedAt: number;
};

const overlay = new Map<string, string>();
const pending = new Map<string, MirrorRecord>();
let flushTimer: number | null = null;
let retryTimer: number | null = null;
let flushFailures = 0;
let writeChain: Promise<unknown> = Promise.resolve();
let installed = false;
// Keys written this session: a background restore must never roll
// them back to the mirrored (older) value.
const sessionDirty = new Set<string>();

function isAppKey(key: unknown): key is string {
  return typeof key === 'string' && key.startsWith(KEY_PREFIX);
}

function isMirrorBookkeepingKey(key: unknown): boolean {
  return key === MIRROR_OK_KEY || key === MIRROR_META_KEY;
}

// Which side wins a restore conflict. Pure, so the regression test
// (scripts/test-persistence.mjs) can pin the rules down:
//  - identical values: nothing to do ('local');
//  - key missing locally: the mirror fills it back in (eviction),
//    unless a newer local deletion is on record;
//  - key present locally: the mirror wins only when its record is
//    at least as new as the last local write (same write, or the
//    quota case where only the mirror could hold it). A stale
//    mirror record — or legacy data with no local timestamp —
//    never overwrites what is already on the device.
export function mirrorRestoreDecision(
  localValue: string | null,
  localUpdatedAt: number,
  record: { value: string | null; updatedAt: number }
): 'mirror' | 'local' {
  if (record.value === localValue) return 'local';
  if (localValue === null) {
    if (record.value === null) return 'local';
    return localUpdatedAt > record.updatedAt ? 'local' : 'mirror';
  }
  if (localUpdatedAt > 0 && record.updatedAt >= localUpdatedAt) {
    return 'mirror';
  }
  return 'local';
}

const hasStorage = typeof Storage !== 'undefined';
const rawGetItem = hasStorage ? Storage.prototype.getItem : null;
const rawSetItem = hasStorage ? Storage.prototype.setItem : null;
const rawRemoveItem = hasStorage ? Storage.prototype.removeItem : null;
const rawClear = hasStorage ? Storage.prototype.clear : null;
const rawKey = hasStorage ? Storage.prototype.key : null;

let metaCache: Record<string, number> | null = null;

function loadMeta(): Record<string, number> {
  if (metaCache) return metaCache;
  metaCache = {};
  try {
    const parsed = JSON.parse(
      rawGetItem?.call(window.localStorage, MIRROR_META_KEY) || 'null'
    );
    if (parsed && typeof parsed === 'object') {
      for (const [key, value] of Object.entries(parsed)) {
        const at = Number(value);
        if (isAppKey(key) && Number.isFinite(at) && at > 0) {
          metaCache[key] = at;
        }
      }
    }
  } catch {
    /* meta unreadable: legacy rules apply (local value wins) */
  }
  return metaCache;
}

function stampMeta(key: string, at: number) {
  const meta = loadMeta();
  if ((meta[key] || 0) >= at) return;
  meta[key] = at;
  try {
    rawSetItem?.call(
      window.localStorage,
      MIRROR_META_KEY,
      JSON.stringify(meta)
    );
  } catch {
    /* quota: the in-memory stamp still guards this session */
  }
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
      flushFailures = 0;
    })
    .catch(() => {
      // Mirror write failed (private mode / quota / blocked DB):
      // localStorage still holds the value; re-queue and retry a
      // few times on a timer instead of waiting for the next
      // pagehide, which may never come before the app is killed.
      for (const record of records) {
        if (!pending.has(record.key)) pending.set(record.key, record);
      }
      flushFailures += 1;
      if (flushFailures <= 10 && retryTimer === null) {
        retryTimer = window.setTimeout(() => {
          retryTimer = null;
          void flushStorageMirror();
        }, 3000);
      }
    });
  return writeChain.then(() => undefined);
}

function queueMirror(key: string, value: string | null, at = Date.now()) {
  const existing = pending.get(key);
  if (existing && existing.updatedAt > at) return;
  pending.set(key, { key, value, updatedAt: at });
  if (flushTimer !== null) window.clearTimeout(flushTimer);
  // Coalesce bursts (typing, drags) into one IndexedDB write, still
  // effectively immediate; pagehide/hidden/pause flushes at once.
  flushTimer = window.setTimeout(() => {
    void flushStorageMirror();
  }, 50);
}

function allVisibleKeys(): string[] {
  const keys = new Set<string>();
  try {
    for (let i = 0; ; i++) {
      const key = rawKey?.call(window.localStorage, i);
      if (key === null || key === undefined) break;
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
  if (installed || typeof window === 'undefined' || !hasStorage) return;
  installed = true;
  const local = window.localStorage;

  Storage.prototype.getItem = function (key: string) {
    if (this === local && isAppKey(key) && overlay.has(key)) {
      return overlay.get(key) ?? null;
    }
    return rawGetItem!.call(this, key);
  };
  Storage.prototype.setItem = function (key: string, value: string) {
    if (this !== local || !isAppKey(key) || isMirrorBookkeepingKey(key)) {
      rawSetItem!.call(this, key, value);
      return;
    }
    const text = String(value);
    const at = Date.now();
    sessionDirty.add(key);
    overlay.set(key, text);
    stampMeta(key, at);
    try {
      rawSetItem!.call(this, key, text);
    } catch {
      try {
        rawRemoveItem!.call(local, MIRROR_OK_KEY);
      } catch {
        /* ignore */
      }
      // Quota: the mirror + overlay keep the newest value safe, so the
      // save still counts; free the refetchable caches and retry once.
      for (const cacheKey of [
        'setlifest_forex_calendar_v1',
        'setlifest_usd_rate_v1'
      ]) {
        if (cacheKey !== key) {
          try {
            rawRemoveItem!.call(this, cacheKey);
          } catch {
            /* ignore */
          }
          overlay.delete(cacheKey);
          stampMeta(cacheKey, at);
          queueMirror(cacheKey, null, at);
        }
      }
      try {
        rawSetItem!.call(this, key, text);
      } catch {
        /* overlay + IndexedDB mirror hold it */
      }
    }
    queueMirror(key, text, at);
  };
  Storage.prototype.removeItem = function (key: string) {
    rawRemoveItem!.call(this, key);
    if (this === local && isAppKey(key) && !isMirrorBookkeepingKey(key)) {
      const at = Date.now();
      sessionDirty.add(key);
      overlay.delete(key);
      stampMeta(key, at);
      queueMirror(key, null, at);
    }
  };
  Storage.prototype.clear = function () {
    if (this === local) {
      const at = Date.now();
      for (const key of allVisibleKeys()) {
        if (isAppKey(key) && !isMirrorBookkeepingKey(key)) {
          stampMeta(key, at);
          queueMirror(key, null, at);
        }
      }
      overlay.clear();
    }
    rawClear!.call(this);
  };
  Storage.prototype.key = function (index: number) {
    if (this !== local) return rawKey!.call(this, index);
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

// Reconcile the mirror with localStorage before (or, on the fast
// path, while) the app reads its state. The timestamp rule in
// mirrorRestoreDecision decides every conflict, so a stale mirror
// can never roll newer local data back, and a newer mirror record
// (quota / eviction) still restores what localStorage lost. Where
// the local value wins, it is pushed back into the mirror to heal
// it. Resolves even when IndexedDB is unavailable (localStorage
// alone then behaves exactly as before).
export async function restoreStorageMirror(): Promise<void> {
  installStorageMirror();
  if (typeof window === 'undefined' || !hasStorage) return;
  let records: MirrorRecord[] = [];
  try {
    records = await dbRun<MirrorRecord[]>('readonly', (store) =>
      store.getAll()
    );
  } catch {
    return;
  }
  const meta = loadMeta();
  const mirrored = new Set<string>();
  for (const record of records) {
    if (!record || !isAppKey(record.key)) continue;
    if (isMirrorBookkeepingKey(record.key)) continue;
    if (typeof record.updatedAt !== 'number') continue;
    if (sessionDirty.has(record.key)) continue;
    mirrored.add(record.key);
    let current: string | null = null;
    try {
      current = rawGetItem!.call(window.localStorage, record.key);
    } catch {
      current = null;
    }
    const decision = mirrorRestoreDecision(
      current,
      meta[record.key] || 0,
      record
    );
    if (decision === 'local') {
      // Local value is the truth. Heal the mirror when it disagrees,
      // so the stale copy cannot resurface on a later open.
      if (current !== record.value) {
        queueMirror(record.key, current, Math.max(Date.now(), record.updatedAt + 1));
      }
      continue;
    }
    // Mirror wins: restore it into localStorage/overlay.
    stampMeta(record.key, record.updatedAt);
    if (record.value === null) {
      overlay.delete(record.key);
      try {
        rawRemoveItem!.call(window.localStorage, record.key);
      } catch {
        /* ignore */
      }
      continue;
    }
    if (typeof record.value !== 'string') continue;
    overlay.set(record.key, record.value);
    try {
      rawSetItem!.call(window.localStorage, record.key, record.value);
    } catch {
      /* overlay serves the value; mirror keeps it durable */
    }
  }
  // Seed the mirror with pre-existing localStorage data it has never
  // seen (first run of this build), stamping it so later conflicts
  // have a local timestamp to compare against.
  for (const key of allVisibleKeys()) {
    if (!isAppKey(key) || mirrored.has(key)) continue;
    if (isMirrorBookkeepingKey(key) || sessionDirty.has(key)) continue;
    let value: string | null = null;
    try {
      value = rawGetItem!.call(window.localStorage, key);
    } catch {
      value = null;
    }
    if (typeof value === 'string') {
      const at = meta[key] || Date.now();
      stampMeta(key, at);
      queueMirror(key, value, at);
    }
  }
  void flushStorageMirror();
  try {
    rawSetItem!.call(window.localStorage, MIRROR_OK_KEY, '1');
  } catch {
    /* flag is an optimisation only */
  }
}

// True when startup may paint immediately: a previous restore
// reconciled storage and the main state is in localStorage. The
// caller still runs restoreStorageMirror() in the background, and
// the timestamp rule keeps that reconcile from rolling anything back.
export function storageMirrorFastPath(mainKey: string): boolean {
  try {
    return (
      rawGetItem?.call(window.localStorage, MIRROR_OK_KEY) === '1' &&
      !!rawGetItem?.call(window.localStorage, mainKey)
    );
  } catch {
    return false;
  }
}

// ---- Google Drive auto-sync decision (pure, regression-tested) ----
// The rule that protects local data: an automatic pull may only
// replace what is on this device when the device is empty, or when
// local data is provably unchanged since the last sync, or when a
// recorded local-change time proves the Drive backup is newer. A
// missing/rolled-back change stamp, or a first sync on a device
// that already holds data, resolves in favour of the local copy
// (push), never an automatic overwrite by an older/unknown remote.
export type GoogleSyncDecision = 'pull' | 'push' | 'saved';

export function googleSyncDecision(input: {
  firstSyncOnThisSurface: boolean;
  localLooksEmpty: boolean;
  localUnchanged: boolean;
  driveUnchanged: boolean;
  localChangedAt: number;
  driveTime: number;
}): GoogleSyncDecision {
  if (input.firstSyncOnThisSurface) {
    return input.localLooksEmpty ? 'pull' : 'push';
  }
  if (input.localLooksEmpty && !input.localUnchanged) return 'pull';
  if (input.driveUnchanged) return input.localUnchanged ? 'saved' : 'push';
  if (input.localUnchanged) return 'pull';
  if (input.localChangedAt > 0 && input.localChangedAt <= input.driveTime) {
    return 'pull';
  }
  return 'push';
}

// True when an app-data object carries no real user content. Used
// for both sides of a sync: an empty local device pulls, and an
// empty remote backup never overwrites a non-empty device.
export function appDataLooksEmpty(data: unknown): boolean {
  const d = (data && typeof data === 'object' ? data : {}) as Record<
    string,
    unknown
  >;
  const library = (
    d.library && typeof d.library === 'object' ? d.library : {}
  ) as Record<string, unknown>;
  const profile = (
    d.profile && typeof d.profile === 'object' ? d.profile : {}
  ) as Record<string, unknown>;
  const listEmpty = (list: unknown) =>
    !Array.isArray(list) || list.length === 0;
  return (
    !profile.avatar &&
    listEmpty(d.goals) &&
    listEmpty(d.tasks) &&
    listEmpty(d.goodHabits) &&
    listEmpty(d.badHabits) &&
    listEmpty(d.financeSavings) &&
    listEmpty(d.financeCurrencies) &&
    listEmpty(d.financeGoals) &&
    listEmpty(d.calendarNotes) &&
    listEmpty(d.roadmaps) &&
    listEmpty(library.books) &&
    listEmpty(library.courses) &&
    listEmpty(library.challenges) &&
    listEmpty(library.finance)
  );
}

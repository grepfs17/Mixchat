import type { EmoteCache, ChannelGroupCache } from "./types";

const DB_NAME = "mixchat_emotes";
const DB_VERSION = 1;
const STORE_NAME = "emotes";

type CacheRecord = {
  cacheKey: string;
  data: EmoteCache | ChannelGroupCache;
  updatedAt: number;
};

function isIDBAvailable(): boolean {
  return typeof window !== "undefined" && !!window.indexedDB;
}

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "cacheKey" });
      }
    };
  });
}

export async function getEmoteCache<T = EmoteCache>(
  cacheKey: string,
): Promise<T | null> {
  if (!isIDBAvailable()) {
    try {
      const raw = localStorage.getItem(cacheKey);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed as T | null;
    } catch {
      return null;
    }
  }

  try {
    const db = await openDB();
    const tx = db.transaction(STORE_NAME, "readonly");
    const store = tx.objectStore(STORE_NAME);
    const req = store.get(cacheKey);

    const record = await new Promise<CacheRecord | undefined>(
      (resolve, reject) => {
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      },
    );

    return (record?.data as T) ?? null;
  } catch {
    return null;
  }
}

export async function setEmoteCache(
  cacheKey: string,
  data: EmoteCache | ChannelGroupCache,
): Promise<void> {
  if (!isIDBAvailable()) {
    try {
      localStorage.setItem(cacheKey, JSON.stringify(data));
    } catch {
      // ignore storage errors
    }
    return;
  }

  try {
    const db = await openDB();
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    store.put({ cacheKey, data, updatedAt: Date.now() });

    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.warn("Failed to write emote cache to IndexedDB:", err);
  }
}

export async function deleteEmoteCache(cacheKey: string): Promise<void> {
  if (!isIDBAvailable()) {
    localStorage.removeItem(cacheKey);
    return;
  }

  try {
    const db = await openDB();
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    store.delete(cacheKey);

    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.warn("Failed to delete emote cache from IndexedDB:", err);
  }
}

export async function pruneExpiredEmoteCaches(maxAgeMs: number): Promise<void> {
  const cutoff = Date.now() - maxAgeMs;

  if (!isIDBAvailable()) {
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith("emotes_")) continue;
      try {
        const raw = localStorage.getItem(key);
        if (!raw) continue;
        const parsed = JSON.parse(raw) as { timestamp?: unknown };
        if (
          typeof parsed?.timestamp === "number" &&
          parsed.timestamp < cutoff
        ) {
          keysToRemove.push(key);
        }
      } catch {
        // ignore malformed entries
      }
    }
    keysToRemove.forEach((key) => localStorage.removeItem(key));
    return;
  }

  try {
    const db = await openDB();
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    const req = store.openCursor();

    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) return;
      const record = cursor.value as CacheRecord;
      const timestamp =
        typeof record.data?.timestamp === "number"
          ? record.data.timestamp
          : record.updatedAt;
      if (timestamp < cutoff) {
        cursor.delete();
      }
      cursor.continue();
    };

    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.warn("Failed to prune expired emote caches from IndexedDB:", err);
  }
}

export async function clearAllEmoteCaches(): Promise<void> {
  if (!isIDBAvailable()) {
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith("emotes_")) {
        keysToRemove.push(key);
      }
    }
    keysToRemove.forEach((key) => localStorage.removeItem(key));
    return;
  }

  try {
    const db = await openDB();
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    store.clear();

    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.warn("Failed to clear emote caches from IndexedDB:", err);
  }
}

/**
 * One-time migration: move `emotes_*` entries from localStorage to IndexedDB.
 * Safe to call repeatedly. Only migrates keys still present.
 */
export async function migrateEmoteCachesFromLocalStorage(): Promise<void> {
  if (!isIDBAvailable()) return;

  const keysToMigrate: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && key.startsWith("emotes_")) {
      keysToMigrate.push(key);
    }
  }

  if (keysToMigrate.length === 0) return;

  try {
    const db = await openDB();
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);

    for (const key of keysToMigrate) {
      try {
        const raw = localStorage.getItem(key);
        if (!raw) continue;
        const data = JSON.parse(raw);
        const updatedAt =
          typeof data?.timestamp === "number" ? data.timestamp : Date.now();
        store.put({ cacheKey: key, data, updatedAt });
        localStorage.removeItem(key);
      } catch {
        // skip malformed entries
      }
    }

    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.warn("Failed to migrate emote caches from localStorage:", err);
  }
}

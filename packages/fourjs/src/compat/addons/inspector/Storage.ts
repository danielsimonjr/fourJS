interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  readonly length?: number;
  key?(index: number): string | null;
}

const memoryStore = new Map<string, { value: string; persisted: boolean }>();

function browserStorage(): StorageLike | null {
  try {
    const host = globalThis as {
      document?: unknown;
      localStorage?: StorageLike;
    };
    if (!host.document) return null;
    const storage = host.localStorage;
    return storage &&
      typeof storage.getItem === "function" &&
      typeof storage.setItem === "function"
      ? storage
      : null;
  } catch {
    return null;
  }
}

/**
 * Reads a JSON-serialized inspector setting from `localStorage` with an
 * in-memory fallback for non-browser or restricted environments.
 */
export function getItem<T = unknown>(key: string, defaultValue?: T): T | null {
  const cached = memoryStore.get(key);
  let raw = cached?.value ?? null;
  if (!cached || cached.persisted) {
    const storage = browserStorage();
    try {
      if (storage) raw = storage.getItem(key);
    } catch {
      // The browser can reject a read after returning the storage object.
    }
  }
  if (raw === null || raw === "undefined")
    return defaultValue !== undefined ? defaultValue : null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return raw as unknown as T;
  }
}

/** Lists persisted and in-memory settings matching a prefix. */
export function storageKeys(prefix: string): string[] {
  const keys = new Set(memoryStore.keys());
  try {
    const storage = browserStorage();
    for (let index = 0; index < (storage?.length ?? 0); index++) {
      const key = storage?.key?.(index);
      if (key != null) keys.add(key);
    }
  } catch {
    // The browser can reject enumeration even when in-memory settings remain readable.
  }
  return [...keys].filter((key) => key.startsWith(prefix));
}

/**
 * Persists a JSON-serializable inspector setting to `localStorage` with an
 * in-memory fallback when storage is unavailable.
 */
export function setItem(key: string, value: unknown): void {
  const serialized = JSON.stringify(value);
  if (serialized === undefined) return;
  const cached = { value: serialized, persisted: false };
  memoryStore.set(key, cached);
  try {
    const storage = browserStorage();
    if (storage) {
      storage.setItem(key, cached.value);
      cached.persisted = true;
    }
  } catch {
    // Keep the current setting in memory when the browser rejects a write.
  }
}

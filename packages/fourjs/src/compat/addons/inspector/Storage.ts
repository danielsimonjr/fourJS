interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const memoryStore = new Map<string, string>();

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
  const storage = browserStorage();
  const raw = storage ? storage.getItem(key) : (memoryStore.get(key) ?? null);
  if (raw === null) return defaultValue !== undefined ? defaultValue : null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return raw as unknown as T;
  }
}

/**
 * Persists a JSON-serializable inspector setting to `localStorage` with an
 * in-memory fallback when storage is unavailable.
 */
export function setItem(key: string, value: unknown): void {
  const encoded = JSON.stringify(value);
  memoryStore.set(key, encoded);
  try {
    browserStorage()?.setItem(key, encoded);
  } catch {
    /* ignore storage quota or private-mode errors */
  }
}

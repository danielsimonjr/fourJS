import { assetDirectory, resolveAssetUri } from "@fourjs/assets";

/** Helpers for companion resources. The second argument of resolveURL is a
 * directory prefix, rather than the source asset's full filename. */
export class LoaderUtils {
  /** Extract the parent directory, retaining its trailing separator. */
  static extractUrlBase(url: string): string {
    const base = url.split(/[?#]/, 1)[0];
    if (/^(?:https?:)?\/\//i.test(base)) return assetDirectory(base);
    return base.slice(0, base.lastIndexOf("/") + 1) || "./";
  }

  /** Preserve relative path spelling for URL modifiers and cache keys. */
  static resolveURL(url: string, path = ""): string {
    if (typeof url !== "string" || !url) return "";
    if (/^(?:[a-z][a-z0-9+.-]*:|\/)/i.test(url))
      return resolveAssetUri(path, url);
    return path + url;
  }
}

function dictionary(): Record<string, unknown> {
  return Object.create(null) as Record<string, unknown>;
}

/** Explicitly shared, opt-in cache. Disabling lookups retains existing entries
 * until remove or clear. Cached assets remain owned by the application. */
export const Cache = {
  enabled: false,
  files: dictionary(),
  /** Store a value by its exact key when enabled. */
  add(key: string, value: unknown): void {
    if (this.enabled) this.files[key] = value;
  },
  /** Return the stored reference, or undefined for a miss or disabled cache. */
  get<T = unknown>(key: string): T | undefined {
    if (this.enabled && Object.hasOwn(this.files, key))
      return this.files[key] as T;
    return undefined;
  },
  /** Remove one entry, including while disabled. */
  remove(key: string): void {
    delete this.files[key];
  },
  /** Release all cached references without disposing caller-owned resources. */
  clear(): void {
    this.files = dictionary();
  },
};

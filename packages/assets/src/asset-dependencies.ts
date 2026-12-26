import { disposeAll, FourError, type Disposable } from "@fourjs/core";

/** The result of {@link AssetManager.loadGraph}. */
export interface AssetGraph<T> {
  /** The asset at the root URL. */
  readonly root: T;
  /**
   * Each URL in acquisition order, including the root. Registered children
   * load before their parent. Newly declared dependencies load afterward.
   * Each entry holds one `load` reference — pair with {@link AssetManager.release}.
   */
  readonly loaded: ReadonlyMap<string, unknown>;
}

/**
 * The default {@link AssetGraphLoadOptions.maximumAssets}: how many assets one
 * dependency graph may load, the root included.
 */
export const DEFAULT_MAXIMUM_GRAPH_ASSETS = 4096;

/** `{ dependencies: string[] }` on a loader result, or an empty list. */
function declaredDependencies(value: unknown): readonly string[] {
  if (typeof value !== "object" || value === null) {
    return [];
  }
  const deps = (value as { dependencies?: unknown }).dependencies;
  if (!Array.isArray(deps)) {
    return [];
  }
  const urls: string[] = [];
  for (const item of deps) {
    if (typeof item === "string") {
      urls.push(item);
    }
  }
  return urls;
}

/**
 * Tracks URL dependencies across cache evictions. Each traversal acquires one
 * reference per URL. A failed traversal releases those references and leaves
 * the previously registered edges intact.
 */
export class AssetDependencies {
  readonly #edges = new Map<string, Set<string>>();

  clear(): void {
    this.#edges.clear();
  }

  register(parentUrl: string, childUrl: string): void {
    if (parentUrl === childUrl) {
      throw new FourError(
        "INVALID_APPLICATION_STATE",
        `Cannot register "${parentUrl}" as a dependency of itself.`,
        { context: { url: parentUrl, reason: "dependency-cycle" } },
      );
    }
    const children = this.#edges.get(parentUrl);
    if (children === undefined) {
      this.#edges.set(parentUrl, new Set([childUrl]));
      return;
    }
    children.add(childUrl);
  }

  /**
   * Drops one recorded edge. Unknown pairs are a no-op.
   *
   * @returns `true` if an edge was removed.
   */
  unregister(parentUrl: string, childUrl: string): boolean {
    const children = this.#edges.get(parentUrl);
    if (children === undefined || !children.delete(childUrl)) {
      return false;
    }
    if (children.size === 0) {
      this.#edges.delete(parentUrl);
    }
    return true;
  }

  /**
   * The recorded children of `url`, in registration order. A URL with no
   * edges returns an empty array — never `undefined`.
   */
  children(url: string): readonly string[] {
    const children = this.#edges.get(url);
    return children === undefined ? [] : [...children];
  }

  async load<T>(
    rootUrl: string,
    acquireRoot: () => Promise<Disposable & { value: T }>,
    acquireChild: (url: string) => Promise<Disposable & { value: unknown }>,
    checkActive: () => void,
    maximumAssets = DEFAULT_MAXIMUM_GRAPH_ASSETS,
  ): Promise<AssetGraph<T>> {
    if (!(maximumAssets >= 1))
      throw new FourError(
        "INVALID_APPLICATION_STATE",
        `maximumAssets must be at least one; got ${String(maximumAssets)}.`,
        { context: { limitName: "maximumAssets", found: maximumAssets } },
      );
    const active = new Set<string>();
    const loaded = new Map<string, unknown>();
    const refs: Disposable[] = [];
    const discovered: [string, string][] = [];
    let visited = 0;

    const visit = async (url: string): Promise<void> => {
      // A parent already has a value while walking its declared children.
      // Only completed subtrees can be reused by a second path.
      if (active.has(url)) {
        throw new FourError(
          "ASSET_LOAD_FAILED",
          `Dependency cycle involving "${url}".`,
          { context: { url, reason: "dependency-cycle" } },
        );
      }
      if (loaded.has(url)) return;
      // Loaded documents name their own children, so the walk is bounded here
      // and not by the content.
      if (++visited > maximumAssets)
        throw new FourError(
          "ASSET_LOAD_FAILED",
          `Dependency graph of "${rootUrl}" exceeds ${String(maximumAssets)} assets.`,
          {
            context: {
              url: rootUrl,
              reason: "dependency-limit",
              limitName: "maximumAssets",
              limit: maximumAssets,
            },
          },
        );
      active.add(url);
      // Registered prerequisites descend synchronously until the first load.
      // Unwind long chains periodically without changing acquisition order.
      if (active.size % 128 === 0) await Promise.resolve();
      for (const child of this.children(url)) await visit(child);

      const ref = await (url === rootUrl ? acquireRoot() : acquireChild(url));
      refs.push(ref);
      loaded.set(url, ref.value);
      for (const child of declaredDependencies(ref.value)) {
        discovered.push([url, child]);
        await visit(child);
      }
      active.delete(url);
    };

    try {
      await visit(rootUrl);
      checkActive();
      // Publish edges only once the entire graph succeeds. A failed attempt
      // cannot poison retries or undo another traversal's registrations.
      for (const [parent, child] of discovered) this.register(parent, child);
      return { root: loaded.get(rootUrl) as T, loaded };
    } catch (error) {
      try {
        disposeAll(refs);
      } catch {
        // disposeAll attempted every release. Preserve the original load failure.
      }
      throw error;
    }
  }
}

import {
  AssetManager,
  binaryLoader,
  type AssetRequestOptions,
} from "@fourjs/assets";
import type { BufferGeometry as NativeGeometry } from "@fourjs/geometry";
import { BufferAttribute, BufferGeometry } from "../../geometry.js";

/** The lifecycle hooks used by the geometry loaders. */
export interface GeometryLoadingManager {
  resolveURL(url: string): string;
  itemStart(url: string): void;
  itemError(url: string): void;
  itemEnd(url: string): void;
  readonly abortController?: AbortController;
}

type Progress = (event: {
  loaded: number;
  total: number;
  lengthComputable: boolean;
}) => void;

/** Each request owns a bounded transfer. Decoded geometry belongs to the caller. */
export abstract class GeometryLoader<
  G extends BufferGeometry = BufferGeometry,
> {
  path = "";
  withCredentials = false;
  requestHeader: Record<string, string> = {};
  priority: NonNullable<AssetRequestOptions["priority"]> = "auto";
  cache: NonNullable<AssetRequestOptions["cache"]> = "default";
  readonly #active = new Set<AssetManager<AbortSignal>>();
  constructor(public manager?: GeometryLoadingManager) {}
  abstract parse(data: ArrayBuffer): G;
  setPath(path: string) {
    this.path = path;
    return this;
  }
  setWithCredentials(value: boolean) {
    this.withCredentials = value;
    return this;
  }
  setRequestHeader(value: Record<string, string>) {
    this.requestHeader = value;
    return this;
  }
  setPriority(value: typeof this.priority) {
    this.priority = value;
    return this;
  }
  setCache(value: typeof this.cache) {
    this.cache = value;
    return this;
  }
  abort() {
    for (const manager of this.#active) manager.abort();
    return this;
  }
  load(
    url: string,
    onLoad: (geometry: G) => void,
    onProgress?: Progress,
    onError?: (error: unknown) => void,
  ) {
    void this.#request(url, onProgress, onLoad).catch((error) => {
      if (onError) onError(error);
      else console.error(error);
    });
  }
  loadAsync(url: string, onProgress?: Progress): Promise<G> {
    return this.#request(url, onProgress);
  }
  async #request(
    url: string,
    onProgress?: Progress,
    onLoad?: (geometry: G) => void,
  ): Promise<G> {
    const manager = this.manager;
    const path = this.path + url;
    const resolved = manager?.resolveURL(path) ?? path;
    const assets = new AssetManager<AbortSignal>({
      abortController: () => new AbortController(),
      requestOptions: () => ({
        headers: this.requestHeader,
        credentials: this.withCredentials ? "include" : "same-origin",
        priority: this.priority,
        cache: this.cache,
      }),
    });
    manager?.itemStart(resolved);
    this.#active.add(assets);
    try {
      const bytes = await assets.load(resolved, binaryLoader, {
        signal: manager?.abortController?.signal,
        onProgress: onProgress
          ? ({ loaded, total }) =>
              onProgress({
                loaded,
                total: total ?? 0,
                lengthComputable: total !== null,
              })
          : undefined,
      });
      const result = this.parse(bytes);
      onLoad?.(result);
      return result;
    } catch (error) {
      manager?.itemError(resolved);
      throw error;
    } finally {
      this.#active.delete(assets);
      assets.dispose();
      manager?.itemEnd(resolved);
    }
  }
}

/** Three loader color attributes have three components, including on Magics meshes with separate opacity. */
export function geometryWithRgb(native: NativeGeometry): BufferGeometry {
  const geometry = new BufferGeometry(native);
  if (native.colors) {
    const rgb = new Float32Array(native.vertexCount * 3);
    for (let i = 0; i < native.vertexCount; i++) {
      rgb[3 * i] = native.colors[4 * i];
      rgb[3 * i + 1] = native.colors[4 * i + 1];
      rgb[3 * i + 2] = native.colors[4 * i + 2];
    }
    geometry.setAttribute(
      "color",
      new BufferAttribute(rgb, 3, false, "vertex", native.webglUsage?.colors),
    );
  }
  return geometry;
}

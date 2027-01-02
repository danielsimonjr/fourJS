import {
  binaryLoader,
  type AssetManager,
  type AssetLoadOptions,
} from "@fourjs/assets";
import type { BufferGeometry as NativeGeometry } from "@fourjs/geometry";
import { BufferAttribute, BufferGeometry } from "../../geometry.js";
import { reportLoadFailure } from "../../console.js";
import { Loader } from "../../file-loader.js";
import type { LoadingHooks, LoadingManager } from "../../loading-manager.js";

/** The lifecycle hooks used by the geometry loaders. */
export type GeometryLoadingManager = LoadingHooks;

/** Retain ownership until the caller receives the decoded model. A late
 * cancellation or an omitted completion callback leaves no live draw buffers. */
export abstract class ModelLoader<
  T,
  M extends LoadingHooks = LoadingManager,
> extends Loader<T, M> {
  protected abstract discard(model: T): void;

  override load(
    url: string,
    onLoad?: (value: T) => void,
    onProgress?: Parameters<Loader<T>["load"]>[2],
    onError?: (error: unknown) => void,
  ) {
    const release = (value: T) => this.discard(value);
    void this.request(
      url,
      onLoad ?? release,
      onProgress,
      onError ?? reportLoadFailure,
      undefined,
      release,
    );
  }
}

/** Each request owns a bounded transfer. Decoded geometry belongs to the caller. */
export abstract class GeometryLoader<
  G extends BufferGeometry = BufferGeometry,
> extends ModelLoader<G, GeometryLoadingManager> {
  protected discard(geometry: G) {
    geometry.dispose();
  }
  abstract parse(data: ArrayBuffer): G;
  protected override async fetchAndParse(
    url: string,
    assets: AssetManager<AbortSignal>,
    options: AssetLoadOptions,
  ) {
    return this.parse(await assets.load(url, binaryLoader, options));
  }
}

/** Three loader color attributes have three components, including on Magics meshes with separate opacity. */
export function geometryWithRgb(
  native: NativeGeometry,
  geometry = new BufferGeometry(native),
): BufferGeometry {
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

/** Preserve per-vertex alpha in formats that can carry it. Retain the
 * conventional three-component attribute on ordinary opaque RGB data.
 */
export function geometryWithVertexColors(native: NativeGeometry) {
  return native.colors?.some((n, i) => i % 4 === 3 && n !== 1)
    ? new BufferGeometry(native)
    : geometryWithRgb(native);
}

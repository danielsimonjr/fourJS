import {
  binaryLoader,
  type AssetManager,
  type AssetLoadOptions,
} from "@fourjs/assets";
import type { BufferGeometry as NativeGeometry } from "@fourjs/geometry";
import { BufferAttribute, BufferGeometry } from "../../geometry.js";
import { Loader } from "../../file-loader.js";
import type { LoadingHooks } from "../../loading-manager.js";

/** The lifecycle hooks used by the geometry loaders. */
export type GeometryLoadingManager = LoadingHooks;

/** Each request owns a bounded transfer. Decoded geometry belongs to the caller. */
export abstract class GeometryLoader<
  G extends BufferGeometry = BufferGeometry,
> extends Loader<G, GeometryLoadingManager> {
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

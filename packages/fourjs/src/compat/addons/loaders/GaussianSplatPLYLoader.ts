import {
  binaryLoader,
  createGaussianSplatPlyLoader,
  type AssetLoadOptions,
  type AssetManager,
} from "@fourjs/assets";
import type { BufferGeometry } from "../../geometry.js";
import { ModelLoader } from "./geometry-loader.js";
import { toResponseBody } from "./native-scene.js";
import { splatAssetToGeometry } from "./splat-geometry.js";

/** Load 3D Gaussian Splatting `.ply` clouds backed by native createGaussianSplatPlyLoader. */
export class GaussianSplatPLYLoader extends ModelLoader<BufferGeometry> {
  protected override discard(geometry: BufferGeometry): void {
    geometry.dispose();
  }

  async parse(buffer: ArrayBuffer | ArrayBufferView): Promise<BufferGeometry> {
    const asset = await createGaussianSplatPlyLoader().load(
      new Response(toResponseBody(buffer)),
      "scene.ply",
    );
    return splatAssetToGeometry(asset);
  }

  protected override async fetchAndParse(
    url: string,
    assets: AssetManager<AbortSignal>,
    options: AssetLoadOptions,
  ): Promise<BufferGeometry> {
    const bytes = await assets.load(url, binaryLoader, options);
    return this.parse(bytes);
  }
}

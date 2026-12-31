import {
  binaryLoader,
  createKsplatLoader,
  type AssetLoadOptions,
  type AssetManager,
} from "@fourjs/assets";
import type { BufferGeometry } from "../../geometry.js";
import { ModelLoader } from "./geometry-loader.js";
import { toResponseBody } from "./native-scene.js";
import { splatAssetToGeometry } from "./splat-geometry.js";

/** Load GaussianSplats3D `.ksplat` clouds backed by native createKsplatLoader. */
export class KSPLATLoader extends ModelLoader<BufferGeometry> {
  protected override discard(geometry: BufferGeometry): void {
    geometry.dispose();
  }

  async parse(buffer: ArrayBuffer | ArrayBufferView): Promise<BufferGeometry> {
    const asset = await createKsplatLoader().load(
      new Response(toResponseBody(buffer)),
      "scene.ksplat",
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

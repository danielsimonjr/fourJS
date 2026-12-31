import {
  binaryLoader,
  createSpzLoader,
  type AssetLoadOptions,
  type AssetManager,
  type SpzOptions,
} from "@fourjs/assets";
import type { BufferGeometry } from "../../geometry.js";
import { ModelLoader } from "./geometry-loader.js";
import { toResponseBody } from "./native-scene.js";
import { splatAssetToGeometry } from "./splat-geometry.js";

/** Load Niantic `.spz` (v1–v3 gzip and v4 Zstandard) Gaussian splat clouds backed by native createSpzLoader. */
export class SPZLoader extends ModelLoader<BufferGeometry> {
  spzOptions: SpzOptions = {};

  protected override discard(geometry: BufferGeometry): void {
    geometry.dispose();
  }

  async parse(buffer: ArrayBuffer | ArrayBufferView): Promise<BufferGeometry> {
    const asset = await createSpzLoader(this.spzOptions).load(
      new Response(toResponseBody(buffer)),
      "scene.spz",
    );
    return splatAssetToGeometry(asset);
  }

  async parseRawSPZ(
    buffer: ArrayBuffer | ArrayBufferView,
  ): Promise<BufferGeometry> {
    return this.parse(buffer);
  }

  async parseRawSPZV4(
    buffer: ArrayBuffer | ArrayBufferView,
    options?: SpzOptions,
  ): Promise<BufferGeometry> {
    const asset = await createSpzLoader({
      ...this.spzOptions,
      ...options,
    }).load(new Response(toResponseBody(buffer)), "scene.spz");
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

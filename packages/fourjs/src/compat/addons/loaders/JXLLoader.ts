import {
  binaryLoader,
  type AssetLoadOptions,
  type AssetManager,
} from "@fourjs/assets";
import { createJxlLoader, type JxlLoaderOptions } from "@fourjs/assets/jxl";
import { HalfFloatType } from "../../constants.js";
import {
  DataTexture,
  LinearFilter,
  LinearSRGBColorSpace,
  RGBAFormat,
} from "../../texture.js";
import { ModelLoader } from "./geometry-loader.js";
import { toResponseBody } from "./native-scene.js";

/** Decode JPEG XL `.jxl` images backed by native createJxlLoader (hardware or portable pure-TS). */
export class JXLLoader extends ModelLoader<DataTexture> {
  decoderOptions: JxlLoaderOptions = {};

  protected override discard(texture: DataTexture): void {
    texture.dispose();
  }

  async parseAsync(
    buffer: ArrayBuffer | ArrayBufferView,
  ): Promise<DataTexture> {
    const image = await createJxlLoader(this.decoderOptions).load(
      new Response(toResponseBody(buffer)),
      "image.jxl",
    );
    const halfData = new Uint16Array(
      image.data.buffer,
      image.data.byteOffset,
      image.data.byteLength / 2,
    );
    const texture = new DataTexture(
      halfData,
      image.width,
      image.height,
      RGBAFormat,
      HalfFloatType,
    );
    texture.colorSpace = LinearSRGBColorSpace;
    texture.magFilter = LinearFilter;
    texture.minFilter = LinearFilter;
    texture.flipY = false;
    texture.generateMipmaps = false;
    texture.needsUpdate = true;
    return texture;
  }

  parse(buffer: ArrayBuffer | ArrayBufferView): Promise<DataTexture> {
    return this.parseAsync(buffer);
  }

  protected override async fetchAndParse(
    url: string,
    assets: AssetManager<AbortSignal>,
    options: AssetLoadOptions,
  ): Promise<DataTexture> {
    const bytes = await assets.load(url, binaryLoader, options);
    return this.parseAsync(bytes);
  }
}

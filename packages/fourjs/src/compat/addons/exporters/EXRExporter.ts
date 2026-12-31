import { exportExr } from "@fourjs/assets";
import { DataTexture } from "../../texture.js";
import type { Target } from "../../render-target.js";
import { radianceStorage } from "../loaders/numeric-texture.js";
import { texturePixels, type TextureReader } from "./texture-read.js";
import { HalfFloatType } from "../../constants.js";

export const NO_COMPRESSION = 0,
  RLE_COMPRESSION = 1,
  ZIPS_COMPRESSION = 2,
  ZIP_COMPRESSION = 3,
  PIZ_COMPRESSION = 4;
const codecs = ["none", "rle", "zips", "zip", "piz"] as const;
type Options = { type?: number; compression?: number };

/** Encode linear floating-point RGBA textures and resolved half-float targets as OpenEXR. */
export class EXRExporter {
  parse(texture: DataTexture, options?: Options): Promise<Uint8Array>;
  parse(
    renderer: TextureReader,
    target: Target,
    options?: Options,
  ): Promise<Uint8Array>;
  async parse(
    input: DataTexture | TextureReader,
    second?: Target | Options,
    options?: Options,
  ) {
    const settings =
      input instanceof DataTexture ? (second as Options | undefined) : options;
    const sampleType = radianceStorage(settings?.type ?? HalfFloatType);
    const compression = settings?.compression ?? ZIP_COMPRESSION;
    if (!Number.isInteger(compression) || !codecs[compression])
      throw new RangeError("Unknown EXR compression.");
    const image = await texturePixels(
      input,
      input instanceof DataTexture ? undefined : (second as Target),
    );
    const { width, height, data } = image;
    if (image.channels !== 4 || data instanceof Uint8Array)
      throw new TypeError("Expected linear floating-point RGBA pixels.");
    const pixels = image.topRowFirst ? data.slice() : data;
    if (image.topRowFirst) {
      const stride = 4 * width;
      for (let y = 0; y < height; y++)
        pixels.set(
          data.subarray(stride * y, stride * (y + 1)),
          stride * (height - 1 - y),
        );
    }
    return new Uint8Array(
      await exportExr(
        { width, height, data: pixels },
        { sampleType, compression: codecs[compression] },
      ),
    );
  }
}

import { FourError } from "@fourjs/core";
import type { AssetLoader } from "./asset-manager.js";
import { createTextureLoader, type TextureLoaderOptions } from "./texture.js";

/** A linear-filtered native volume texture source containing an RGBA8 image LUT. */
export interface ImageLutSource {
  readonly dimension: "3d";
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  readonly colorSpace: "linear";
  readonly filter: "linear";
  readonly wrap: "clamp-to-edge";
  readonly data: Uint8Array;
}

/** Image decoder and limits for a strip of square LUT slices. */
export interface ImageLutOptions extends Pick<
  TextureLoaderOptions,
  | "decode"
  | "probe"
  | "requireProbe"
  | "maximumDecodedBytes"
  | "maximumWorkingBytes"
  | "maximumExpansionRatio"
> {
  /** Reverse the green axis within each blue slice. Defaults to false for top-row-first decoders. */
  readonly flipSliceRows?: boolean;
}

/** Loads a horizontal or vertical strip of square slices. Blue advances by tile, green by row and red by column. */
export function createImageLutLoader(
  options: ImageLutOptions,
): AssetLoader<ImageLutSource> {
  const decoder = createTextureLoader({
    ...options,
    name: "image-lut",
    flipY: false,
  });
  return {
    name: "image-lut",
    async load(response, url, context) {
      const image = await decoder.load(response, url, context);
      try {
        const { width, height, data } = image;
        const size = Math.min(width, height);
        if (size < 2 || Math.max(width, height) !== size * size)
          throw new FourError(
            "UNTRUSTED_INPUT_REJECTED",
            "LUT image dimensions must be N by N² or N² by N.",
            { context: { loader: "image-lut", url } },
          );
        const horizontal = width > height;
        const output = new Uint8Array(data.length);
        for (let z = 0; z < size; z++) {
          for (let y = 0; y < size; y++) {
            const row = options.flipSliceRows ? size - 1 - y : y;
            const start =
              4 *
              (horizontal ? row * width + z * size : (z * size + row) * width);
            output.set(
              data.subarray(start, start + size * 4),
              4 * (z * size + y) * size,
            );
          }
        }
        return {
          dimension: "3d",
          width: size,
          height: size,
          depth: size,
          filter: "linear",
          wrap: "clamp-to-edge",
          colorSpace: "linear",
          data: output,
        };
      } finally {
        image.dispose();
      }
    },
  };
}

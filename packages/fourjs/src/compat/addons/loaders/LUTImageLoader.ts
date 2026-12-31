import {
  parseImageLut,
  type AssetManager,
  type AssetLoadOptions,
} from "@fourjs/assets";
import { readBitmap } from "../../image-loaders.js";
import {
  checkRaster,
  imagePixels,
  type TextureImage,
} from "../../image-utils.js";
import { volume } from "./color-tables.js";
import { ModelLoader } from "./geometry-loader.js";

/** Import a horizontal or vertical strip of square color slices from an image. */
export class LUTImageLoader extends ModelLoader<ReturnType<typeof volume>> {
  flip = false;
  parse(image: TextureImage) {
    return this.#decode(image, this.flip);
  }
  #decode(image: TextureImage, flip: boolean) {
    const pixels = imagePixels(image);
    if (!(pixels?.data instanceof Uint8Array))
      throw new TypeError("Expected an RGBA8 image.");
    const { width, height, data } = pixels;
    checkRaster(width, height);
    // Host readback owns a bottom-first copy. Restore its row order before
    // splitting the strip, since flipping a vertical strip also swaps slices.
    if (pixels.bottomFirst) {
      const stride = width * 4;
      const row = new Uint8Array(stride);
      for (let y = 0; y < Math.floor(height / 2); y++) {
        const first = y * stride,
          last = (height - 1 - y) * stride;
        row.set(data.subarray(first, first + stride));
        data.copyWithin(first, last, last + stride);
        data.set(row, last);
      }
    }
    const lut = parseImageLut(data, width, height, flip);
    return volume(lut.width, lut.data);
  }
  protected discard(table: ReturnType<typeof volume>) {
    table.texture3D.dispose();
  }
  protected override async fetchAndParse(
    url: string,
    assets: AssetManager<AbortSignal>,
    options: AssetLoadOptions,
  ) {
    const { flip } = this;
    const bitmap = await readBitmap(url, assets, options, {
      colorSpaceConversion: "none",
      premultiplyAlpha: "none",
    });
    try {
      return this.#decode(bitmap, flip);
    } finally {
      bitmap.close?.();
    }
  }
}

import { FourError } from "@fourjs/core";
import type { ColorSpace } from "@fourjs/math";
import type { RasterOrigin, RasterSource } from "./raster.js";
import { DEFAULT_RASTER_MAXIMUM_BYTES } from "./raster-limits.js";
import { validateColorSpace } from "./render-target.js";

/** Straight-alpha RGBA8 pixels, tightly packed, in the declared row order. */
export interface DecodedImagePixels {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array | Uint8ClampedArray;
  /** Defaults to the top row first, as in ImageData. */
  readonly origin?: RasterOrigin;
  /** Defaults to sRGB. */
  readonly colorSpace?: ColorSpace;
}

/** Allocation ceiling and ownership policy for decoded pixel storage. */
export interface DecodedImageSourceOptions {
  /** Snapshot by default. With false, keep the array attached and invalidate the texture after edits. */
  readonly copy?: boolean;
  /** Upper bound on decoded bytes, checked before copying. Defaults to 64 MiB. */
  readonly maximumBytes?: number;
}

/** DOM-free, synchronous raster source for pixels already decoded by the host (§77a). */
export class DecodedImageSource implements RasterSource {
  readonly width: number;
  readonly height: number;
  readonly origin: RasterOrigin;
  readonly colorSpace: ColorSpace;
  readonly #data: Uint8Array | Uint8ClampedArray;

  constructor(
    image: DecodedImagePixels,
    options: DecodedImageSourceOptions = {},
  ) {
    const { maximumBytes = DEFAULT_RASTER_MAXIMUM_BYTES, copy = true } =
      options;
    if (
      typeof maximumBytes !== "number" ||
      !(maximumBytes > 0) ||
      typeof copy !== "boolean"
    )
      throw new RangeError(
        "DecodedImageSource requires a positive maximumBytes and a boolean copy option.",
      );
    const {
      width,
      height,
      data,
      origin = "top-left",
      colorSpace = "srgb",
    } = image;
    const bytes = width * height * 4;
    if (
      !Number.isSafeInteger(width) ||
      width < 1 ||
      !Number.isSafeInteger(height) ||
      height < 1 ||
      !Number.isSafeInteger(bytes) ||
      bytes > maximumBytes ||
      !(data instanceof Uint8Array || data instanceof Uint8ClampedArray) ||
      data.byteLength !== bytes
    ) {
      throw new FourError(
        "UNTRUSTED_INPUT_REJECTED",
        "Decoded image must contain exactly width × height RGBA8 pixels within maximumBytes (§96).",
      );
    }
    if (origin !== "top-left" && origin !== "bottom-left")
      throw new RangeError(
        "DecodedImageSource requires top-left or bottom-left row order.",
      );
    this.width = width;
    this.height = height;
    this.origin = origin;
    this.colorSpace = validateColorSpace(colorSpace, "DecodedImageSource");
    this.#data = copy ? new Uint8Array(data) : data;
  }

  readPixels(out: Uint8Array): void {
    if (this.#data.byteLength !== this.width * this.height * 4)
      throw new FourError(
        "INVALID_APPLICATION_STATE",
        "Borrowed image storage was resized or detached.",
      );
    out.set(this.#data);
  }
}

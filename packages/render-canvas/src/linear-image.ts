import { srgbToLinear, type RgbaPixelBuffer } from "@fourjs/math";

/** An image backed by tightly packed RGBA scalar values. */
export interface PackedImage<T extends RgbaPixelBuffer> {
  readonly width: number;
  readonly height: number;
  readonly data: T;
}

function transfer(value: number): number {
  // ImageUtils uses the linear toe for negative HDR samples.
  return value < 0 ? value / 12.92 : srgbToLinear(value);
}

/** Converts every image channel, including alpha, as in r187 ImageUtils. Integer output uses byte truncation and retains the source array type. */
export function linearizeImageData<T extends RgbaPixelBuffer>(
  source: PackedImage<T>,
): PackedImage<T> {
  const { width, height } = source;
  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width < 0 ||
    height < 0 ||
    width * height * 4 !== source.data.length
  )
    throw new RangeError(
      "Expected tightly packed RGBA pixels at the given dimensions.",
    );
  const bytes = source.data.BYTES_PER_ELEMENT === 1;
  const data = source.data.map((value) =>
    bytes ? Math.floor(255 * transfer(value / 255)) : transfer(value),
  ) as T;
  return { width, height, data };
}

interface ImageSize {
  readonly width: number;
  readonly height: number;
}
interface PixelCanvas {
  width: number;
  height: number;
  getContext(kind: "2d"): unknown;
}
interface PixelContext {
  drawImage(
    source: ImageSize,
    x: number,
    y: number,
    width: number,
    height: number,
  ): void;
  getImageData(
    x: number,
    y: number,
    width: number,
    height: number,
  ): PackedImage<Uint8ClampedArray>;
  putImageData(
    pixels: PackedImage<Uint8ClampedArray>,
    x: number,
    y: number,
  ): void;
}

/** Draws an sRGB canvas, bitmap or loaded image into a separate canvas and applies the r187 transfer to all channels. Returns the caller-owned destination. */
export function drawLinearImage<T extends PixelCanvas>(
  source: ImageSize,
  destination: T,
): T {
  if (source === destination)
    throw new RangeError(
      "Linear image conversion requires a separate destination canvas.",
    );
  destination.width = source.width;
  destination.height = source.height;
  const context = destination.getContext("2d") as PixelContext | null;
  if (!context)
    throw new Error("Image conversion requires a 2D canvas context.");
  context.drawImage(source, 0, 0, source.width, source.height);
  const pixels = context.getImageData(0, 0, source.width, source.height);
  // ImageData uses clamped assignment, matching the browser canvas path in r187.
  for (let i = 0; i < pixels.data.length; i++)
    pixels.data[i] = 255 * transfer(pixels.data[i] / 255);
  context.putImageData(pixels, 0, 0);
  return destination;
}

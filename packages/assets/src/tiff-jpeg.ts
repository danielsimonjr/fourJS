import { probeJpeg } from "./image-probe.js";
import type { TexelDecodeLike } from "./texture.js";

/** Reassemble an abbreviated JPEG block and check its dimensions before invoking the image decoder. */
export async function decodeTiffJpeg(
  block: Uint8Array,
  tables: Uint8Array | undefined,
  width: number,
  height: number,
  decode: TexelDecodeLike,
): Promise<Uint8Array> {
  if (block[0] !== 255 || block[1] !== 216)
    throw new RangeError("Invalid TIFF JPEG start marker.");
  let jpeg: Uint8Array<ArrayBuffer>;
  if (tables) {
    if (
      tables[0] !== 255 ||
      tables[1] !== 216 ||
      tables.at(-2) !== 255 ||
      tables.at(-1) !== 217
    )
      throw new RangeError("Invalid shared TIFF JPEG tables.");
    jpeg = new Uint8Array(tables.length + block.length - 4);
    jpeg.set(tables.subarray(0, -2));
    jpeg.set(block.subarray(2), tables.length - 2);
  } else jpeg = block.slice();
  const dimensions = probeJpeg(jpeg.buffer);
  if (dimensions?.width !== width || dimensions.height !== height)
    throw new RangeError("TIFF and JPEG block dimensions disagree.");
  const output = await decode(jpeg.buffer);
  if (
    output.width !== width ||
    output.height !== height ||
    output.data.length !== width * height * 4
  )
    throw new RangeError("Invalid decoded TIFF JPEG pixels.");
  return output.data;
}

const jpegWeights = [0.299, 0.587, 0.114];
const jpegReference = [0, 255, 128, 255, 128, 255];

/** Convert a JPEG decoder's full-range BT.601 RGB to the TIFF YCbCr calibration when directory tags override its defaults. */
export function tiffJpegColorTransform(
  weights: readonly number[] = jpegWeights,
  levels: readonly number[] = jpegReference,
) {
  if (
    weights.length !== 3 ||
    !weights.every((v) => v > 0 && v < 1) ||
    Math.abs(weights[0] + weights[1] + weights[2] - 1) > 0.001 ||
    levels.length !== 6 ||
    !levels.every(
      (v, i) => v >= 0 && v <= 255 && (i % 2 === 0 || v > levels[i - 1]),
    )
  )
    throw new RangeError("Invalid TIFF JPEG YCbCr calibration.");
  if (
    weights.every((v, i) => v === jpegWeights[i]) &&
    levels.every((v, i) => v === jpegReference[i])
  )
    return;
  const byte = (v: number) => Math.min(255, Math.max(0, Math.round(v)));
  const yScale = 255 / (levels[1] - levels[0]);
  const cbScale = ((2 - 2 * weights[2]) * 127) / (levels[3] - levels[2]);
  const crScale = ((2 - 2 * weights[0]) * 127) / (levels[5] - levels[4]);
  return (data: Uint8Array, offset: number) => {
    const r = data[offset],
      g = data[offset + 1],
      b = data[offset + 2];
    const luma = 0.299 * r + 0.587 * g + 0.114 * b;
    const cb = (b - luma) / 1.772 + 128,
      cr = (r - luma) / 1.402 + 128;
    const y = (luma - levels[0]) * yScale;
    const red = y + (cr - levels[4]) * crScale;
    const blue = y + (cb - levels[2]) * cbScale;
    data[offset] = byte(red);
    data[offset + 1] = byte(
      (y - weights[0] * red - weights[2] * blue) / weights[1],
    );
    data[offset + 2] = byte(blue);
  };
}

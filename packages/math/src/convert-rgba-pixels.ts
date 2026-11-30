import type { ColorManagement } from "./color-management.js";
import type { ColorRGB } from "./color.js";

/** Packed straight-alpha RGBA storage. Bytes encode normalized values and float buffers carry linear or encoded HDR values. */
export type RgbaPixelBuffer =
  Uint8Array | Uint8ClampedArray | Float32Array | Float64Array;

/** Converts packed image RGB between registered spaces. Alpha changes only when converting storage precision. Inputs and outputs may overlap. */
export function convertRgbaPixels<T extends RgbaPixelBuffer>(
  management: ColorManagement,
  source: RgbaPixelBuffer,
  from: string,
  to: string,
  output: T,
): T {
  if (source.length % 4 !== 0 || source.length !== output.length)
    throw new RangeError(
      "Expected equally sized buffers containing complete RGBA pixels.",
    );
  const sourceBytes = source.BYTES_PER_ELEMENT === 1;
  const outputBytes = output.BYTES_PER_ELEMENT === 1;
  const sameLayout =
    source.byteOffset === output.byteOffset &&
    source.BYTES_PER_ELEMENT === output.BYTES_PER_ELEMENT;
  const overlaps =
    source.buffer === output.buffer &&
    source.byteOffset < output.byteOffset + output.byteLength &&
    output.byteOffset < source.byteOffset + source.byteLength;
  const input = overlaps && !sameLayout ? source.slice() : source;
  const rgb: ColorRGB = [0, 0, 0];
  const scale = sourceBytes ? 255 : 1;
  const encode = (channel: number) =>
    Math.round(255 * Math.min(1, Math.max(0, channel)));
  for (let i = 0; i < input.length; i += 4) {
    rgb[0] = input[i] / scale;
    rgb[1] = input[i + 1] / scale;
    rgb[2] = input[i + 2] / scale;
    management.convert(rgb, from, to);
    for (let k = 0; k < 3; k++)
      output[i + k] = outputBytes ? encode(rgb[k]) : rgb[k];
    const alpha = input[i + 3] / scale;
    output[i + 3] = outputBytes ? encode(alpha) : alpha;
  }
  return output;
}

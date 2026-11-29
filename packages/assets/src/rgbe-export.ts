import type { RgbeAsset } from "./rgbe.js";

/** Encodes a single RGBE scanline channel as literal and repeat packets. */
function encodeChannel(
  bytes: Uint8Array,
  start: number,
  end: number,
  output: Uint8Array,
  offset: number,
): number {
  let literal = start;
  while (start < end) {
    let next = start + 1;
    while (next < end && next - start < 127 && bytes[next] === bytes[start])
      next++;
    if (next - start >= 4) {
      if (start > literal) {
        output[offset++] = start - literal;
        output.set(bytes.subarray(literal, start), offset);
        offset += start - literal;
      }
      output[offset++] = 128 + next - start;
      output[offset++] = bytes[start];
      start = literal = next;
    } else {
      start++;
      if (start - literal === 128 || start === end) {
        output[offset++] = start - literal;
        output.set(bytes.subarray(literal, start), offset);
        offset += start - literal;
        literal = start;
      }
    }
  }
  return offset;
}

/** Writes native bottom-row-first linear RGBA floats to a Radiance HDR file. Alpha is discarded. */
export function exportRgbe(
  image: Pick<RgbeAsset, "width" | "height" | "data"> &
    Partial<Pick<RgbeAsset, "exposure" | "gamma">>,
): Uint8Array<ArrayBuffer> {
  const { width, height, data, exposure = 1, gamma = 1 } = image;
  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width < 1 ||
    height < 1 ||
    data.length !== width * height * 4
  )
    throw new RangeError(
      "Radiance export requires positive dimensions matching the RGBA buffer.",
    );
  if (![exposure, gamma].every((value) => Number.isFinite(value) && value > 0))
    throw new RangeError(
      "Radiance exposure and gamma must be finite and positive.",
    );
  const header = new TextEncoder().encode(
    `#?RADIANCE\nFORMAT=32-bit_rle_rgbe\nEXPOSURE=${exposure}\nGAMMA=${gamma}\n\n-Y ${height} +X ${width}\n`,
  );
  const rle = width >= 8 && width <= 32767;
  // Each run saves at least two bytes, enough to cover the surrounding literal packet headers.
  const rowLimit = 4 * width + (rle ? 4 + 4 * Math.ceil(width / 128) : 0);
  const out = new Uint8Array(header.length + height * rowLimit);
  out.set(header);
  const scanline = new Uint8Array(4 * width);
  let offset = header.length;
  for (let y = height - 1; y >= 0; y--) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const peak = Math.max(data[i], data[i + 1], data[i + 2]);
      if (
        !Number.isFinite(peak) ||
        Math.min(data[i], data[i + 1], data[i + 2]) < 0 ||
        peak > 2 ** 127
      )
        throw new RangeError(
          "Radiance RGB components must be finite, nonnegative and within the RGBE range.",
        );
      const exponent = peak === 0 ? -128 : Math.ceil(Math.log2(peak));
      const scale = exponent < -127 ? 0 : 255 / 2 ** exponent;
      const dst = rle ? x : 4 * x;
      const stride = rle ? width : 1;
      for (let c = 0; c < 3; c++)
        scanline[dst + c * stride] = Math.round(data[i + c] * scale);
      scanline[dst + 3 * stride] = scale === 0 ? 0 : exponent + 128;
    }
    if (rle) {
      out.set([2, 2, width >> 8, width & 255], offset);
      offset += 4;
      for (let c = 0; c < 4; c++)
        offset = encodeChannel(
          scanline,
          c * width,
          (c + 1) * width,
          out,
          offset,
        );
    } else {
      out.set(scanline, offset);
      offset += scanline.length;
    }
  }
  return out.slice(0, offset);
}

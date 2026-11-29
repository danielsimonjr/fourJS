import {
  createTextureLoader,
  type DecodedTexels,
  type TextureLoaderOptions,
} from "./texture.js";

/** Sampling, orientation and decoded-size limits for a TGA texture. */
export type TgaTextureOptions = Omit<
  TextureLoaderOptions,
  "probe" | "decode" | "requireProbe" | "maximumWorkingBytes"
>;

/** Returns dimensions before the texture loader allocates decoded pixels. */
function dimensions(encoded: ArrayBuffer) {
  if (encoded.byteLength < 18) throw new RangeError("Truncated TGA header.");
  const header = new DataView(encoded);
  return {
    width: header.getUint16(12, true),
    height: header.getUint16(14, true),
  };
}

/** Decodes direct, grayscale and indexed TGA pixels in top-left scan order. */
function decode(encoded: ArrayBuffer): DecodedTexels {
  const { width, height } = dimensions(encoded);
  const bytes = new Uint8Array(encoded);
  const header = new DataView(encoded);
  const type = bytes[2];
  const kind = type & 7;
  const indexed = kind === 1;
  const gray = kind === 3;
  const depth = bytes[16];
  const descriptor = bytes[17];
  const paletteFirst = header.getUint16(3, true);
  const paletteCount = header.getUint16(5, true);
  const colorDepth = indexed ? bytes[7] : depth;
  if (
    ![1, 2, 3, 9, 10, 11].includes(type) ||
    descriptor & 192 ||
    bytes[1] !== Number(indexed) ||
    (indexed && (!paletteCount || ![8, 16].includes(depth))) ||
    !(gray ? [8, 16] : [15, 16, 24, 32]).includes(colorDepth)
  )
    throw new RangeError("Unsupported TGA pixel encoding.");
  const entryBytes = Math.ceil(colorDepth / 8);
  const pixelBytes = Math.ceil(depth / 8);
  const paletteStart = 18 + bytes[0];
  let cursor = paletteStart + (indexed ? paletteCount * entryBytes : 0);
  const pixelCount = width * height;
  const data = new Uint8Array(pixelCount * 4);
  let written = 0;
  while (written < pixelCount) {
    const packet = type >= 8 ? bytes[cursor++] : 0;
    const count = (packet & 127) + 1;
    const repeat = (packet & 128) !== 0;
    if (
      written + count > pixelCount ||
      cursor + (repeat ? 1 : count) * pixelBytes > bytes.length
    )
      throw new RangeError("Invalid TGA pixel packet.");
    const start = cursor;
    cursor += (repeat ? 1 : count) * pixelBytes;
    for (let i = 0; i < count; i++, written++) {
      let offset = start + (repeat ? 0 : i * pixelBytes);
      if (indexed) {
        const index =
          (depth === 8 ? bytes[offset] : header.getUint16(offset, true)) -
          paletteFirst;
        if (index < 0 || index >= paletteCount)
          throw new RangeError("Invalid TGA palette index.");
        offset = paletteStart + index * entryBytes;
      }
      const column = written % width;
      const row = Math.floor(written / width);
      const x = descriptor & 16 ? width - 1 - column : column;
      const y = descriptor & 32 ? row : height - 1 - row;
      const dest = (y * width + x) * 4;
      if (gray) {
        data[dest] = data[dest + 1] = data[dest + 2] = bytes[offset];
        data[dest + 3] = depth === 16 ? bytes[offset + 1] : 255;
      } else if (colorDepth <= 16) {
        const pixel = header.getUint16(offset, true);
        for (let channel = 0; channel < 3; channel++) {
          const five = (pixel >> (10 - channel * 5)) & 31;
          data[dest + channel] = (five << 3) | (five >> 2);
        }
        data[dest + 3] =
          colorDepth === 16 && descriptor & 15 && !(pixel & 32768) ? 0 : 255;
      } else {
        data[dest] = bytes[offset + 2];
        data[dest + 1] = bytes[offset + 1];
        data[dest + 2] = bytes[offset];
        data[dest + 3] = colorDepth === 32 ? bytes[offset + 3] : 255;
      }
    }
  }
  return { width, height, data };
}

/** Loads raw and RLE TGA images into native RGBA8 textures with pre-allocation limits. */
export function createTgaTextureLoader(options: TgaTextureOptions = {}) {
  return createTextureLoader({
    name: "tga",
    ...options,
    probe: dimensions,
    requireProbe: true,
    decode,
  });
}

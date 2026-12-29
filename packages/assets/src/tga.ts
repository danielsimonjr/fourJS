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

const LITTLE_ENDIAN =
  new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;

/** Returns dimensions before the texture loader allocates decoded pixels. */
function dimensions(encoded: ArrayBuffer) {
  if (encoded.byteLength < 18) throw new RangeError("Truncated TGA header.");
  const bytes = new Uint8Array(encoded, 0, 18);
  return {
    width: bytes[12] | (bytes[13] << 8),
    height: bytes[14] | (bytes[15] << 8),
  };
}

/** 4-pixel unrolled 24-bit BGR -> RGBA8 little-endian Uint32 copy (no vertical flip). */
function decodeTga24LeForward(
  bytes: Uint8Array,
  out32: Uint32Array,
  src: number,
  pixelCount: number,
): void {
  let dst = 0;
  const end4 = pixelCount - 3;
  for (; dst < end4; dst += 4, src += 12) {
    out32[dst] =
      0xff000000 | (bytes[src] << 16) | (bytes[src + 1] << 8) | bytes[src + 2];
    out32[dst + 1] =
      0xff000000 |
      (bytes[src + 3] << 16) |
      (bytes[src + 4] << 8) |
      bytes[src + 5];
    out32[dst + 2] =
      0xff000000 |
      (bytes[src + 6] << 16) |
      (bytes[src + 7] << 8) |
      bytes[src + 8];
    out32[dst + 3] =
      0xff000000 |
      (bytes[src + 9] << 16) |
      (bytes[src + 10] << 8) |
      bytes[src + 11];
  }
  for (; dst < pixelCount; dst++, src += 3) {
    out32[dst] =
      0xff000000 | (bytes[src] << 16) | (bytes[src + 1] << 8) | bytes[src + 2];
  }
}

/** Row-flipped 24-bit BGR -> RGBA8 little-endian Uint32 copy. */
function decodeTga24LeFlipped(
  bytes: Uint8Array,
  out32: Uint32Array,
  src: number,
  width: number,
  height: number,
): void {
  for (let row = height - 1; row >= 0; row--) {
    let dst = row * width;
    const dstEnd = dst + width;
    const dstEnd4 = dstEnd - 3;
    for (; dst < dstEnd4; dst += 4, src += 12) {
      out32[dst] =
        0xff000000 |
        (bytes[src] << 16) |
        (bytes[src + 1] << 8) |
        bytes[src + 2];
      out32[dst + 1] =
        0xff000000 |
        (bytes[src + 3] << 16) |
        (bytes[src + 4] << 8) |
        bytes[src + 5];
      out32[dst + 2] =
        0xff000000 |
        (bytes[src + 6] << 16) |
        (bytes[src + 7] << 8) |
        bytes[src + 8];
      out32[dst + 3] =
        0xff000000 |
        (bytes[src + 9] << 16) |
        (bytes[src + 10] << 8) |
        bytes[src + 11];
    }
    for (; dst < dstEnd; dst++, src += 3) {
      out32[dst] =
        0xff000000 |
        (bytes[src] << 16) |
        (bytes[src + 1] << 8) |
        bytes[src + 2];
    }
  }
}

/** 4-pixel unrolled 32-bit BGRA -> RGBA8 little-endian Uint32 copy (no vertical flip). */
function decodeTga32LeForward(
  bytes: Uint8Array,
  out32: Uint32Array,
  src: number,
  pixelCount: number,
): void {
  let dst = 0;
  const end4 = pixelCount - 3;
  for (; dst < end4; dst += 4, src += 16) {
    out32[dst] =
      (bytes[src + 3] << 24) |
      (bytes[src] << 16) |
      (bytes[src + 1] << 8) |
      bytes[src + 2];
    out32[dst + 1] =
      (bytes[src + 7] << 24) |
      (bytes[src + 4] << 16) |
      (bytes[src + 5] << 8) |
      bytes[src + 6];
    out32[dst + 2] =
      (bytes[src + 11] << 24) |
      (bytes[src + 8] << 16) |
      (bytes[src + 9] << 8) |
      bytes[src + 10];
    out32[dst + 3] =
      (bytes[src + 15] << 24) |
      (bytes[src + 12] << 16) |
      (bytes[src + 13] << 8) |
      bytes[src + 14];
  }
  for (; dst < pixelCount; dst++, src += 4) {
    out32[dst] =
      (bytes[src + 3] << 24) |
      (bytes[src] << 16) |
      (bytes[src + 1] << 8) |
      bytes[src + 2];
  }
}

/** Row-flipped 32-bit BGRA -> RGBA8 little-endian Uint32 copy. */
function decodeTga32LeFlipped(
  bytes: Uint8Array,
  out32: Uint32Array,
  src: number,
  width: number,
  height: number,
): void {
  for (let row = height - 1; row >= 0; row--) {
    let dst = row * width;
    const dstEnd = dst + width;
    for (; dst < dstEnd; dst++, src += 4) {
      out32[dst] =
        (bytes[src + 3] << 24) |
        (bytes[src] << 16) |
        (bytes[src + 1] << 8) |
        bytes[src + 2];
    }
  }
}

/** Decodes direct, grayscale and indexed TGA pixels in requested row order. */
function decode(encoded: ArrayBuffer, flipY: boolean): DecodedTexels {
  if (encoded.byteLength < 18) throw new RangeError("Truncated TGA header.");
  const bytes = new Uint8Array(encoded);
  const width = bytes[12] | (bytes[13] << 8);
  const height = bytes[14] | (bytes[15] << 8);
  const type = bytes[2];
  const kind = type & 7;
  const indexed = kind === 1;
  const gray = kind === 3;
  const depth = bytes[16];
  const descriptor = bytes[17];
  const paletteFirst = bytes[3] | (bytes[4] << 8);
  const paletteCount = bytes[5] | (bytes[6] << 8);
  const colorDepth = indexed ? bytes[7] : depth;
  const validType =
    type === 1 ||
    type === 2 ||
    type === 3 ||
    type === 9 ||
    type === 10 ||
    type === 11;
  const validColorDepth = gray
    ? colorDepth === 8 || colorDepth === 16
    : colorDepth === 15 ||
      colorDepth === 16 ||
      colorDepth === 24 ||
      colorDepth === 32;
  if (
    !validType ||
    (descriptor & 192) !== 0 ||
    bytes[1] !== (indexed ? 1 : 0) ||
    (indexed && (!paletteCount || (depth !== 8 && depth !== 16))) ||
    !validColorDepth
  )
    throw new RangeError("Unsupported TGA pixel encoding.");
  const entryBytes = (colorDepth + 7) >> 3;
  const pixelBytes = (depth + 7) >> 3;
  const paletteStart = 18 + bytes[0];
  let cursor = paletteStart + (indexed ? paletteCount * entryBytes : 0);
  const pixelCount = width * height;
  const data = new Uint8Array(pixelCount * 4);
  const flipX = (descriptor & 16) !== 0;
  // When flipY is true, bottom-up TGA rows (descriptor & 32 === 0) already land
  // in final bottom-first order, avoiding a second buffer allocation and copy.
  const writeTopDown = ((descriptor & 32) !== 0) !== flipY;

  // Fast paths for uncompressed direct-color 24-bit BGR and 32-bit BGRA.
  if (type === 2 && (depth === 24 || depth === 32)) {
    const needed = cursor + pixelCount * pixelBytes;
    if (needed > bytes.length)
      throw new RangeError("Invalid TGA pixel packet.");
    if (depth === 24) {
      if (LITTLE_ENDIAN && !flipX) {
        const out32 = new Uint32Array(data.buffer);
        if (writeTopDown) {
          decodeTga24LeForward(bytes, out32, cursor, pixelCount);
        } else {
          decodeTga24LeFlipped(bytes, out32, cursor, width, height);
        }
        return { width, height, data };
      }
      const rowStride = width * 4;
      let src = cursor;
      for (let row = 0; row < height; row++) {
        const y = writeTopDown ? row : height - 1 - row;
        if (!flipX) {
          let dst = y * rowStride;
          const dstEnd = dst + rowStride;
          while (dst < dstEnd) {
            data[dst] = bytes[src + 2];
            data[dst + 1] = bytes[src + 1];
            data[dst + 2] = bytes[src];
            data[dst + 3] = 255;
            src += 3;
            dst += 4;
          }
        } else {
          let dst = y * rowStride + rowStride - 4;
          const dstStart = y * rowStride;
          while (dst >= dstStart) {
            data[dst] = bytes[src + 2];
            data[dst + 1] = bytes[src + 1];
            data[dst + 2] = bytes[src];
            data[dst + 3] = 255;
            src += 3;
            dst -= 4;
          }
        }
      }
      return { width, height, data };
    }
    // 32-bit BGRA
    if (LITTLE_ENDIAN && !flipX) {
      const out32 = new Uint32Array(data.buffer);
      if (writeTopDown) {
        decodeTga32LeForward(bytes, out32, cursor, pixelCount);
      } else {
        decodeTga32LeFlipped(bytes, out32, cursor, width, height);
      }
      return { width, height, data };
    }
    const rowStride = width * 4;
    let src = cursor;
    for (let row = 0; row < height; row++) {
      const y = writeTopDown ? row : height - 1 - row;
      if (!flipX) {
        let dst = y * rowStride;
        const dstEnd = dst + rowStride;
        while (dst < dstEnd) {
          data[dst] = bytes[src + 2];
          data[dst + 1] = bytes[src + 1];
          data[dst + 2] = bytes[src];
          data[dst + 3] = bytes[src + 3];
          src += 4;
          dst += 4;
        }
      } else {
        let dst = y * rowStride + rowStride - 4;
        const dstStart = y * rowStride;
        while (dst >= dstStart) {
          data[dst] = bytes[src + 2];
          data[dst + 1] = bytes[src + 1];
          data[dst + 2] = bytes[src];
          data[dst + 3] = bytes[src + 3];
          src += 4;
          dst -= 4;
        }
      }
    }
    return { width, height, data };
  }

  const header = new DataView(encoded);
  let written = 0;
  let column = 0;
  let row = 0;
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
      const x = flipX ? width - 1 - column : column;
      const y = writeTopDown ? row : height - 1 - row;
      if (++column === width) {
        column = 0;
        row++;
      }
      const dest = (y * width + x) * 4;
      if (gray) {
        data[dest] = data[dest + 1] = data[dest + 2] = bytes[offset];
        data[dest + 3] = depth === 16 ? bytes[offset + 1] : 255;
      } else if (colorDepth <= 16) {
        const pixel = header.getUint16(offset, true);
        const r5 = (pixel >> 10) & 31;
        const g5 = (pixel >> 5) & 31;
        const b5 = pixel & 31;
        data[dest] = (r5 << 3) | (r5 >> 2);
        data[dest + 1] = (g5 << 3) | (g5 >> 2);
        data[dest + 2] = (b5 << 3) | (b5 >> 2);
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
  const flipY = options.flipY ?? true;
  return createTextureLoader({
    name: "tga",
    ...options,
    flipY: false,
    probe: dimensions,
    requireProbe: true,
    decode: (encoded) => decode(encoded, flipY),
  });
}

import { exrPlanes, planeRow, type ExrPlane } from "./exr-layout.js";
import { FourError } from "@fourjs/core";
import { decodeExrHuffman, encodeExrHuffman } from "./exr-huffman.js";

function invalid(): never {
  throw new FourError("UNTRUSTED_INPUT_REJECTED", "Invalid OpenEXR PIZ block.");
}
// Each level transforms adjacent low-pass coefficients along rows, then columns.
// Odd final rows and columns participate only in the remaining dimension.
function wavelet(
  words: Uint16Array,
  offset: number,
  width: number,
  height: number,
  stride: number,
  wide: boolean,
  decode: boolean,
) {
  function pair(i: number, j: number) {
    const a = words[i],
      b = words[j];
    if (wide) {
      if (decode) {
        const low = a - (b >> 1);
        words[j] = low;
        words[i] = low + b - 32768;
      } else {
        const shifted = (a + 32768) & 65535,
          diff = shifted - b;
        words[i] = ((shifted + b) >> 1) + (diff < 0 ? 32768 : 0);
        words[j] = diff;
      }
    } else {
      const x = (a << 16) >> 16,
        y = (b << 16) >> 16;
      if (decode) {
        const value = x + (y & 1) + (y >> 1);
        words[i] = value;
        words[j] = value - y;
      } else {
        words[i] = (x + y) >> 1;
        words[j] = x - y;
      }
    }
  }
  const min = Math.min(width, height);
  for (
    let step = decode ? 2 ** (Math.floor(Math.log2(min)) - 1) : 1;
    step >= 1 && step * 2 <= min;
    step = decode ? step / 2 : step * 2
  ) {
    const span = step * 2,
      dx = step * stride,
      dy = dx * width;
    let y = 0;
    for (; y + span <= height; y += span) {
      let x = 0;
      for (; x + span <= width; x += span) {
        const i = offset + (y * width + x) * stride;
        if (decode) {
          pair(i, i + dy);
          pair(i + dx, i + dx + dy);
        }
        pair(i, i + dx);
        pair(i + dy, i + dy + dx);
        if (!decode) {
          pair(i, i + dy);
          pair(i + dx, i + dx + dy);
        }
      }
      if (width & step) {
        const i = offset + (y * width + x) * stride;
        pair(i, i + dy);
      }
    }
    if (height & step) {
      for (let x = 0; x + span <= width; x += span) {
        const i = offset + (y * width + x) * stride;
        pair(i, i + dx);
      }
    }
  }
}
function transferChannels(
  raw: Uint8Array,
  words: Uint16Array,
  planes: readonly ExrPlane[],
  decode: boolean,
) {
  const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  let offset = 0;
  for (const plane of planes) {
    const rowWords = (plane.width * plane.size) / 2;
    for (let y = 0; y < plane.rows; y++) {
      const src = planeRow(plane, y),
        dst = offset + y * rowWords;
      for (let x = 0; x < rowWords; x++) {
        if (decode) view.setUint16(src + x * 2, words[dst + x], true);
        else words[dst + x] = view.getUint16(src + x * 2, true);
      }
    }
    offset += plane.rows * rowWords;
  }
}
function transformChannels(
  words: Uint16Array,
  planes: readonly ExrPlane[],
  max: number,
  decode: boolean,
) {
  let offset = 0;
  for (const { width, rows, size } of planes) {
    const stride = size / 2;
    for (let j = 0; j < stride; j++)
      wavelet(words, offset + j, width, rows, stride, max >= 16384, decode);
    offset += width * rows * stride;
  }
}
function makeLut(bitmap: Uint8Array, reverse: boolean) {
  const lut = new Uint16Array(65536);
  let max = 0;
  for (let value = 1; value < 65536; value++)
    if (bitmap[value >> 3] & (1 << (value & 7))) {
      max++;
      if (reverse) lut[max] = value;
      else lut[value] = max;
    }
  return { lut, max };
}
/** Decodes mixed HALF, FLOAT and UINT channel planes from one PIZ scanline block. */
export function decodeExrPiz(
  bytes: Uint8Array,
  planes: readonly ExrPlane[],
  rawSize: number,
) {
  if (bytes.length < 8) invalid();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const first = view.getUint16(0, true),
    last = view.getUint16(2, true);
  const count = Math.max(0, last - first + 1);
  if (first >= 8192 || last >= 8192 || 8 + count > bytes.length) invalid();
  const length = view.getUint32(4 + count, true);
  if (length !== bytes.length - 8 - count) invalid();
  const bitmap = new Uint8Array(8192);
  bitmap.set(bytes.subarray(4, 4 + count), first);
  const { lut, max } = makeLut(bitmap, true),
    words = new Uint16Array(rawSize / 2),
    raw = new Uint8Array(rawSize);
  decodeExrHuffman(bytes.subarray(8 + count), words);
  transformChannels(words, planes, max, true);
  for (let i = 0; i < words.length; i++) {
    if (words[i] > max) invalid();
    words[i] = lut[words[i]];
  }
  transferChannels(raw, words, planes, true);
  return raw;
}
/** Encodes mixed-width EXR samples and returns the source when packing is larger. */
export function encodeExrPiz(
  raw: Uint8Array,
  width: number,
  rows: number,
  sizes: readonly number[],
) {
  if (raw.length <= 28) return raw;
  const planes = exrPlanes(
    width,
    rows,
    0,
    sizes.map((size) => ({ size, xSampling: 1, ySampling: 1 })),
  );
  const words = new Uint16Array(raw.length / 2),
    bitmap = new Uint8Array(8192);
  transferChannels(raw, words, planes, false);
  for (const w of words) bitmap[w >> 3] |= 1 << (w & 7);
  bitmap[0] &= 254;
  let first = 8191,
    last = 0;
  for (let i = 0; i < bitmap.length; i++)
    if (bitmap[i]) {
      first = Math.min(first, i);
      last = i;
    }
  const count = Math.max(0, last - first + 1),
    prefix = 8 + count;
  if (prefix >= raw.length) return raw;
  const { lut, max } = makeLut(bitmap, false);
  for (let i = 0; i < words.length; i++) words[i] = lut[words[i]];
  transformChannels(words, planes, max, false);
  const packed = encodeExrHuffman(words, raw.length - prefix);
  if (!packed || prefix + packed.length >= raw.length) return raw;
  const out = new Uint8Array(prefix + packed.length),
    view = new DataView(out.buffer);
  view.setUint16(0, first, true);
  view.setUint16(2, last, true);
  out.set(bitmap.subarray(first, first + count), 4);
  view.setUint32(4 + count, packed.length, true);
  out.set(packed, prefix);
  return out;
}

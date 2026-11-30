import { KTX2_IDENTIFIER } from "./ktx2.js";

/** Tightly packed byte, binary16 bit patterns, or float texels for an uncompressed KTX2 image. */
export interface Ktx2Image {
  readonly width: number;
  readonly height: number;
  readonly depth?: number;
  readonly channels?: 1 | 2 | 4;
  readonly colorSpace?: "linear" | "srgb" | "none";
  readonly topRowFirst?: boolean;
  readonly data: Uint8Array | Uint16Array | Float32Array;
}

/** Writes a 2D or volume texture with explicit Vulkan format, channel descriptors and row orientation. */
export function exportKtx2(image: Ktx2Image): Uint8Array<ArrayBuffer> {
  const {
    width,
    height,
    depth,
    channels = 4,
    colorSpace = "linear",
    topRowFirst = false,
    data,
  } = image;
  if (
    !ArrayBuffer.isView(data) ||
    ![
      "[object Uint8Array]",
      "[object Uint16Array]",
      "[object Float32Array]",
    ].includes(Object.prototype.toString.call(data))
  )
    throw new RangeError(
      "KTX2 texels require unsigned bytes, binary16 bits, or float32 samples.",
    );
  if (colorSpace !== "linear" && colorSpace !== "srgb" && colorSpace !== "none")
    throw new RangeError("Unknown KTX2 color space.");
  if (
    ![width, height, depth ?? 1].every(
      (n) => Number.isSafeInteger(n) && n > 0 && n <= 0xffffffff,
    ) ||
    ![1, 2, 4].includes(channels) ||
    data.length !== width * height * (depth ?? 1) * channels
  )
    throw new RangeError(
      "KTX2 dimensions and channel count must match the texels.",
    );
  const bytes = data.BYTES_PER_ELEMENT,
    floating = bytes !== 1,
    srgb = colorSpace === "srgb";
  if (floating && srgb)
    throw new RangeError("sRGB KTX2 encoding requires byte texels.");
  const formats = { 1: [9, 16, 37], 2: [76, 83, 97], 4: [100, 103, 109] };
  const vkFormat =
    formats[bytes as 1 | 2 | 4][channels === 4 ? 2 : channels - 1] +
    (srgb ? 6 : 0);
  const dfd = 104,
    dfdSize = 28 + 16 * channels,
    kv = dfd + dfdSize;
  const orientation = new TextEncoder().encode(
    "KTXorientation\0r" + (topRowFirst ? "d" : "u") + (depth ? "i" : "") + "\0",
  );
  const kvSize = 4 + 4 * Math.ceil(orientation.length / 4);
  const alignment = Math.max(4, bytes * channels);
  const offset = alignment * Math.ceil((kv + kvSize) / alignment);
  const out = new Uint8Array(offset + data.byteLength),
    view = new DataView(out.buffer);
  const u32 = (at: number, n: number) => view.setUint32(at, n, true);
  out.set(KTX2_IDENTIFIER);
  u32(12, vkFormat);
  u32(16, bytes);
  u32(20, width);
  u32(24, height);
  u32(28, depth ?? 0);
  u32(36, 1);
  u32(40, 1);
  u32(48, dfd);
  u32(52, dfdSize);
  u32(56, kv);
  u32(60, kvSize);
  view.setBigUint64(80, BigInt(offset), true);
  view.setBigUint64(88, BigInt(data.byteLength), true);
  view.setBigUint64(96, BigInt(data.byteLength), true);
  u32(dfd, dfdSize);
  view.setUint16(dfd + 8, 2, true);
  view.setUint16(dfd + 10, dfdSize - 4, true);
  out.set([1, Number(colorSpace !== "none"), srgb ? 2 : 1, 0], dfd + 12);
  out[dfd + 20] = bytes * channels;
  for (let c = 0; c < channels; c++) {
    const at = dfd + 28 + 16 * c;
    view.setUint16(at, c * bytes * 8, true);
    out[at + 2] = bytes * 8 - 1;
    out[at + 3] =
      (c === 3 ? 15 : c) | (floating ? 0xc0 : 0) | (srgb && c === 3 ? 0x10 : 0);
    u32(at + 8, floating ? 0xbf800000 : 0);
    u32(at + 12, floating ? 0x3f800000 : 255);
  }
  u32(kv, orientation.length);
  out.set(orientation, kv + 4);
  if (bytes === 1 || new Uint8Array(new Uint16Array([1]).buffer)[0] === 1) {
    out.set(
      new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
      offset,
    );
  } else {
    const raw = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    for (let i = 0; i < raw.length; i += bytes)
      for (let j = 0; j < bytes; j++)
        out[offset + i + j] = raw[i + bytes - j - 1];
  }
  return out;
}

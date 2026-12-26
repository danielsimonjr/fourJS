import type { TextureBlockFormat } from "@fourjs/core";
import {
  blockTextureFileLoader,
  type BlockTextureFileOptions,
  type BlockTextureAsset,
} from "./legacy-block-loader.js";
import { decodeLegacySurface } from "./legacy-texture-surface.js";
import { createTextureLoader, type TextureLoaderOptions } from "./texture.js";

/** A face in DDS +X,-X,+Y,-Y,+Z,-Z order and a zero-based mip level. */
export interface DdsTextureOptions extends Omit<
  TextureLoaderOptions,
  "probe" | "decode" | "requireProbe" | "maximumWorkingBytes"
> {
  readonly face?: number;
  readonly level?: number;
}

function surface(
  encoded: ArrayBuffer,
  face: number,
  level: number,
  onBlockLevel?: (face: number, level: number, data: Uint8Array) => void,
) {
  const view = new DataView(encoded);
  const word = (offset: number) => view.getUint32(offset, true);
  if (
    encoded.byteLength < 128 ||
    word(0) !== 0x20534444 ||
    word(4) !== 124 ||
    word(76) !== 32
  )
    throw new RangeError("Invalid DDS header.");
  const width = word(16),
    height = word(12),
    flags = word(8),
    caps = word(112);
  const cube = (caps & 0x200) !== 0;
  if (
    !width ||
    !height ||
    caps & 0x200000 ||
    (cube && ((caps & 0xfc00) !== 0xfc00 || width !== height))
  )
    throw new RangeError("Expected a 2D DDS image or complete square cube.");
  const count = flags & 0x20000 ? word(28) : 1;
  if (
    !count ||
    count > 1 + Math.floor(Math.log2(Math.max(width, height))) ||
    level >= count ||
    face >= (cube ? 6 : 1)
  )
    throw new RangeError("DDS face or mip level is out of range.");
  let format =
    word(80) & 4
      ? String.fromCharCode(...new Uint8Array(encoded, 84, 4))
      : "rgb";
  let offset = 128;
  if (format === "DX10" && onBlockLevel) {
    if (
      encoded.byteLength < 148 ||
      word(132) !== 3 ||
      word(140) !== 1 ||
      Boolean(word(136) & 4) !== cube
    )
      throw new RangeError("Expected a DX10 2D DDS image or a single cubemap.");
    const dxgi = word(128);
    if (dxgi !== 95 && dxgi !== 96)
      throw new RangeError("Unsupported DX10 block format.");
    format = dxgi === 95 ? "BC6HU" : "BC6HS";
    offset = 148;
  }
  const raw = format === "rgb";
  if (onBlockLevel && (raw || width % 4 || height % 4))
    throw new RangeError(
      "Native DDS block textures require block-aligned dimensions and compressed data.",
    );
  const pixelBytes = word(88) / 8;
  const redFirst = word(92) === 255;
  if (raw) {
    if (
      !(word(80) & 0x40) ||
      ![3, 4].includes(pixelBytes) ||
      (pixelBytes === 3 && word(104) !== 0) ||
      word(96) !== 0xff00 ||
      (redFirst
        ? word(100) !== 0xff0000
        : word(92) !== 0xff0000 || word(100) !== 255) ||
      ![0, 0xff000000].includes(word(104))
    )
      throw new RangeError("Unsupported DDS channel masks.");
  } else if (
    !["DXT1", "DXT3", "DXT5", "ETC1", "BC6HU", "BC6HS"].includes(format)
  )
    throw new RangeError("Unsupported DDS block format.");
  const blockBytes = format === "DXT1" || format === "ETC1" ? 8 : 16;
  // Legacy DDS writers may align every RGB24 row to a DWORD. The header
  // only gives the base pitch, which can be identical for both layouts.
  // Prefer tight lower mips unless the entire padded chain fits exactly.
  const basePitch = flags & 8 ? word(20) : width * pixelBytes;
  const alignedPitch = (x: number) => 4 * Math.ceil((x * 3) / 4);
  let paddedMips = false;
  if (
    raw &&
    pixelBytes === 3 &&
    count > 1 &&
    basePitch === alignedPitch(width)
  ) {
    let faceBytes = basePitch * height;
    for (let m = 1; m < count; m++) {
      const w = Math.max(1, Math.floor(width / 2 ** m));
      const h = Math.max(1, Math.floor(height / 2 ** m));
      faceBytes += alignedPitch(w) * h;
    }
    paddedMips = faceBytes * (cube ? 6 : 1) === encoded.byteLength - offset;
  }
  let selected = 0,
    stride = 0,
    w = 0,
    h = 0;
  for (let f = 0; f < (cube ? 6 : 1); f++) {
    let x = width,
      y = height;
    for (let m = 0; m < count; m++) {
      const pitch = raw
        ? m === 0
          ? basePitch
          : paddedMips
            ? alignedPitch(x)
            : x * pixelBytes
        : Math.ceil(x / 4) * blockBytes;
      if (raw && pitch < x * pixelBytes)
        throw new RangeError("Invalid DDS row pitch.");
      if (f === face && m === level) {
        selected = offset;
        stride = pitch;
        w = x;
        h = y;
      }
      const size = pitch * (raw ? y : Math.ceil(y / 4));
      if (size > encoded.byteLength - offset)
        throw new RangeError("Truncated DDS surface.");
      onBlockLevel?.(f, m, new Uint8Array(encoded, offset, size));
      offset += size;
      x = Math.max(1, Math.floor(x / 2));
      y = Math.max(1, Math.floor(y / 2));
    }
  }
  return {
    cube,
    width: w,
    height: h,
    offset: selected,
    stride,
    format,
    blockBytes,
    pixelBytes,
    redFirst,
    alpha: !raw || word(104) !== 0,
  };
}

/** Decodes ETC1, legacy DXT1/3/5 and 24-bit RGB/BGR and 32-bit RGBA/BGRA DDS images into native RGBA8 textures. */
export function createDdsTextureLoader(options: DdsTextureOptions = {}) {
  const { face = 0, level = 0, ...texture } = options;
  if (![face, level].every((v) => Number.isSafeInteger(v) && v >= 0))
    throw new RangeError("DDS face and level must be nonnegative integers.");
  return createTextureLoader({
    ...texture,
    name: texture.name ?? `dds-${face}-${level}`,
    requireProbe: true,
    probe: (encoded) => surface(encoded, face, level),
    decode: (encoded) =>
      decodeLegacySurface(encoded, surface(encoded, face, level)),
  });
}

const nativeBlocks: Readonly<Record<string, TextureBlockFormat>> = {
  DXT1: "bc1-rgba-unorm",
  DXT3: "bc2-rgba-unorm",
  DXT5: "bc3-rgba-unorm",
  ETC1: "etc2-rgb8unorm",
  BC6HU: "bc6h-rgb-ufloat",
  BC6HS: "bc6h-rgb-float",
};

/** Preserves authored DDS blocks for direct upload. Omit face to retain a complete cube. */
export function createDdsBlockLoader(
  options: BlockTextureFileOptions & { colorSpace?: "linear" | "srgb" } = {},
) {
  const colorSpace = options.colorSpace ?? "linear";
  return blockTextureFileLoader<BlockTextureAsset>(
    "dds-block",
    options,
    (encoded, face, mipmaps) => {
      const slices: Uint8Array[][] = [];
      const {
        width,
        height,
        format: fourCC,
        cube,
      } = surface(encoded, face ?? 0, 0, (f, m, bytes) => {
        if ((face === undefined || f === face) && (!m || mipmaps))
          (slices[m] ??= []).push(bytes);
      });
      const format = nativeBlocks[fourCC];
      if (fourCC.startsWith("BC6H") && colorSpace !== "linear")
        throw new RangeError("Unsupported DDS block format or color space.");
      const levels = slices.map((parts) => {
        if (parts.length === 1) return parts[0];
        const data = new Uint8Array(parts[0].length * parts.length);
        parts.forEach((part, index) => data.set(part, index * part.length));
        return data;
      });
      return {
        width,
        height,
        format,
        dimension: cube && face === undefined ? "cube" : "2d",
        levels,
        colorSpace,
      };
    },
  );
}

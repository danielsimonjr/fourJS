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

function surface(encoded: ArrayBuffer, face: number, level: number) {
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
  const format =
    word(80) & 4
      ? String.fromCharCode(...new Uint8Array(encoded, 84, 4))
      : "rgb";
  const raw = format === "rgb";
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
  } else if (!["DXT1", "DXT3", "DXT5", "ETC1"].includes(format))
    throw new RangeError("Unsupported DDS block format.");
  const blockBytes = format === "DXT1" || format === "ETC1" ? 8 : 16;
  let offset = 128,
    selected = 0,
    stride = 0,
    w = 0,
    h = 0;
  for (let f = 0; f < (cube ? 6 : 1); f++) {
    let x = width,
      y = height;
    for (let m = 0; m < count; m++) {
      const pitch = raw
        ? m === 0 && flags & 8
          ? word(20)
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
      offset += pitch * (raw ? y : Math.ceil(y / 4));
      if (offset > encoded.byteLength)
        throw new RangeError("Truncated DDS surface.");
      x = Math.max(1, Math.floor(x / 2));
      y = Math.max(1, Math.floor(y / 2));
    }
  }
  return {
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

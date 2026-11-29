import { decodeLegacySurface } from "./legacy-texture-surface.js";
import { createTextureLoader, type TextureLoaderOptions } from "./texture.js";

/** Selects a cubemap face and mip level from a KTX 1.1 image. */
export interface Ktx1TextureOptions extends Omit<
  TextureLoaderOptions,
  "probe" | "decode" | "requireProbe" | "maximumWorkingBytes"
> {
  readonly face?: number;
  readonly level?: number;
}
const identifier = [
  0xab, 0x4b, 0x54, 0x58, 0x20, 0x31, 0x31, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a,
];
const blocks = new Map([
  [0x8d64, "ETC1"],
  [0x83f0, "DXT1"],
  [0x83f1, "DXT1"],
  [0x83f2, "DXT3"],
  [0x83f3, "DXT5"],
  [0x8c4c, "DXT1"],
  [0x8c4d, "DXT1"],
  [0x8c4e, "DXT3"],
  [0x8c4f, "DXT5"],
]);
const aligned = (n: number) => 4 * Math.ceil(n / 4);

function surface(encoded: ArrayBuffer, face: number, level: number) {
  const bytes = new Uint8Array(encoded),
    dv = new DataView(encoded);
  if (bytes.length < 64 || identifier.some((v, i) => bytes[i] !== v))
    throw new RangeError("Invalid KTX 1.1 header.");
  const endian = dv.getUint32(12, true);
  if (endian !== 0x04030201 && endian !== 0x01020304)
    throw new RangeError("Invalid KTX byte order.");
  const word = (i: number) => dv.getUint32(i, endian === 0x04030201);
  const type = word(16),
    glFormat = word(24),
    internal = word(28),
    faces = word(52),
    levels = Math.max(1, word(56));
  let w = word(36),
    h = word(40);
  if (
    !w ||
    !h ||
    word(44) ||
    word(48) ||
    ![1, 6].includes(faces) ||
    (faces === 6 && w !== h) ||
    face >= faces ||
    level >= levels ||
    levels > 1 + Math.floor(Math.log2(Math.max(w, h)))
  )
    throw new RangeError("Unsupported KTX dimensions, face or mip level.");
  const format = type === 0 && glFormat === 0 ? blocks.get(internal) : "rgb";
  const raw = format === "rgb",
    alpha = raw
      ? glFormat === 0x1908 || glFormat === 0x80e1
      : internal !== 0x83f0 && internal !== 0x8c4c;
  if (
    !format ||
    word(20) !== 1 ||
    (raw &&
      (type !== 0x1401 || ![0x1907, 0x1908, 0x80e0, 0x80e1].includes(glFormat)))
  )
    throw new RangeError("Unsupported KTX texel format.");
  const pixelBytes = alpha ? 4 : 3,
    blockBytes = format === "DXT1" || format === "ETC1" ? 8 : 16,
    metaEnd = 64 + word(60);
  if (metaEnd > bytes.length || metaEnd % 4)
    throw new RangeError("Invalid KTX metadata length.");
  let flipX = false,
    flipY = false,
    cursor = 64;
  const decoder = new TextDecoder();
  while (cursor < metaEnd) {
    const size = word(cursor);
    cursor += 4;
    if (size === 0 || cursor + aligned(size) > metaEnd)
      throw new RangeError("Invalid KTX key/value entry.");
    const entry = bytes.subarray(cursor, cursor + size);
    const nul = entry.indexOf(0);
    if (nul <= 0) throw new RangeError("Invalid KTX metadata key.");
    if (
      nul === 14 &&
      decoder.decode(entry.subarray(0, nul)) === "KTXOrientation"
    ) {
      if (size > 80) throw new RangeError("Invalid KTX orientation.");
      const orient = decoder
        .decode(entry.subarray(nul + 1))
        .replace(/\0+$/, "");
      const match = /^S=([rl]),T=([du])(?:,R=[io])?$/.exec(orient);
      if (!match) throw new RangeError("Invalid KTX orientation.");
      flipX = match[1] === "l";
      flipY = match[2] === "u";
    }
    cursor += aligned(size);
  }
  let width = 0,
    height = 0,
    offset = 0,
    stride = 0;
  for (let m = 0; m < levels; m++) {
    if (cursor + 4 > bytes.length)
      throw new RangeError("Truncated KTX mip header.");
    const size = word(cursor);
    cursor += 4;
    const pitch = raw ? aligned(w * pixelBytes) : Math.ceil(w / 4) * blockBytes;
    if (
      size !== pitch * (raw ? h : Math.ceil(h / 4)) ||
      cursor + aligned(size) * faces > bytes.length
    )
      throw new RangeError("Invalid KTX mip data.");
    if (m === level) {
      width = w;
      height = h;
      offset = cursor + aligned(size) * face;
      stride = pitch;
    }
    cursor += aligned(size) * faces;
    w = Math.max(1, Math.floor(w / 2));
    h = Math.max(1, Math.floor(h / 2));
  }
  return {
    width,
    height,
    offset,
    stride,
    format,
    blockBytes,
    pixelBytes,
    redFirst: glFormat === 0x1907 || glFormat === 0x1908,
    alpha,
    flipX,
    flipY,
  };
}

/** Loads byte RGB(A) and BC1/2/3 or ETC1 KTX 1.1 textures. Explicit axis metadata is normalized to top-left order. */
export function createKtx1TextureLoader(options: Ktx1TextureOptions = {}) {
  const { face = 0, level = 0, ...texture } = options;
  if (![face, level].every((n) => Number.isSafeInteger(n) && n >= 0))
    throw new RangeError("KTX face and level must be nonnegative integers.");
  return createTextureLoader({
    ...texture,
    name: texture.name ?? `ktx1-${face}-${level}`,
    requireProbe: true,
    probe: (encoded) => surface(encoded, face, level),
    decode: (encoded) => {
      const layout = surface(encoded, face, level);
      const result = decodeLegacySurface(encoded, layout);
      if (layout.flipX || layout.flipY) {
        const { width: w, height: h, data } = result;
        for (let y = 0; y < h; y++)
          for (let x = 0; x < w; x++) {
            const a = y * w + x,
              b =
                (layout.flipY ? h - 1 - y : y) * w +
                (layout.flipX ? w - 1 - x : x);
            if (a >= b) continue;
            for (let c = 0; c < 4; c++) {
              const v = data[4 * a + c];
              data[4 * a + c] = data[4 * b + c];
              data[4 * b + c] = v;
            }
          }
      }
      return result;
    },
  });
}

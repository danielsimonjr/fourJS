import {
  createTextureLoader,
  type DecodedTexels,
  type TextureLoaderOptions,
} from "./texture.js";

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
  } else if (!["DXT1", "DXT3", "DXT5"].includes(format))
    throw new RangeError("Unsupported DDS block format.");
  const blockBytes = format === "DXT1" ? 8 : 16;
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
    alpha: word(104) !== 0,
  };
}

function rgb565(value: number): number[] {
  const r = value >> 11,
    g = (value >> 5) & 63,
    b = value & 31;
  return [(r << 3) | (r >> 2), (g << 2) | (g >> 4), (b << 3) | (b >> 2), 255];
}

function decode(
  encoded: ArrayBuffer,
  face: number,
  level: number,
): DecodedTexels {
  const {
    width,
    height,
    offset,
    stride,
    format,
    blockBytes,
    pixelBytes,
    redFirst,
    alpha,
  } = surface(encoded, face, level);
  const bytes = new Uint8Array(encoded),
    view = new DataView(encoded);
  const data = new Uint8Array(width * height * 4);
  if (format === "rgb") {
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const src = offset + y * stride + x * pixelBytes,
          dst = (y * width + x) * 4;
        data[dst] = bytes[src + (redFirst ? 0 : 2)];
        data[dst + 1] = bytes[src + 1];
        data[dst + 2] = bytes[src + (redFirst ? 2 : 0)];
        data[dst + 3] = alpha ? bytes[src + 3] : 255;
      }
  } else {
    for (let y = 0; y < height; y += 4)
      for (let x = 0; x < width; x += 4) {
        const start = offset + (y / 4) * stride + (x / 4) * blockBytes,
          color = start + blockBytes - 8;
        const a = view.getUint16(color, true),
          b = view.getUint16(color + 2, true);
        const first = rgb565(a),
          second = rgb565(b),
          three = format === "DXT1" && a <= b;
        const palette = [
          first,
          second,
          [0, 0, 0, 255],
          [0, 0, 0, three ? 0 : 255],
        ];
        for (let c = 0; c < 3; c++) {
          palette[2][c] = three
            ? (first[c] + second[c]) / 2
            : (2 * first[c] + second[c]) / 3;
          if (!three) palette[3][c] = (first[c] + 2 * second[c]) / 3;
        }
        const selectors = view.getUint32(color + 4, true);
        const high = bytes[start],
          low = bytes[start + 1],
          steps = high > low ? 7 : 5;
        for (let row = 0; row < 4 && row + y < height; row++)
          for (let col = 0; col < 4 && col + x < width; col++) {
            const i = row * 4 + col,
              dst = ((y + row) * width + x + col) * 4;
            data.set(palette[(selectors >>> (2 * i)) & 3], dst);
            if (format === "DXT3")
              data[dst + 3] =
                ((bytes[start + (i >> 1)] >> (4 * (i & 1))) & 15) * 17;
            if (format === "DXT5") {
              const bit = i * 3,
                off = start + 2 + (bit >> 3);
              const index =
                ((bytes[off] | (bytes[off + 1] << 8)) >> (bit & 7)) & 7;
              if (index === 0) data[dst + 3] = high;
              else if (index === 1) data[dst + 3] = low;
              else if (index > steps) data[dst + 3] = index === 6 ? 0 : 255;
              else
                data[dst + 3] =
                  ((steps + 1 - index) * high + (index - 1) * low) / steps;
            }
          }
      }
  }
  return { width, height, data };
}

/** Decodes legacy DXT1/3/5 and 24-bit RGB/BGR and 32-bit RGBA/BGRA DDS images into native RGBA8 textures. */
export function createDdsTextureLoader(options: DdsTextureOptions = {}) {
  const { face = 0, level = 0, ...texture } = options;
  if (![face, level].every((v) => Number.isSafeInteger(v) && v >= 0))
    throw new RangeError("DDS face and level must be nonnegative integers.");
  return createTextureLoader({
    ...texture,
    name: texture.name ?? `dds-${face}-${level}`,
    requireProbe: true,
    probe: (encoded) => surface(encoded, face, level),
    decode: (encoded) => decode(encoded, face, level),
  });
}

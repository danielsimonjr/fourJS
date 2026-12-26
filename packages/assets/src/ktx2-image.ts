import { checkedLoad } from "./decode-failure.js";
import { decodeLegacySurface } from "./legacy-texture-surface.js";
import { readKtx2Level } from "./ktx2-level.js";
import { DEFAULT_MAXIMUM_BYTES, type AssetLoader } from "./asset-manager.js";
import { readBoundedBytes } from "./bounded-body.js";
import { parseKtx2, type Ktx2Info } from "./ktx2.js";
import type { Ktx2Image } from "./ktx2-export.js";

/** Selects a raw Vulkan-format KTX2 mip, cube face and array layer. Volume slices stay together. */
export interface Ktx2ImageOptions {
  readonly level?: number;
  readonly face?: number;
  readonly layer?: number;
  readonly maximumBytes?: number;
  readonly maximumWorkingBytes?: number;
  readonly decompressZstd?: (
    source: Uint8Array,
    expected: number,
  ) => Uint8Array | Promise<Uint8Array>;
}

/** A bottom-row-first typed image with the original container metadata. Packed HDR and UNORM16 expand to FLOAT. */
export interface Ktx2ImageAsset extends Ktx2Image {
  readonly info: Ktx2Info;
  readonly channels: 1 | 2 | 4;
}

const formats = new Map<number, readonly [1 | 2 | 4, 1 | 2 | 4]>([
  [131, [4, 1]],
  [132, [4, 1]],
  [133, [4, 1]],
  [134, [4, 1]],
  [135, [4, 1]],
  [136, [4, 1]],
  [137, [4, 1]],
  [138, [4, 1]],

  [9, [1, 1]],
  [15, [1, 1]],
  [16, [2, 1]],
  [22, [2, 1]],
  [37, [4, 1]],
  [43, [4, 1]],
  [76, [1, 2]],
  [83, [2, 2]],
  [97, [4, 2]],
  [100, [1, 4]],
  [103, [2, 4]],
  [109, [4, 4]],
  [91, [4, 2]],
  [122, [1, 4]],
  [123, [1, 4]],
]);

function unsignedFloat(bits: number, mantissaBits: number) {
  const exponent = bits >>> mantissaBits;
  const mantissa = bits & ((1 << mantissaBits) - 1);
  if (exponent === 31) return mantissa ? NaN : Infinity;
  return exponent === 0
    ? mantissa * 2 ** (-14 - mantissaBits)
    : (1 + mantissa / (1 << mantissaBits)) * 2 ** (exponent - 15);
}

/** Loads byte, binary16, FLOAT, RGBA16_UNORM and packed HDR images from KTX2, without a Basis transcoder. */
export function createKtx2ImageLoader(
  options: Ktx2ImageOptions = {},
): AssetLoader<Ktx2ImageAsset> {
  const {
    level = 0,
    face = 0,
    layer = 0,
    maximumBytes = DEFAULT_MAXIMUM_BYTES,
    maximumWorkingBytes = DEFAULT_MAXIMUM_BYTES,
  } = options;
  if (
    ![level, face, layer].every((n) => Number.isSafeInteger(n) && n >= 0) ||
    ![maximumBytes, maximumWorkingBytes].every(
      (n) => Number.isSafeInteger(n) && n > 0,
    )
  )
    throw new RangeError("Invalid KTX2 image selection or byte limit.");
  const loader: AssetLoader<Ktx2ImageAsset> = {
    name: "ktx2-image",
    async load(response) {
      const encoded = await readBoundedBytes(response, maximumBytes, () => {
        throw new RangeError("KTX2 exceeds its encoded byte limit.");
      });
      const info = parseKtx2(encoded, { maximumWorkingBytes }),
        layout = formats.get(info.vkFormat);
      if (!layout || info.supercompression === "basislz")
        throw new RangeError("Unsupported raw KTX2 format.");
      const [components, bytes] = layout,
        entries = info.levels,
        layers = Math.max(1, info.layerCount);
      if (
        info.typeSize !== bytes ||
        (info.depth && info.layerCount) ||
        level >= entries.length ||
        face >= info.faceCount ||
        layer >= layers ||
        entries.length >
          1 +
            Math.floor(Math.log2(Math.max(info.width, info.height, info.depth)))
      )
        throw new RangeError(
          "Invalid KTX2 image shape, component size or selection.",
        );
      const dimension = (n: number) => Math.max(1, Math.floor(n / 2 ** level));
      const width = dimension(info.width),
        height = dimension(info.height),
        depth = dimension(info.depth),
        pixels = width * height * depth;
      const packed = info.vkFormat === 122 || info.vkFormat === 123,
        normalized = info.vkFormat === 91;
      const bc = info.vkFormat >= 131 && info.vkFormat <= 138;
      const blockBytes = info.vkFormat <= 134 ? 8 : 16;
      const channels = packed ? 4 : components,
        fileStride = components * bytes,
        sliceBytes = bc
          ? Math.ceil(width / 4) * Math.ceil(height / 4) * blockBytes
          : width * height * fileStride,
        imageBytes = depth * sliceBytes;
      const entry = entries[level],
        expected = imageBytes * layers * info.faceCount,
        compressed = info.supercompression !== "none";
      if (
        !Number.isSafeInteger(expected) ||
        expected !== entry.uncompressedByteLength ||
        (!compressed && expected !== entry.byteLength)
      )
        throw new RangeError("Invalid KTX2 level length.");
      const outputBytes =
        pixels * channels * (packed || normalized ? 4 : bytes);
      if (
        encoded.byteLength +
          outputBytes +
          (bc ? width * height * 4 : 0) +
          (compressed ? expected + entry.byteLength : 0) >
        maximumWorkingBytes
      )
        throw new RangeError(
          "KTX2 decoded image exceeds its working byte limit.",
        );
      const orient =
        info.orientation ?? (info.depth ? "rdi" : info.height ? "rd" : "r");
      if (
        !(
          info.depth ? /^[rl][du][io]$/ : info.height ? /^[rl][du]$/ : /^[rl]$/
        ).test(orient)
      )
        throw new RangeError("Invalid KTX2 orientation.");
      const raw = await readKtx2Level(
        encoded,
        entry,
        info.supercompression,
        expected,
        options.decompressZstd,
      );
      const base =
        raw.byteOffset + (layer * info.faceCount + face) * imageBytes;
      const data =
        bytes === 1
          ? new Uint8Array(pixels * channels)
          : bytes === 2 && !normalized
            ? new Uint16Array(pixels * channels)
            : new Float32Array(pixels * channels);
      for (let z = 0; z < depth; z++) {
        const offset = base + z * sliceBytes;
        const expanded = bc
          ? decodeLegacySurface(raw.buffer, {
              width,
              height,
              offset,
              stride: Math.ceil(width / 4) * blockBytes,
              format:
                info.vkFormat <= 134
                  ? "DXT1"
                  : info.vkFormat <= 136
                    ? "DXT3"
                    : "DXT5",
              blockBytes,
              pixelBytes: 0,
              redFirst: true,
              alpha: info.vkFormat >= 133,
            }).data
          : undefined;
        const view = expanded
          ? new DataView(
              expanded.buffer,
              expanded.byteOffset,
              expanded.byteLength,
            )
          : new DataView(raw.buffer, offset, sliceBytes);
        for (let y = 0; y < height; y++)
          for (let x = 0; x < width; x++) {
            const dst =
              (((orient[2] === "o" ? depth - 1 - z : z) * height +
                (orient[1] === "d" ? height - 1 - y : y)) *
                width +
                (orient[0] === "l" ? width - 1 - x : x)) *
              channels;
            const at = (y * width + x) * fileStride;
            if (packed) {
              const v = view.getUint32(at, true);
              if (info.vkFormat === 123) {
                const scale = 2 ** ((v >>> 27) - 24);
                data[dst] = (v & 511) * scale;
                data[dst + 1] = ((v >>> 9) & 511) * scale;
                data[dst + 2] = ((v >>> 18) & 511) * scale;
              } else {
                data[dst] = unsignedFloat(v & 2047, 6);
                data[dst + 1] = unsignedFloat((v >>> 11) & 2047, 6);
                data[dst + 2] = unsignedFloat(v >>> 22, 5);
              }
              data[dst + 3] = 1;
            } else
              for (let c = 0; c < components; c++) {
                const src = at + c * bytes;
                data[dst + c] =
                  bytes === 1
                    ? view.getUint8(src)
                    : bytes === 4
                      ? view.getFloat32(src, true)
                      : view.getUint16(src, true) / (normalized ? 65535 : 1);
              }
          }
      }
      const srgb =
        (bc && info.vkFormat % 2 === 0) ||
        info.vkFormat === 15 ||
        info.vkFormat === 22 ||
        info.vkFormat === 43;
      return {
        info,
        width,
        height,
        ...(info.depth ? { depth } : {}),
        channels,
        data,
        topRowFirst: false,
        colorSpace: srgb
          ? "srgb"
          : info.dfd?.colorPrimaries === 0
            ? "none"
            : "linear",
      };
    },
  };
  loader.load = checkedLoad(loader.name, loader.load.bind(loader), {
    maximumBytes,
    maximumWorkingBytes,
  });
  return loader;
}

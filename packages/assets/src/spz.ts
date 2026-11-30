import { readBoundedBytes } from "./bounded-body.js";
import { decodeFloat16 } from "@fourjs/core";
import type { AssetLoader } from "./asset-manager.js";
import { createGzipLoader } from "./gzip.js";
import {
  writeGaussianCovariance,
  type GaussianSplatAsset,
} from "./gaussian-splat.js";
import {
  meshLoaderSettings,
  type MeshLoaderOptions,
} from "./mesh-loader-support.js";

/** Decoded SPZ splats with RGB harmonic triplets in increasing degree for each splat. Coefficients decode as (byte - 128) / 128. */
export interface SpzAsset extends GaussianSplatAsset {
  readonly harmonicDegree: number;
  readonly harmonics: Uint8Array;
}
/** Override the host Zstandard decoder for the independent streams in SPZ version four. */
export interface SpzOptions extends Pick<
  MeshLoaderOptions,
  "maximumBytes" | "maximumDecodedBytes"
> {
  readonly decompressZstd?: (
    encoded: Uint8Array,
    expectedBytes: number,
  ) => Uint8Array | Promise<Uint8Array>;
}

async function decodeNativeZstd(encoded: Uint8Array, expectedBytes: number) {
  let decoder: DecompressionStream;
  try {
    decoder = new DecompressionStream(
      "zstd" as ConstructorParameters<typeof DecompressionStream>[0],
    );
  } catch (cause) {
    throw new Error(
      "SPZ v4 requires host Zstandard support or a decompressZstd option.",
      { cause },
    );
  }
  const reader = new Blob([Uint8Array.from(encoded)])
    .stream()
    .pipeThrough(decoder)
    .getReader();
  const result = new Uint8Array(expectedBytes);
  let offset = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value.length > expectedBytes - offset) {
      await reader.cancel();
      throw new RangeError("Unexpected SPZ stream output length.");
    }
    result.set(value, offset);
    offset += value.length;
  }
  return result.subarray(0, offset);
}

/** Loads gzip-compressed SPZ v1–v3 and independently Zstandard-compressed v4 Gaussian clouds. */
export function createSpzLoader(
  options: SpzOptions = {},
): AssetLoader<SpzAsset> {
  const { maximumBytes, maximumDecodedBytes } = meshLoaderSettings(
      options,
      "spz",
    ),
    zstd = options.decompressZstd ?? decodeNativeZstd;
  const gzip = createGzipLoader(
    (b) =>
      new Blob([b])
        .stream()
        .pipeThrough(new DecompressionStream("gzip"))
        .getReader(),
    { maximumDecodedBytes },
  );
  return {
    name: "spz",
    async load(response, url) {
      let buffer = await readBoundedBytes(response, maximumBytes, () => {
        throw new RangeError("Oversized SPZ file.");
      });

      const encoded = new Uint8Array(buffer);
      if (encoded[0] === 31 && encoded[1] === 139)
        buffer = await gzip.load(new Response(buffer), url);
      const view = new DataView(buffer),
        bytes = new Uint8Array(buffer);
      if (bytes.length < 16 || view.getUint32(0, true) !== 0x5053474e)
        throw new RangeError("Invalid SPZ header.");
      const version = view.getUint32(4, true),
        count = view.getUint32(8, true),
        degree = bytes[12],
        fraction = bytes[13];
      if (version < 1 || version > 4 || degree > 4 || fraction > 30)
        throw new RangeError("Unsupported SPZ layout.");
      const sizes = [
        (version === 1 ? 6 : 9) * count,
        count,
        3 * count,
        3 * count,
        (version >= 3 ? 4 : 3) * count,
        3 * degree * (degree + 2) * count,
      ];
      if (count * 40 + sizes.reduce((a, b) => a + b, 0) > maximumDecodedBytes)
        throw new RangeError("SPZ streams exceed the decoded size limit.");
      const streams: Uint8Array[] = [];
      if (version === 4) {
        if (bytes.length < 20)
          throw new RangeError("SPZ v4 requires a stream table.");
        const entries = bytes[15],
          toc = view.getUint32(16, true);
        let cursor = toc + 16 * entries,
          slot = 0;
        if (toc < 20 || cursor > bytes.length)
          throw new RangeError("Invalid SPZ stream table.");
        for (const size of sizes) {
          if (!size) {
            streams.push(new Uint8Array());
            continue;
          }
          if (slot >= entries) throw new RangeError("Missing SPZ stream.");
          const entry = toc + 16 * slot++,
            length = Number(view.getBigUint64(entry, true));
          if (
            length > bytes.length - cursor ||
            view.getBigUint64(entry + 8, true) !== BigInt(size)
          )
            throw new RangeError("Invalid SPZ stream extent.");
          const decoded = await zstd(
            bytes.subarray(cursor, cursor + length),
            size,
          );
          cursor += length;
          if (decoded.length !== size)
            throw new RangeError("Unexpected SPZ stream output length.");
          streams.push(decoded);
        }
        // Validate extents even for auxiliary streams the asset does not expose.
        for (; slot < entries; slot++) {
          const length = Number(view.getBigUint64(toc + slot * 16, true));
          if (length > bytes.length - cursor)
            throw new RangeError("Invalid auxiliary SPZ stream.");
          cursor += length;
        }
        if (cursor !== bytes.length)
          throw new RangeError("Unexpected trailing SPZ bytes.");
      } else {
        let cursor = 16;
        for (const size of sizes) {
          streams.push(bytes.subarray(cursor, cursor + size));
          cursor += size;
        }
        if (cursor + (bytes[14] & 128 ? 6 * count : 0) !== bytes.length)
          throw new RangeError("Invalid SPZ payload length.");
      }
      const [pos, alpha, rgb, scale, rot, harmonics] = streams;
      const positions = new Float32Array(3 * count),
        covariances = new Float32Array(6 * count),
        colors = new Uint8Array(4 * count),
        clamped = new Uint8ClampedArray(colors.buffer);
      const q = new Float64Array(4),
        basis = new Float64Array(9),
        rv = new DataView(rot.buffer, rot.byteOffset, rot.byteLength);
      for (let i = 0; i < count; i++) {
        let squared = 0,
          missing = 3;
        if (version >= 3) {
          let packed = rv.getUint32(4 * i, true);
          missing = packed >>> 30;
          for (let j = 3; j >= 0; j--)
            if (j !== missing) {
              q[j] =
                (packed & 512 ? -1 : 1) * Math.SQRT1_2 * ((packed & 511) / 511);
              squared += q[j] * q[j];
              packed >>>= 10;
            }
        } else
          for (let j = 0; j < 3; j++) {
            q[j] = rot[i * 3 + j] / 127.5 - 1;
            squared += q[j] * q[j];
          }
        q[missing] = Math.sqrt(Math.max(0, 1 - squared));
        const k = i * 3;
        for (let j = 0; j < 3; j++) {
          const h = k + j,
            t = h * 3;
          positions[h] =
            version === 1
              ? decodeFloat16(pos[2 * h] | (pos[2 * h + 1] << 8))
              : (((pos[t] << 8) | (pos[t + 1] << 16) | (pos[t + 2] << 24)) >>
                  8) /
                2 ** fraction;
          clamped[4 * i + j] =
            ((rgb[h] / 255 - 0.5) * (0.2820947917738781 / 0.15) + 0.5) * 255;
        }
        colors[i * 4 + 3] = alpha[i];
        writeGaussianCovariance(
          covariances,
          6 * i,
          basis,
          Math.fround(Math.exp(scale[k] / 16 - 10)),
          Math.fround(Math.exp(scale[k + 1] / 16 - 10)),
          Math.fround(Math.exp(scale[k + 2] / 16 - 10)),
          q[0],
          q[1],
          q[2],
          q[3],
        );
      }
      if (!positions.every(Number.isFinite))
        throw new RangeError("Nonfinite SPZ position.");
      return {
        positions,
        covariances,
        colors,
        harmonicDegree: degree,
        harmonics: harmonics.slice(),
      };
    },
  };
}

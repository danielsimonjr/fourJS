import { readBoundedBytes } from "./bounded-body.js";
import { decodeFloat16, FourError } from "@fourjs/core";
import type { AssetLoader } from "./asset-manager.js";
import {
  writeGaussianCovariance,
  type GaussianSplatAsset,
} from "./gaussian-splat.js";
import {
  meshLoaderSettings,
  type MeshLoaderOptions,
} from "./mesh-loader-support.js";

/** Gaussian splats with per-splat RGB harmonic triplets in ascending degree. */
export interface KsplatAsset extends GaussianSplatAsset {
  readonly harmonicDegree: number;
  /** Each byte decodes as (value - 128) / 128. */
  readonly harmonics: Uint8Array;
}

const components = [0, 9, 24, 45];
const headerBytes = 4096,
  sectionBytes = 1024;
function invalid(field: string): never {
  throw new FourError(
    "UNTRUSTED_INPUT_REJECTED",
    "Invalid KSPLAT " + field + ".",
    {
      context: { loader: "ksplat" },
    },
  );
}

/** Loads GaussianSplats3D KSPLAT sections at compression levels 0, 1 and 2. */
export function createKsplatLoader(
  options: Pick<MeshLoaderOptions, "maximumBytes" | "maximumDecodedBytes"> = {},
): AssetLoader<KsplatAsset> {
  const { maximumBytes, maximumDecodedBytes } = meshLoaderSettings(
    options,
    "ksplat",
  );
  return {
    name: "ksplat",
    async load(response) {
      const bytes = new Uint8Array(
        await readBoundedBytes(response, maximumBytes, () => invalid("header")),
      );
      const view = new DataView(bytes.buffer);
      const u32 = (at: number) => view.getUint32(at, true);
      const u16 = (at: number) => view.getUint16(at, true);
      const f32 = (at: number) => view.getFloat32(at, true);
      if (bytes.length < headerBytes || bytes[0] !== 0 || bytes[1] < 1)
        invalid("header");
      const sections = u32(4),
        count = u32(16),
        level = u16(20);
      const dataStart = headerBytes + sections * sectionBytes;
      if (
        level > 2 ||
        dataStart > bytes.length ||
        u32(8) > sections ||
        count > u32(12) ||
        count > 10_000_000
      )
        invalid("layout");
      const scalarBytes = level ? 2 : 4,
        harmonicBytes = 4 >> level;
      const scalar = level
        ? (offset: number) => decodeFloat16(u16(offset))
        : f32;
      const min = f32(36) === 0 ? -1.5 : f32(36),
        max = f32(40) === 0 ? 1.5 : f32(40);
      if (!Number.isFinite(min) || !Number.isFinite(max) || min > max)
        invalid("harmonic range");
      let total = 0,
        degree = 0,
        offset = dataStart;
      function section(index: number) {
        const at = headerBytes + index * sectionBytes;
        const length = u32(at),
          capacity = u32(at + 4),
          bucketSize = u32(at + 8),
          buckets = u32(at + 12),
          block = f32(at + 16),
          bucketBytes = u16(at + 20),
          range = u32(at + 24) || 32767,
          full = u32(at + 32),
          partial = u32(at + 36),
          band = u16(at + 40);
        const stride = 10 * scalarBytes + 4 + components[band] * harmonicBytes;
        const span = partial * 4 + buckets * bucketBytes + capacity * stride;
        if (band > 3 || length > capacity || span > bytes.length - offset)
          invalid("section storage");
        if (
          level &&
          length &&
          (full + partial !== buckets ||
            !bucketSize ||
            bucketBytes < 12 ||
            !Number.isFinite(block) ||
            block <= 0 ||
            !buckets)
        )
          invalid("bucket layout");
        return {
          length,
          bucketSize,
          buckets,
          block,
          bucketBytes,
          range,
          full,
          partial,
          band,
          stride,
          span,
        };
      }
      // Validate every reserved section and charge the highest band's stride before allocation.
      for (let i = 0; i < sections; i++) {
        const s = section(i);
        total += s.length;
        if (s.length) degree = Math.max(degree, s.band);
        offset += s.span;
      }
      if (
        total !== count ||
        count * (40 + components[degree]) > maximumDecodedBytes
      )
        invalid("decoded size");
      const positions = new Float32Array(count * 3),
        covariances = new Float32Array(count * 6),
        colors = new Uint8Array(count * 4);
      const harmonics = new Uint8Array(count * components[degree]).fill(128);
      const clamped = new Uint8ClampedArray(harmonics.buffer),
        basis = new Float64Array(9);
      offset = dataStart;
      let out = 0;
      for (let i = 0; i < sections; i++) {
        const s = section(i);
        const bucketStart = offset + s.partial * 4,
          rows = bucketStart + s.buckets * s.bucketBytes;
        let bucket = -1,
          next = 0;
        for (let row = 0; row < s.length; row++, out++) {
          const at = rows + row * s.stride;
          if (level && row === next) {
            do {
              if (++bucket >= s.buckets) invalid("bucket population");
              const size =
                bucket < s.full
                  ? s.bucketSize
                  : u32(offset + 4 * (bucket - s.full));
              if (size > s.bucketSize) invalid("partial bucket size");
              next += size;
            } while (next === row);
          }
          for (let axis = 0; axis < 3; axis++) {
            positions[out * 3 + axis] = level
              ? (u16(at + 2 * axis) - s.range) * (s.block / 2 / s.range) +
                f32(bucketStart + bucket * s.bucketBytes + axis * 4)
              : f32(at + 4 * axis);
          }
          const val = (index: number) => {
            const value = scalar(at + index * scalarBytes);
            if (!Number.isFinite(value)) invalid("Gaussian parameters");
            return value;
          };
          writeGaussianCovariance(
            covariances,
            out * 6,
            basis,
            val(3),
            val(4),
            val(5),
            val(7),
            val(8),
            val(9),
            val(6),
          );
          const color = at + 10 * scalarBytes;
          colors.set(bytes.subarray(color, color + 4), out * 4);
          // In each band the file groups coefficients by channel. The renderer consumes RGB triplets.
          for (let band = 1; band <= s.band; band++) {
            const base = components[band - 1],
              width = 2 * band + 1;
            for (let k = 0; k < width; k++)
              for (let c = 0; c < 3; c++) {
                const src = color + 4 + (base + c * width + k) * harmonicBytes;
                const coefficient =
                  level === 2
                    ? min + (max - min) * (bytes[src] / 255)
                    : scalar(src);
                if (!Number.isFinite(coefficient))
                  invalid("harmonic coefficient");
                clamped[out * components[degree] + base + 3 * k + c] =
                  128 + 128 * coefficient;
              }
          }
        }
        offset += s.span;
      }
      if (
        !positions.every(Number.isFinite) ||
        !covariances.every(Number.isFinite)
      )
        invalid("Gaussian parameters");
      return {
        positions,
        covariances,
        colors,
        harmonicDegree: degree,
        harmonics,
      };
    },
  };
}

import { FourError } from "@fourjs/core";
import { readBoundedBytes } from "./bounded-body.js";
import type { AssetLoader } from "./asset-manager.js";
import {
  meshLoaderSettings,
  type MeshLoaderOptions,
} from "./mesh-loader-support.js";

/** Anisotropic Gaussian centers, symmetric covariance entries (xx, xy, xz, yy, yz, zz), and RGBA bytes. */
export interface GaussianSplatAsset {
  readonly positions: Float32Array;
  readonly covariances: Float32Array;
  readonly colors: Uint8Array;
}

function invalid(message: string): never {
  throw new FourError("UNTRUSTED_INPUT_REJECTED", message, {
    context: { loader: "splat" },
  });
}

/** Loads 32-byte standard .splat records into independent center, shape and color streams. */
export function createSplatLoader(
  options: Pick<MeshLoaderOptions, "maximumBytes" | "maximumDecodedBytes"> = {},
): AssetLoader<GaussianSplatAsset> {
  const { maximumBytes, maximumDecodedBytes } = meshLoaderSettings(
    options,
    "splat",
  );
  return {
    name: "splat",
    async load(response) {
      const buffer = await readBoundedBytes(response, maximumBytes, () => {
          invalid("Invalid or oversized Gaussian splat payload.");
        }),
        count = buffer.byteLength / 32;
      if (!Number.isInteger(count) || count * 40 > maximumDecodedBytes)
        invalid("Invalid or oversized Gaussian splat payload.");
      const positions = new Float32Array(count * 3),
        covariances = new Float32Array(count * 6),
        colors = new Uint8Array(count * 4);
      const view = new DataView(buffer),
        bytes = new Uint8Array(buffer),
        basis = new Float64Array(9);
      for (let i = 0; i < count; i++) {
        const offset = i * 32;
        for (let c = 0; c < 3; c++)
          positions[i * 3 + c] = view.getFloat32(offset + c * 4, true);
        const sx = view.getFloat32(offset + 12, true),
          sy = view.getFloat32(offset + 16, true),
          sz = view.getFloat32(offset + 20, true);
        colors.set(bytes.subarray(offset + 24, offset + 28), i * 4);
        const w = bytes[offset + 28] - 128,
          x = bytes[offset + 29] - 128,
          y = bytes[offset + 30] - 128,
          z = bytes[offset + 31] - 128;
        writeGaussianCovariance(
          covariances,
          6 * i,
          basis,
          sx,
          sy,
          sz,
          x,
          y,
          z,
          w,
        );
      }
      if (
        !positions.every(Number.isFinite) ||
        !covariances.every(Number.isFinite)
      )
        invalid("Gaussian centers and covariance must be finite.");
      return { positions, covariances, colors };
    },
  };
}

/** Writes the covariance of a scaled, quaternion-oriented ellipsoid. */
export function writeGaussianCovariance(
  covariances: Float32Array,
  offset: number,
  basis: Float64Array,
  sx: number,
  sy: number,
  sz: number,
  x: number,
  y: number,
  z: number,
  w: number,
) {
  const norm = Math.hypot(w, x, y, z);
  if (norm) {
    w /= norm;
    x /= norm;
    y /= norm;
    z /= norm;
  } else w = 1;
  // Rows of rotation * diag(scale). Pairwise row products form the covariance.
  basis[0] = (1 - 2 * (y * y + z * z)) * sx;
  basis[1] = 2 * (x * y - z * w) * sy;
  basis[2] = 2 * (x * z + y * w) * sz;
  basis[3] = 2 * (x * y + z * w) * sx;
  basis[4] = (1 - 2 * (x * x + z * z)) * sy;
  basis[5] = 2 * (y * z - x * w) * sz;
  basis[6] = 2 * (x * z - y * w) * sx;
  basis[7] = 2 * (y * z + x * w) * sy;
  basis[8] = (1 - 2 * (x * x + y * y)) * sz;
  let at = offset;
  for (let a = 0; a < 9; a += 3)
    for (let b = a; b < 9; b += 3)
      covariances[at++] =
        basis[a] * basis[b] +
        basis[a + 1] * basis[b + 1] +
        basis[a + 2] * basis[b + 2];
}

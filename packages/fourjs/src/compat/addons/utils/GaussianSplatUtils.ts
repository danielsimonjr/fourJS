import {
  BufferGeometry,
  Float32BufferAttribute,
  Uint8BufferAttribute,
} from "../../geometry.js";

/** Zeroth-order spherical harmonics constant `1 / (2 * sqrt(pi))`. */
export const SH_C0 = 0.28209479177387814;

/** Number of directional spherical harmonics basis terms per band (degrees 1, 2, 3). */
export const SH_BAND_COMPONENTS: readonly [number, number, number] = [3, 5, 7];

/** Number of packed RGB float16/word entries per spherical harmonics band. */
export const SH_BAND_WORDS: readonly [number, number, number] = [10, 16, 22];

/** Input streams for {@link createGaussianSplatGeometry}. */
export interface GaussianSplatGeometryInput {
  readonly positions: Float32Array;
  readonly scales?: Float32Array;
  readonly rotations?: Float32Array;
  readonly covariances?: Float32Array;
  readonly colors?: Uint8Array;
  readonly sphericalHarmonics?: Float32Array;
  readonly sphericalHarmonicsDegree?: number;
  /** Display color space of the colors and harmonics. */
  readonly colorSpace?: "lin_rec709_display" | "srgb_rec709_display";
}

/** Logistic sigmoid `1 / (1 + exp(-x))` used for splat opacity logits. */
export function sigmoid(x: number): number {
  return 1 / (1 + Math.exp(-x));
}

/** Converts a degree-0 spherical harmonics coefficient to linear `[0, 1]` color. */
export function sh0ToLinear(value: number): number {
  return Math.max(0, Math.min(1, 0.5 + SH_C0 * value));
}

/** Converts a linear `[0, 1]` color channel to a degree-0 spherical harmonics coefficient. */
export function linearToSH0(value: number): number {
  return (value - 0.5) / SH_C0;
}

/** Determines the spherical harmonics degree (`0`–`3`) from a per-splat coefficient count. */
export function getSphericalHarmonicsDegree(coefficientCount: number): number {
  if (coefficientCount >= 45) return 3;
  if (coefficientCount >= 24) return 2;
  if (coefficientCount >= 9) return 1;
  return 0;
}

/** Allocates a zeroed packed storage buffer for a given splat count and SH band (`1`–`3`). */
export function createPackedSphericalHarmonicsBand(
  count: number,
  band: 1 | 2 | 3,
): Uint16Array {
  if (!Number.isSafeInteger(count) || count < 0) {
    throw new RangeError("Expected a non-negative splat count.");
  }
  const words = SH_BAND_WORDS[band - 1];
  if (words === undefined) {
    throw new RangeError("Spherical harmonics band must be 1, 2, or 3.");
  }
  return new Uint16Array(count * words);
}

function clampByte(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value * 255)));
}

/** Writes clamped RGBA8 bytes for splat {@link index} from linear RGBA floats in `[0, 1]`. */
export function writeColorBytes(
  target: Uint8Array,
  index: number,
  r: number,
  g: number,
  b: number,
  a: number,
): void {
  const offset = index * 4;
  target[offset] = clampByte(r);
  target[offset + 1] = clampByte(g);
  target[offset + 2] = clampByte(b);
  target[offset + 3] = clampByte(a);
}

/** Converts SH0 RGB coefficients and an opacity logit into clamped RGBA8 bytes. */
export function writeColorBytesFromSH0(
  target: Uint8Array,
  index: number,
  sh0R: number,
  sh0G: number,
  sh0B: number,
  opacityLogit: number,
): void {
  writeColorBytes(
    target,
    index,
    sh0ToLinear(sh0R),
    sh0ToLinear(sh0G),
    sh0ToLinear(sh0B),
    sigmoid(opacityLogit),
  );
}

/** Writes the 6 upper-triangular entries `(xx, xy, xz, yy, yz, zz)` of `R * S * S^T * R^T`. */
export function writeCovariance(
  target: Float32Array,
  index: number,
  rotation: ArrayLike<number>,
  scale: ArrayLike<number>,
): void {
  const qx = rotation[0];
  const qy = rotation[1];
  const qz = rotation[2];
  const qw = rotation[3];
  const norm = Math.hypot(qx, qy, qz, qw) || 1;
  const x = qx / norm;
  const y = qy / norm;
  const z = qz / norm;
  const w = qw / norm;

  const xx = x * x;
  const yy = y * y;
  const zz = z * z;
  const xy = x * y;
  const xz = x * z;
  const yz = y * z;
  const wx = w * x;
  const wy = w * y;
  const wz = w * z;

  const sx = scale[0];
  const sy = scale[1];
  const sz = scale[2];

  // M = R * diag(s)
  const m00 = (1 - 2 * (yy + zz)) * sx;
  const m01 = 2 * (xy - wz) * sy;
  const m02 = 2 * (xz + wy) * sz;
  const m10 = 2 * (xy + wz) * sx;
  const m11 = (1 - 2 * (xx + zz)) * sy;
  const m12 = 2 * (yz - wx) * sz;
  const m20 = 2 * (xz - wy) * sx;
  const m21 = 2 * (yz + wx) * sy;
  const m22 = (1 - 2 * (xx + yy)) * sz;

  const offset = index * 6;
  target[offset] = m00 * m00 + m01 * m01 + m02 * m02;
  target[offset + 1] = m00 * m10 + m01 * m11 + m02 * m12;
  target[offset + 2] = m00 * m20 + m01 * m21 + m02 * m22;
  target[offset + 3] = m10 * m10 + m11 * m11 + m12 * m12;
  target[offset + 4] = m10 * m20 + m11 * m21 + m12 * m22;
  target[offset + 5] = m20 * m20 + m21 * m21 + m22 * m22;
}

/** Builds a compatibility {@link BufferGeometry} carrying splat positions, colors, and covariance metadata. */
export function createGaussianSplatGeometry(
  input: GaussianSplatGeometryInput,
): BufferGeometry {
  const count = Math.floor(input.positions.length / 3);
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    "position",
    new Float32BufferAttribute(input.positions, 3),
  );

  const colors = input.colors ?? new Uint8Array(count * 4).fill(255);
  geometry.setAttribute("color", new Uint8BufferAttribute(colors, 4, true));

  const scales = input.scales ?? new Float32Array(count * 3).fill(0.05);
  const rotations =
    input.rotations ??
    Float32Array.from({ length: count * 4 }, (_, i) => (i % 4 === 3 ? 1 : 0));

  let covariances = input.covariances;
  if (!covariances) {
    covariances = new Float32Array(count * 6);
    for (let i = 0; i < count; i++) {
      writeCovariance(
        covariances,
        i,
        rotations.subarray(i * 4, i * 4 + 4),
        scales.subarray(i * 3, i * 3 + 3),
      );
    }
  }

  geometry.userData.gaussianSplats = {
    count,
    positions: input.positions,
    scales,
    rotations,
    covariances,
    colors,
    sphericalHarmonics: input.sphericalHarmonics,
    sphericalHarmonicsDegree: input.sphericalHarmonicsDegree ?? 0,
    colorSpace: input.colorSpace,
  };
  return geometry;
}

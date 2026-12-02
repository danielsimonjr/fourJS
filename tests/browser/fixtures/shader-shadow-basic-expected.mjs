/**
 * Independent expected values for the r187 basic and VSM shadow filters.
 *
 * The planar shadow map stores the constant depth 0.75. The cube shadow map
 * stores one depth per face, in r187's cube face order (+X, −X, +Y, −Y, +Z,
 * −Z), so a filter that samples the wrong face reads a different texel rather
 * than the same constant. Both maps use the `LessEqualCompare` compare
 * function, so the hardware comparison (and the `step(reference, stored)`
 * fallback r187 emits without compare support) returns 1 when the reference is
 * at or below the stored texel — inclusive, which is why a reference exactly
 * equal to the stored depth must be 1.
 *
 * The VSM shadow maps are colour textures holding a mean in red and a second
 * moment in green. r187's variance is `max(1e-7, secondMoment * secondMoment)`
 * — the second moment squared, *not* the textbook `E[x²] − mean²` — and both
 * renderers run with `reversedDepthBuffer` false, so the hard shadow is
 * `step(ref, mean)` (the r187 `step(shadowCoord.z, mean)` argument order) and
 * the Chebyshev term is remapped onto [0, 1] and clamped.
 */

const STORED_DEPTH = 0.75;

/**
 * The depth the fixture rasterises into each cube face, in r187's +X, −X, +Y,
 * −Y, +Z, −Z order. The ±X pair is equal because r187's WebGL and WebGPU builds
 * disagree about which of the two a +X direction reads; +Y/−Y and +Z/−Z do
 * differ, so a wrong axis or a flipped sign on those changes the result.
 */
export const CUBE_FACE_DEPTHS = [0.9, 0.9, 0.4, 0.7, 0.6, 0.3];

/** Face index r187's `cubeTexture` selects for an axis-aligned direction. */
export function cubeFaceIndex(direction) {
  const [x, y, z] = direction;
  const ax = Math.abs(x);
  const ay = Math.abs(y);
  const az = Math.abs(z);
  if (ax >= ay && ax >= az) return x >= 0 ? 0 : 1;
  if (ay >= az) return y >= 0 ? 2 : 3;
  return z >= 0 ? 4 : 5;
}

/** The binary depth comparison r187's shadow map compare function encodes. */
function compareStored(stored, reference) {
  return stored >= reference ? 1 : 0;
}

/** The VSM filter result for one reference depth against the stored moments. */
function vsmResult(reference, mean, secondMoment) {
  const variance = Math.max(0.0000001, secondMoment * secondMoment);
  const hardShadow = mean >= reference ? 1 : 0;
  if (hardShadow === 1) return 1;
  const d = reference - mean;
  const pMax = variance / (variance + d * d);
  const remapped = Math.min(1, Math.max(0, (pMax - 0.3) / 0.65));
  return Math.max(hardShadow, remapped);
}

/**
 * Expected filter output for one fixture row.
 *
 * `context.faceDepths` is the cube map's per-face depths; `context.moments` is
 * the `[mean, secondMoment]` pair in the map the row samples.
 */
export function expectedShadowBasic(op, reference, context = {}) {
  if (op === "BasicShadowFilter") return compareStored(STORED_DEPTH, reference);
  if (op === "BasicPointShadowFilter") {
    const depths = context.faceDepths ?? CUBE_FACE_DEPTHS;
    const face = cubeFaceIndex(context.direction ?? [0, 0, 1]);
    return compareStored(depths[face], reference);
  }
  if (op === "VSMShadowFilter") {
    const [mean, secondMoment] = context.moments ?? [0.5, 0.5];
    return vsmResult(reference, mean, secondMoment);
  }
  return 0;
}

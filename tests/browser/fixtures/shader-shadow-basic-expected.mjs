/**
 * Independent expected values for the r187 basic and VSM shadow filters.
 *
 * The planar and cube shadow maps store the constant depth 0.75, and r187's
 * shadow depth textures use the `LessEqualCompare` compare function, so the
 * hardware comparison (and the `step(reference, stored)` fallback r187 emits
 * without compare support) returns 1 when the reference is at or below the
 * stored texel.
 *
 * The VSM shadow map is a color texture holding the moments (mean 0.5, second
 * moment 0.5) in its red and green channels, and both renderers run with
 * `reversedDepthBuffer` false, so the hard shadow is `step(ref, mean)` — the
 * r187 `step(shadowCoord.z, mean)` argument order.
 */

const STORED_DEPTH = 0.75;
const VSM_MEAN = 0.5;
const VSM_SECOND_MOMENT = 0.5;

/** The binary depth comparison r187's shadow map compare function encodes. */
function compareStored(stored, reference) {
  return stored >= reference ? 1 : 0;
}

/** The VSM filter result for one reference depth against the stored moments. */
function vsmResult(reference) {
  const mean = VSM_MEAN;
  const variance = Math.max(0.0000001, VSM_SECOND_MOMENT * VSM_SECOND_MOMENT);
  const hardShadow = mean >= reference ? 1 : 0;
  if (hardShadow === 1) return 1;
  const d = reference - mean;
  const pMax = variance / (variance + d * d);
  const remapped = Math.min(1, Math.max(0, (pMax - 0.3) / 0.65));
  return Math.max(hardShadow, remapped);
}

/** Expected filter output for one fixture row. */
export function expectedShadowBasic(op, reference) {
  if (op === "BasicShadowFilter" || op === "BasicPointShadowFilter")
    return compareStored(STORED_DEPTH, reference);
  if (op === "VSMShadowFilter") return vsmResult(reference);
  return 0;
}

/**
 * Independent expected values for the r187 `RenderOutputNode` / `renderOutput`
 * pixel-ratio comparison. This file imports no renderer.
 *
 * The row draws two authored HDR swatches through r187's tone-map-then-output
 * transform: the left half of the effect rectangle carries swatch A and the
 * right half swatch B, selected by the fragment's viewport-relative u. A swatch
 * split (rather than a constant colour) keeps every row non-constant across the
 * rectangle, so a row that silently reads the clear colour, or one tone curve
 * for every texel, cannot match.
 *
 * The curve is r187's own, in double precision:
 *
 * - Reinhard (`nodes/display/ToneMappingFunctions.js`): `color.mul(exposure)`,
 *   then `color.div(color.add(1)).clamp()` with exposure 1.
 * - sRGB output (`nodes/display/ColorSpaceFunctions.js` `sRGBTransferOETF`):
 *   `pow(0.41666) * 1.055 - 0.055`, or `12.92 * c` at or below 0.0031308.
 *
 * Texel addressing is in readback order, bottom-up on both paths this fixture
 * reads: fourJS `readPixels` returns row 0 as the bottom row on both backends,
 * and the page flips r187's WebGPU half-float readback to the same order.
 */

/** The clear colour both renderers are given. No row may equal it. */
export const RENDER_OUTPUT_CLEAR = [0.02, 0.05, 0.11, 1];

/** Swatch A (left of the rectangle) and B (right), in linear HDR. */
export const RENDER_OUTPUT_SWATCHES = [
  [0.75, 0.2, 0.1, 1],
  [2, 0.5, 0.05, 1],
];

/** r187's exponent in `sRGBTransferOETF`, not the exact 1/2.4. */
const SRGB_EXPONENT = 0.41666;

/** r187's Reinhard curve at exposure 1, clamped to [0, 1]. */
export function toneMapReinhard(value) {
  const mapped = value / (value + 1);
  return Math.min(1, Math.max(0, mapped));
}

/** r187's linear-to-sRGB output transfer. */
export function linearToSrgb(value) {
  return value <= 0.0031308
    ? 12.92 * value
    : 1.055 * value ** SRGB_EXPONENT - 0.055;
}

/**
 * The closed-form value of one RGBA input through the output transform.
 * `toneMapped: false` is the transform a caller gets when the tone operator is
 * absent, which is what a reversed argument pair degenerates to.
 */
export function expectedRenderOutput(rgba, toneMapped = true) {
  return [
    ...[0, 1, 2].map((c) =>
      linearToSrgb(toneMapped ? toneMapReinhard(rgba[c]) : rgba[c]),
    ),
    rgba[3],
  ];
}

/**
 * The swatch a texel shows: 0 for A, 1 for B, or -1 when the texel is outside
 * the effect rectangle or too close to the u = 0.5 split to attribute.
 */
export function swatchIndex(pass, bx, by) {
  const { h, rect } = pass;
  if (bx < rect.x || bx >= rect.x + rect.width) return -1;
  if (by < rect.y || by >= rect.y + rect.height) return -1;
  const u = (bx + 0.5 - rect.x) / rect.width;
  if (Math.abs(u - 0.5) < 1e-3) return -1;
  return u < 0.5 ? 0 : 1;
}

/**
 * Expected RGBA for one texel, or null outside the rectangle. Returns the
 * swatch's tone-mapped value unless `toneMapped` is false.
 */
export function expectedRenderOutputRow(pass, bx, by, toneMapped = true) {
  const index = swatchIndex(pass, bx, by);
  if (index < 0) return null;
  return expectedRenderOutput(RENDER_OUTPUT_SWATCHES[index], toneMapped);
}

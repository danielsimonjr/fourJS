/**
 * Independent expected values for the r187 transparent shadow mask.
 *
 * The scene is a full-width receiver plane carrying a `ShadowMaterial` of
 * opacity `RECEIVER_OPACITY` over an opaque clear color, and a half-width
 * caster plane whose surface alpha is a uniform per row. r187's shadow pass
 * copies `material.alphaTest` onto the depth material (or a fixed 0.5 when
 * `material.alphaToCoverage` is set) and the depth fragment discards where
 * the effective alpha — the depth material's own alpha times the caster
 * map's alpha channel — sits below the test. A discarded fragment writes no
 * depth, so the receiver texel under it stays lit; a surviving fragment
 * writes depth and the receiver texel darkens to the shadow tint.
 *
 * The expected receiver texel is therefore the clear color where the caster
 * is cut away and `clear * (1 - opacity)` where it writes, with the row's
 * caster alpha the only variable.
 */
export const CLEAR_COLOR = [0.25, 0.5, 1];
export const RECEIVER_OPACITY = 0.5;

/** The caster rows the fixture renders, in order. */
export const SHADOW_CUTOUT_ROWS = [
  { label: "cutout-below", alpha: 0.1, alphaToCoverage: true },
  { label: "cutout-above", alpha: 0.9, alphaToCoverage: true },
  { label: "opaque-control", alpha: 1, alphaToCoverage: true },
  { label: "no-test", alpha: 0.1, alphaToCoverage: false },
];

/**
 * Whether the caster's shadow map fragment survives the r187 depth-material
 * test for one row: an `alphaToCoverage` caster is approximated with a fixed
 * alphaTest of 0.5, and a caster without one (alphaTest 0) never discards.
 */
export function casterWritesShadow(row) {
  const test = row.alphaToCoverage ? 0.5 : 0;
  return test <= 0 || row.alpha >= test;
}

/** The expected receiver bytes at the fixture's two sample columns. */
export function expectedShadowCutout(row) {
  const shadow = casterWritesShadow(row) ? 1 : 0;
  const lit = 1 - RECEIVER_OPACITY * shadow;
  const inside = CLEAR_COLOR.map((channel) =>
    Math.round(channel * 255 * lit),
  ).concat(255);
  const outside = CLEAR_COLOR.map((channel) =>
    Math.round(channel * 255),
  ).concat(255);
  return [...inside, ...outside];
}

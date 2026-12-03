/**
 * Independent expected values for the r187 transparent shadow mask.
 *
 * The scene is a full-width receiver plane carrying a `ShadowMaterial` of
 * opacity `RECEIVER_OPACITY` over an opaque clear color, and a half-width
 * caster plane whose surface alpha is a uniform per row. r187's shadow pass
 * copies `material.alphaTest` onto the depth material (or a fixed 0.5 when
 * `material.alphaToCoverage` is set) and the depth fragment discards where
 * the effective alpha sits below the test. A discarded fragment writes no
 * depth, so the receiver texel under it stays lit; a surviving fragment
 * writes depth and the receiver texel darkens to the shadow tint.
 *
 * **What r187 actually tests.** `WebGLShadowMap.getDepthMaterial`
 * (`node_modules/three/src/renderers/webgl/WebGLShadowMap.js`, lines 447–495)
 * clones `_depthMaterial` — a `MeshDepthMaterial` whose own `opacity` is 1 and
 * whose `alphaMap`/`map` are the *caster's* — and writes
 * `result.alphaTest = material.alphaToCoverage ? 0.5 : material.alphaTest` and
 * `result.map = material.map`. The depth fragment starts from
 * `diffuseColor = vec4(1.0)` and `#include <map_fragment>` multiplies it by
 * the sampled texel; the caster material's own `opacity` and base-colour alpha
 * never reach the depth material. So the tested alpha is
 *
 *     map alpha × (map present ? depthMaterial.opacity = 1 : 1)
 *
 * i.e. **the map's alpha channel alone** — never `baseColor[3] × opacity`.
 * The clear colour is opaque and the receiver's own opacity is the tint.
 */
export const CLEAR_COLOR = [0.25, 0.5, 1];
export const RECEIVER_OPACITY = 0.5;

/**
 * The caster rows the fixture renders, in order.
 *
 * `alpha` is the map's alpha channel (`null` = the caster carries no map).
 * `cutoff` is the material's `alphaCutoff` (`null` = none).
 * `opacity` and `baseAlpha` are the caster's own surface alpha, which r187's
 * depth material does **not** read — the rows that set them below 1 are the
 * ones that catch a fourJS snapshot that multiplies them in.
 */
export const SHADOW_CUTOUT_ROWS = [
  { label: "cutout-below", alpha: 0.1, alphaToCoverage: true },
  { label: "cutout-above", alpha: 0.9, alphaToCoverage: true },
  { label: "opaque-control", alpha: 1, alphaToCoverage: true },
  { label: "no-test", alpha: 0.1, alphaToCoverage: false },
  // The other half of r187's rule: a plain `alphaTest`, no `alphaToCoverage`.
  // #1387a claims to copy `material.alphaTest`; nothing above ever sets one.
  { label: "cutoff-below", alpha: 0.2, alphaToCoverage: false, cutoff: 0.3 },
  { label: "cutoff-above", alpha: 0.8, alphaToCoverage: false, cutoff: 0.3 },
  // A test and its exact boundary value: r187 survives `alpha >= alphaTest`.
  {
    label: "cutoff-equal",
    alpha: 128 / 255,
    alphaToCoverage: false,
    cutoff: 128 / 255,
  },
  // `alphaToCoverage` overrides an explicit cutoff, exactly as r187's line 495
  // replaces `material.alphaTest` when the approximation applies.
  {
    label: "atoc-overrides-cutoff",
    alpha: 0.7,
    alphaToCoverage: true,
    cutoff: 0.9,
  },
  // A semi-transparent caster whose map still clears r187's 0.5 test. The
  // depth material never sees the surface alpha, so r187 writes the shadow.
  {
    label: "opacity-half",
    alpha: 0.8,
    alphaToCoverage: true,
    opacity: 0.5,
  },
  {
    label: "base-alpha",
    alpha: 0.8,
    alphaToCoverage: true,
    baseAlpha: 0.4,
  },
  // No map at all: r187's depth material still has alpha 1 (its own opacity)
  // and the 0.5 approximation never discards it, so the caster casts its whole
  // silhouette however transparent its surface is.
  {
    label: "atoc-no-map",
    alpha: null,
    alphaToCoverage: true,
    opacity: 0.4,
  },
  {
    label: "atoc-no-map-opaque",
    alpha: null,
    alphaToCoverage: true,
    opacity: 1,
  },
];

/**
 * Whether the caster's shadow map fragment survives the r187 depth-material
 * test for one row.
 *
 * `alphaToCoverage` is approximated with a fixed alphaTest of 0.5 and
 * overrides any explicit cutoff; otherwise the material's own `alphaTest` is
 * copied through. The tested alpha is the map's alpha channel, and a caster
 * with no map contributes no alpha at all — the depth material's own is 1, so
 * it never discards.
 */
export function casterWritesShadow(row) {
  const test = row.alphaToCoverage ? 0.5 : (row.cutoff ?? 0);
  if (test <= 0) return true;
  const alpha = row.alpha ?? 1;
  return alpha >= test;
}

/** Whether a row is expected to write its whole silhouette. */
export function rowWritesShadow(row) {
  return casterWritesShadow(row);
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

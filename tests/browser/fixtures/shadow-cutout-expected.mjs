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

/**
 * The **spatially varying** rows, appended after {@link SHADOW_CUTOUT_ROWS}.
 *
 * Every row in `SHADOW_CUTOUT_ROWS` drives its coverage through a 1×1 map, so
 * each one is uniform across the caster: a caster pass that sampled the map at
 * the wrong UV, uploaded no UV transform at all, or read the alpha from the
 * wrong texel still produces the same flat either/or silhouette. These rows
 * give the map a real shape instead — one column that survives the test and one
 * that does not — so the hole can land in the wrong half of the caster's
 * footprint and a UV transform mistake (offset, repeat, V-flip, or dropping the
 * transform altogether) becomes a wrong texel rather than an identical one.
 *
 * `map` is the map's texel grid as rows of alpha values, in **memory order**
 * (`DataTexture`'s order, and the order `vMapUv` walks from the bottom of the
 * quad).
 */
export const SHADOW_CUTOUT_SPATIAL_ROWS = [
  // A 1×2 map, so each texel spans half the caster and the two receiver
  // columns the probe asserts (`1` and `5`, four columns apart) sit near texel
  // centres rather than on a texel boundary, where nearest filtering is
  // implementation-defined and a box-filtered shadow map bleeds by half a
  // column. Texel 1 is dark, so the caster's right half casts and its left
  // half does not: a U-mirrored implementation swaps the two columns.
  {
    label: "spatial-columns",
    map: [[0.05, 0.95]],
    alphaToCoverage: true,
  },
  // Half a period of offset turns the pattern around: texel 1 now covers the
  // caster's *left* half, so the asserted columns swap. A caster pass that
  // never uploads `offset` reproduces the row above exactly.
  {
    label: "spatial-offset-u",
    map: [[0.05, 0.95]],
    alphaToCoverage: true,
    transform: { offset: [0.5, 0] },
  },
  // `repeat: [0.5, 1]` compresses the period so only the map's *dark* first
  // texel falls inside the caster: the whole footprint shadows, where the row
  // above leaves its right half lit. The map is sampled inside one texel for
  // the whole footprint, so the row has no seam to bleed across.
  {
    label: "spatial-repeat-u",
    map: [[0.95, 0.05]],
    alphaToCoverage: true,
    transform: { repeat: [0.5, 1] },
  },
  // A 2×1 map with a dark lower texel: the caster's bottom half shadows and
  // its top half does not. The probe reads two rows a quarter of the way in
  // from each edge, well clear of the vertical seam the way the columns above
  // stay clear of the horizontal ones.
  {
    label: "spatial-rows",
    map: [[0.05], [0.95]],
    alphaToCoverage: true,
  },
  // Half a period of V offset turns the split upside down, so the same two
  // readback rows swap values. A pass that drops the V half of the transform
  // reproduces the row above.
  {
    label: "spatial-offset-v",
    map: [[0.05], [0.95]],
    alphaToCoverage: true,
    transform: { offset: [0, 0.5] },
  },
];

/**
 * The map texel a spatial row's UV lands in, from the transform fourJS writes
 * through `writeTextureUvTransform` and r187 writes through `Texture`'s
 * `matrix` (`setUvTransform`).
 *
 * Both spell the same affine map: a sampled `u` becomes
 * `repeat.x·(c·u + s·v) + offset.x` and a sampled `v` becomes
 * `repeat.y·(-s·u + c·v) + offset.y`. The **sign of the `s` term in `v`** is
 * what a mirrored implementation gets wrong, so the helper spells r187's
 * matrix rather than a rotation of the sampled point. The texel is the grid
 * entry under `floor(coord · size)` with repeat wrapping; the grids were sized
 * so that no sampled coordinate lands on a texel boundary, where nearest
 * filtering is implementation-defined.
 */
export function spatialSample(row, u, v) {
  const repeat = row.transform?.repeat ?? [1, 1];
  const offset = row.transform?.offset ?? [0, 0];
  const angle = row.transform?.rotation ?? 0;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const su = repeat[0] * (c * u + s * v) + offset[0];
  const sv = repeat[1] * (-s * u + c * v) + offset[1];
  const wrap = (value, size) => {
    const scaled = value * size;
    const wrapped = ((scaled % size) + size) % size;
    return Math.min(size - 1, Math.floor(wrapped));
  };
  const grid = row.map;
  // Memory row 0 is the quad's `v = 0` row, so the row index runs with `sv`.
  return grid[wrap(sv, grid.length)][wrap(su, grid[0].length)];
}

/** Whether a spatial row's caster survives the r187 test at quad UV `(u, v)`. */
export function spatialWritesShadow(row, u, v) {
  const test = row.alphaToCoverage ? 0.5 : (row.cutoff ?? 0);
  if (test <= 0) return true;
  return spatialSample(row, u, v) >= test;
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

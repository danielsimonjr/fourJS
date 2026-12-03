/**
 * CPU-only expectations for the #1398a `QuadMesh` and `CubeRenderTarget`
 * comparisons. This module imports no renderer — fourJS or r187 — so the
 * expected values are independent of both engines' draw paths.
 */

/** The view clear colour every face and quad draw must not be mistaken for. */
export const CLEAR = [0.05, 0.1, 0.15, 1];

/**
 * The box interior's face colors in GL cube face order: +X, −X, +Y, −Y, +Z,
 * −Z. All six differ from `CLEAR` and from each other, so a swapped or missing
 * face cannot satisfy a texel comparison.
 */
export const CUBE_FACE_COLORS = [
  [0.8, 0.2, 0.1, 1],
  [0.1, 0.2, 0.8, 1],
  [0.2, 0.8, 0.1, 1],
  [0.1, 0.8, 0.2, 1],
  [0.8, 0.8, 0.1, 1],
  [0.1, 0.3, 0.8, 1],
];

/**
 * The fullscreen triangle's interpolated `uv` at the centre of the readback
 * texel `(px, py)` — `py` counted from the bottom, fourJS `readPixels` order —
 * of a `size × size` quad target, and the quad material's colour for it:
 * `(u, v, 0.25, 1)`.
 *
 * The triangle's clip-space corners carry uv `(0, -1)`, `(0, 1)` and `(2, 1)`,
 * so interpolation gives `u = (x_ndc + 1) / 2` and `v = (1 - y_ndc) / 2`. An
 * image row's distance from the top of the frame is `(rowFromTop + 0.5) /
 * size`, and the readback texel `py` sits at `rowFromTop = size - 1 - py`.
 * Both engines place `uv` this way — the comparison asserts their texels equal
 * exactly — so this one formula covers both.
 */
export function expectedQuadColor(px, py, size) {
  const u = (px + 0.5) / size;
  const v = (size - 1 - py + 0.5) / size;
  return [u, v, 0.25, 1];
}

/**
 * The texel the cube capture must show on GL cube face `face`: the authored
 * hemisphere colour. fourJS captures in GL face order on both backends; the
 * comparison maps r187's face indices through the engine's own layout.
 */
export function expectedCubeFaceColor(face) {
  return CUBE_FACE_COLORS[face];
}

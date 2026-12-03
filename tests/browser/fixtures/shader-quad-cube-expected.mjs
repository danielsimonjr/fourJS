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
  return expectedQuadColorAt(px, py, size, size);
}

/**
 * {@link expectedQuadColor} for a non-square target: `u` divides by the width
 * and `v` by the height, because the fullscreen triangle's clip-space `x` and
 * `y` map onto the target's own axes independently.
 */
export function expectedQuadColorAt(px, py, width, height) {
  const u = (px + 0.5) / width;
  const v = (height - 1 - py + 0.5) / height;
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

/**
 * The world point a patterned capture shows through GL cube face `face` at
 * readback texel `(px, py)` — `py` counted from the bottom — of a
 * `size × size` face, for the box interior the fixture renders.
 *
 * The direction is GL's own cube-map lookup, which is what every fourJS
 * sampler implements on both backends: with `s` and `t` the texel centre in
 * `[-1, 1]`,
 *
 * | face | direction        |
 * | ---- | ---------------- |
 * | 0 +X | `(1, -t, -s)`    |
 * | 1 −X | `(-1, -t, s)`    |
 * | 2 +Y | `(s, 1, t)`      |
 * | 3 −Y | `(s, -1, -t)`    |
 * | 4 +Z | `(s, -t, 1)`     |
 * | 5 −Z | `(-s, -t, -1)`   |
 *
 * and the box's planes sit two units from the origin on each axis, so the ray
 * reaches the plane the face looks at after scaling by `±2` on that axis.
 *
 * This encoding is the one that makes the capture a *test* of orientation
 * rather than of colour: a face rolled or mirrored within itself moves `u`
 * and `v` while leaving the colour constant, which a solid face cannot show.
 */
export function cubePatternPoint(face, px, py, size) {
  const s = (2 * (px + 0.5)) / size - 1;
  const t = (2 * (py + 0.5)) / size - 1;
  switch (face) {
    case 0:
      return [2, -2 * t, -2 * s];
    case 1:
      return [-2, -2 * t, 2 * s];
    case 2:
      return [2 * s, 2, 2 * t];
    case 3:
      return [2 * s, -2, -2 * t];
    case 4:
      return [2 * s, -2 * t, 2];
    case 5:
      return [-2 * s, -2 * t, -2];
    default:
      throw new RangeError("Cube face index must be 0 through 5.");
  }
}

/**
 * The pattern colour the fixture's materials write at a world point:
 * `((x + 2) / 4, (y + 2) / 4, (z + 2) / 4, 1)`, which stays inside `[0, 1]`
 * over the whole box interior so a normalized or half-float target cannot clip
 * it.
 */
export function cubePatternColorAt(worldX, worldY, worldZ) {
  return [(worldX + 2) / 4, (worldY + 2) / 4, (worldZ + 2) / 4, 1];
}

/**
 * The pattern texel GL cube face `face` must show at `(px, py)`, `py` from the
 * bottom: {@link cubePatternColorAt} evaluated at {@link cubePatternPoint}.
 */
export function expectedCubePatternColor(face, px, py, size) {
  const [x, y, z] = cubePatternPoint(face, px, py, size);
  return cubePatternColorAt(x, y, z);
}

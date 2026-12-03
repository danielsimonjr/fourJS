/**
 * CPU-only expectations for the #1398d `three/tsl` `PMREMGenerator`
 * comparison. This module imports no renderer — fourJS or r187 — so the values
 * it states are independent of both engines' capture and filter paths.
 */

/** The view clear colour neither side may be mistaken for. */
export const CLEAR = [0.05, 0.1, 0.15, 1];

/** The capture's face edge in texels: r187's `MIN_SIZE`, which any smaller `size` resolves up to. */
export const CAPTURE_SIZE = 256;

/** The last mip level of r187's own chain for a 256-texel capture, `log2(256) − 3`. */
export const MAX_LOD = 5;

/**
 * The six box faces' authored colours in GL order (+X, −X, +Y, −Y, +Z, −Z).
 * Face 0 is the red wall the sampled texel looks at, so level 0 of a capture
 * read down that direction is exactly `(1, 0, 0, 1)`; the other five are
 * distinct, so a filter that mixes them wrongly at a higher level produces a
 * different colour rather than the same one.
 */
export const FACE_COLORS = [
  [1, 0, 0, 1],
  [0.04, 0.44, 0.04, 1],
  [0.04, 0.04, 0.44, 1],
  [0.44, 0.44, 0.04, 1],
  [0.44, 0.04, 0.44, 1],
  [0.04, 0.44, 0.44, 1],
];

/** The sampled face: GL cube face 0, the +X hemisphere. */
export const SAMPLE_FACE = 0;

/**
 * The two sampled texels of the 256-texel level 0, `[column, row from the
 * bottom]`. Both are off-centre in both axes, so a face rolled or mirrored
 * within itself moves the sample; they are reflections of each other in `t`,
 * so a sampler that ignores the sign of `v` returns the same value for both.
 */
export const SAMPLE_TEXELS = /** @type {const} */ ([
  [173, 71],
  [173, CAPTURE_SIZE - 1 - 71],
]);

/** Level 0 of the capture, read down the first sampled direction: the unfiltered red wall. */
export const MIP0_COLOR = [1, 0, 0, 1];

/**
 * The direction GL's cube lookup assigns to face-local `(s, t)` in `[-1, 1]`,
 * written out as a switch rather than as a basis table so this file cannot
 * share a mistake with the implementation it checks.
 */
export function cubeDirection(face, s, t) {
  switch (face) {
    case 0:
      return [1, -t, -s];
    case 1:
      return [-1, -t, s];
    case 2:
      return [s, 1, t];
    case 3:
      return [s, -1, -t];
    case 4:
      return [s, -t, 1];
    case 5:
      return [-s, -t, -1];
    default:
      throw new RangeError("Cube face index must be 0 through 5.");
  }
}

/** The `[s, t]` a texel centre stands for on a `size × size` face. */
export function texelCenter(column, row, size) {
  return [(2 * (column + 0.5)) / size - 1, (2 * (row + 0.5)) / size - 1];
}

/**
 * The unit direction the texel at `texel` of level `lod` stands for: the same
 * image point at every level, which is what makes the mip comparison a
 * comparison of one direction instead of two.
 */
export function sampledDirection(lod, texel = SAMPLE_TEXELS[0]) {
  const size = Math.max(1, CAPTURE_SIZE >> lod);
  const column = Math.min(
    size - 1,
    Math.floor((texel[0] * size) / CAPTURE_SIZE),
  );
  const row = Math.min(size - 1, Math.floor((texel[1] * size) / CAPTURE_SIZE));
  const [s, t] = texelCenter(column, row, size);
  const direction = cubeDirection(SAMPLE_FACE, s, t);
  const length = Math.hypot(...direction);
  return {
    direction: direction.map((component) => component / length),
    column,
    row,
  };
}

/**
 * The roughness level `lod` was filtered for, r187's `lodToRoughness`: level 0
 * is a mirror and the last level is fully rough.
 */
export function levelRoughness(lod, maxLod = MAX_LOD) {
  return maxLod > 0 ? 1 - Math.sqrt(1 - lod / maxLod) : 0;
}

/** The face edge of level `lod` in a 256-texel capture: "mip 5" is an 8-texel face. */
export function levelEdge(lod) {
  return Math.max(1, CAPTURE_SIZE >> lod);
}

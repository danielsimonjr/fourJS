/**
 * CPU-only expectations for the #1399 `three/tsl` `pmremTexture` comparison.
 *
 * This module imports no renderer — fourJS or r187 — so the values it states
 * are independent of both engines' capture and filter paths:
 *
 * - the six box faces' authored colours and the sampled face,
 * - the roughness ladder, which is the input to r187's own level mapping, and
 * - the `roughness → mip` mapping itself, written from r187's
 *   `PMREMGenerator.lodToRoughness` inverse.
 *
 * The level 0 texel has an independent value because roughness 0 samples the
 * unfiltered capture; every rougher level is fourJS against r187 at the same
 * texel and level, because r187's `ggxConvolution` samples the source cubemap and
 * a CPU copy of it would be the implementation checking itself.
 */

/**
 * The default framebuffer / render-target clear neither lookup pass sets
 * explicitly — both engines clear to black — so rows must not be mistaken for
 * an uncleared framebuffer.
 */
export const CLEAR = [0, 0, 0, 1];

/** The capture's face edge in texels: r187's `MIN_SIZE`. */
export const CAPTURE_SIZE = 256;

/** The last mip level of r187's own chain for a 256-texel capture, `log2(256) − 3`. */
export const MAX_LOD = 5;

/**
 * The six box faces' authored colours in GL order (+X, −X, +Y, −Y, +Z, −Z).
 * Face 0 is the wall the sampled texel looks at, so a roughness-0 lookup down
 * that direction is exactly `(1, 0, 0)`.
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
 * The sampled texel of the 256-texel level 0, `[column, row from the bottom]`.
 * Off-centre in both axes, so a face rolled or mirrored within itself moves the
 * sample away from the red wall.
 */
export const SAMPLE_TEXEL = [173, 71];

/**
 * The texel reflected in `t` — the same column, the opposite row offset. The
 * two sample the same red wall at level 0, so their rough levels are what
 * separates them: a sampler or fixture that ignores the sign of `v` returns
 * the pair equal.
 */
export const SAMPLE_TEXEL_T = [173, 184];

/** Both declared texels; every roughness rung is sampled through each. */
export const SAMPLE_TEXELS = [SAMPLE_TEXEL, SAMPLE_TEXEL_T];

/**
 * The roughness ladder. 0 is the mirror row with an independent CPU value; the
 * rest exercise r187's `maxLod × r × (2 − r)` mapping at the interior, one just
 * below the last level, and the fully rough end. The near-mirror end is pinned
 * host-side in `shader-pmrem-texture.test.ts` instead: the filter's output at
 * roughness 0.05 sits under the movement band the rough-level test asserts, so
 * a browser rung there would fail the band rather than a defect.
 */
export const ROUGHNESS_LADDER = [0, 0.25, 0.5, 0.8, 0.95, 1];

/** The unfiltered red wall, what a roughness-0 lookup reads. */
export const MIP0_COLOR = [1, 0, 0];

/**
 * The direction GL's cube lookup assigns to face-local `(s, t)` in `[-1, 1]`,
 * written as a switch rather than a basis table so this file cannot share a
 * mistake with the implementation it checks.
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

/** The unit direction the sampled texel stands for at level 0. */
export function sampledDirection(texel = SAMPLE_TEXEL) {
  const [s, t] = texelCenter(texel[0], texel[1], CAPTURE_SIZE);
  const direction = cubeDirection(SAMPLE_FACE, s, t);
  const length = Math.hypot(...direction);
  return direction.map((component) => component / length);
}

/**
 * r187's `roughnessToMip`: `maxLod × r × (2 − r)` on a roughness clamped into
 * `[0, 1]`. This is the level `pmremTexture(env, uv, roughness)` samples.
 */
export function roughnessToMip(roughness, maxLod = MAX_LOD) {
  const r = Math.min(1, Math.max(0, roughness));
  return maxLod * r * (2 - r);
}

/** The face edge of level `lod` in a 256-texel capture. */
export function levelEdge(lod) {
  return Math.max(1, CAPTURE_SIZE >> lod);
}

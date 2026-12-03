/** The independent CPU oracle `shader-quad-cube-check.ts` compares against. */

/** The view clear colour every face and quad draw must not be mistaken for. */
export const CLEAR: readonly number[];

/**
 * The box interior's face colors in GL cube face order: +X, −X, +Y, −Y, +Z,
 * −Z. All six differ from `CLEAR` and from each other.
 */
export const CUBE_FACE_COLORS: readonly (readonly number[])[];

/**
 * The fullscreen triangle's interpolated `uv` at the centre of the readback
 * texel `(px, py)` — `py` counted from the bottom — of a `size × size` quad
 * target, as the quad material colors it: `(u, v, 0.25, 1)`.
 */
export function expectedQuadColor(
  px: number,
  py: number,
  size: number,
): readonly number[];

/**
 * {@link expectedQuadColor} for a non-square target: `u` divides by the width
 * and `v` by the height.
 */
export function expectedQuadColorAt(
  px: number,
  py: number,
  width: number,
  height: number,
): readonly number[];

/** The texel the cube capture must show on GL cube face `face`. */
export function expectedCubeFaceColor(face: number): readonly number[];

/**
 * The world point a patterned capture shows through GL cube face `face` at
 * readback texel `(px, py)`, `py` counted from the bottom, of a `size × size`
 * face — GL's own cube-map lookup, which every fourJS sampler implements.
 */
export function cubePatternPoint(
  face: number,
  px: number,
  py: number,
  size: number,
): readonly number[];

/**
 * The pattern colour the fixture's materials write at a world point:
 * `((x + 2) / 4, (y + 2) / 4, (z + 2) / 4, 1)`.
 */
export function cubePatternColorAt(
  worldX: number,
  worldY: number,
  worldZ: number,
): readonly number[];

/**
 * The pattern texel GL cube face `face` must show at `(px, py)`, `py` from the
 * bottom.
 */
export function expectedCubePatternColor(
  face: number,
  px: number,
  py: number,
  size: number,
): readonly number[];

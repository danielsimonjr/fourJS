/** The independent CPU oracle `shader-pmrem-tsl-check.ts` compares against. */

/** The view clear colour neither side may be mistaken for. */
export const CLEAR: readonly number[];

/** The capture's face edge in texels: r187's `MIN_SIZE`. */
export const CAPTURE_SIZE: number;

/** The last mip level of r187's own chain for a 256-texel capture. */
export const MAX_LOD: number;

/** The six box faces' authored colours in GL order (+X, −X, +Y, −Y, +Z, −Z). */
export const FACE_COLORS: readonly (readonly number[])[];

/** The sampled face: GL cube face 0, the +X hemisphere. */
export const SAMPLE_FACE: number;

/** The two sampled texels of the 256-texel level 0, `[column, row from the bottom]`. */
export const SAMPLE_TEXELS: readonly (readonly [number, number])[];

/** Level 0 read down the first sampled direction: the unfiltered red wall. */
export const MIP0_COLOR: readonly number[];

/** The direction GL's cube lookup assigns to face-local `(s, t)` in `[-1, 1]`. */
export function cubeDirection(
  face: number,
  s: number,
  t: number,
): readonly number[];

/** The `[s, t]` a texel centre stands for on a `size × size` face. */
export function texelCenter(
  column: number,
  row: number,
  size: number,
): readonly number[];

/**
 * The unit direction the texel at `texel` of level `lod` stands for, with the
 * level-local column and row it samples.
 */
export function sampledDirection(
  lod: number,
  texel?: readonly [number, number],
): {
  readonly direction: readonly number[];
  readonly column: number;
  readonly row: number;
};

/** The roughness level `lod` was filtered for. */
export function levelRoughness(lod: number, maxLod?: number): number;

/** The face edge of level `lod` in a 256-texel capture. */
export function levelEdge(lod: number): number;

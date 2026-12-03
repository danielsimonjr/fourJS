/** The independent CPU oracle `shader-pmrem-texture-check.ts` compares against. */

/** The view clear colour neither side may be mistaken for. */
export const CLEAR: readonly number[];
/** The capture's face edge in texels, r187's `MIN_SIZE`. */
export const CAPTURE_SIZE: number;
/** The last mip level of r187's own chain for a 256-texel capture. */
export const MAX_LOD: number;
/** The six box faces' authored RGBA colours in GL order. */
export const FACE_COLORS: readonly (readonly number[])[];
/** The sampled face: GL cube face 0, the +X hemisphere. */
export const SAMPLE_FACE: number;
/** The sampled texel of level 0, `[column, row from the bottom]`. */
export const SAMPLE_TEXEL: readonly number[];
/** The texel reflected in `t` — the same column, the opposite row offset. */
export const SAMPLE_TEXEL_T: readonly number[];
/** Both declared texels; every roughness rung is sampled through each. */
export const SAMPLE_TEXELS: readonly (readonly [number, number])[];
/** The roughness ladder: mirror, interior rungs, just under the last level and fully rough. */
export const ROUGHNESS_LADDER: readonly number[];
/** The unfiltered red wall a roughness-0 lookup reads. */
export const MIP0_COLOR: readonly number[];

/** The direction GL's cube lookup assigns to face-local `(s, t)`. */
export function cubeDirection(face: number, s: number, t: number): number[];
/** The `[s, t]` a texel centre stands for on a `size × size` face. */
export function texelCenter(
  column: number,
  row: number,
  size: number,
): number[];
/** The unit direction the sampled texel stands for at level 0. */
export function sampledDirection(texel?: readonly number[]): number[];
/** r187's `roughnessToMip`: `maxLod × r × (2 − r)` on a clamped roughness. */
export function roughnessToMip(roughness: number, maxLod?: number): number;
/** The face edge of level `lod` in a 256-texel capture. */
export function levelEdge(lod: number): number;

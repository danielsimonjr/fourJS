/**
 * The independent CPU oracle `materialx-physical-sampled-check.ts` compares
 * against, plus the authored constants and documents its page renders.
 */

/** Columns in the comparison target: one per source texel. */
export const WIDTH: number;
/** r187's punctual-light roughness floor's companion: the irradiance on the quad. */
export const LIGHT: readonly number[];
export const NORMAL: readonly number[];
export const VIEW: readonly number[];
export const LIGHT_ANGLE: number;
export const LIGHT_DIRECTION: readonly number[];
export const SPECULAR_COLOR: readonly number[];
export const BASE_COLOR: readonly number[];
export const ROUGH_IMAGE: readonly number[];
export const METAL_IMAGE: readonly number[];

/** Green lane of the roughness image at `texel`, in linear [0, 1]. */
export function roughnessTexel(texel: number): number;
/** Blue lane of the metalness image at `texel`, in linear [0, 1]. */
export function metalnessTexel(texel: number): number;

/** The three documents' authored roughness and metalness scales. */
export const DOCUMENTS: Readonly<
  Record<
    string,
    { readonly roughnessScale: number; readonly metalnessScale: number }
  >
>;
/** Every document name, in the order the fixture renders them. */
export const DOCUMENT_NAMES: readonly string[];

/** The sampled `[roughness, metalness]` a document produces at `texel`. */
export function expectedSample(document: string, texel: number): number[];

/** Decodes a binary16 word. */
export function decodeHalf(word: number): number;

/** The `(scale, bias)` pair r187's `DFGLUT` filters at `(roughness, dotNV)`. */
export function expectedDfg(
  halves: ArrayLike<number>,
  roughness: number,
  dotNV: number,
): number[];

/** The lit RGBA a document produces at `texel`, from the closed-form model. */
export function expectedLit(
  document: string,
  texel: number,
  halves: ArrayLike<number>,
): number[];

/** The lit RGBA of a surface at zero metalness with the given sampled roughness. */
export function expectedDielectricLit(
  roughness: number,
  halves: ArrayLike<number>,
): number[];

/** The direct-light model's per-channel colour at one sampled factor pair. */
export function litColor(
  roughness: number,
  metalness: number,
  halves: ArrayLike<number>,
): number[];

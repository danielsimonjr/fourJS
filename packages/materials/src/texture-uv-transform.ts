import type { Matrix3 } from "@fourjs/math";

/** A texture binding on a metallic-roughness material. */
export type StandardTextureSlot =
  | "map"
  | "metalRoughnessMap"
  | "emissiveMap"
  | "normalMap"
  | "occlusionMap"
  | "specularIntensityMap"
  | "specularColorMap"
  | "clearcoatMap"
  | "clearcoatRoughnessMap"
  | "clearcoatNormalMap"
  | "transmissionMap"
  | "sheenColorMap"
  | "sheenRoughnessMap"
  | "thicknessMap"
  | "iridescenceMap"
  | "iridescenceThicknessMap"
  | "anisotropyMap"
  | "diffuseTransmissionMap"
  | "diffuseTransmissionColorMap"
  | "diffuseRoughnessMap"
  | "metalnessMap";

/** Scales UVs about the origin, rotates them counterclockwise in radians, then adds an offset. */
export interface TextureUvTransform {
  /** Explicit affine UV matrix. Its coefficients replace offset, repeat and rotation when supplied. */
  readonly matrix?: Matrix3;
  /** Native UV stream to sample before applying the transform. Defaults to primary UVs. */
  readonly texCoord?: 0 | 1;
  /** Translation in UV coordinates, defaulting to zero. */
  readonly offset?: readonly [number, number];
  /** Scale along the U and V axes, defaulting to one. Negative values mirror. */
  readonly repeat?: readonly [number, number];
  /** Angle in radians about the UV origin, defaulting to zero. */
  readonly rotation?: number;
}

/** Per-slot transforms on one material. Omitted slots sample authored UVs. */
export type StandardTextureTransforms = Readonly<
  Partial<Record<StandardTextureSlot | "roughnessMap", TextureUvTransform>>
>;

/** Texture slot order shared by the WebGL and WebGPU standard shaders. */
export const STANDARD_TEXTURE_SLOTS = [
  "map",
  "metalRoughnessMap",
  "emissiveMap",
  "normalMap",
  "occlusionMap",
  "specularIntensityMap",
  "specularColorMap",
  "clearcoatMap",
  "clearcoatRoughnessMap",
  "clearcoatNormalMap",
  "transmissionMap",
  "sheenColorMap",
  "sheenRoughnessMap",
  "thicknessMap",
  "iridescenceMap",
  "iridescenceThicknessMap",
  "anisotropyMap",
  "diffuseTransmissionMap",
  "diffuseTransmissionColorMap",
  "diffuseRoughnessMap",
  "metalnessMap",
] as const;

/** Writes two padded affine rows relative to identity, ready for either backend. */
export function writeTextureUvTransform(
  rows: Float32Array,
  slot: StandardTextureSlot,
  transform: TextureUvTransform | null,
): void {
  const base = STANDARD_TEXTURE_SLOTS.indexOf(slot) * 8;
  if (base < 0) throw new RangeError("Unknown material texture slot.");
  const set = transform?.texCoord ?? 0;
  if (set !== 0 && set !== 1)
    throw new RangeError("Texture coordinate set must be 0 or 1.");
  if (transform?.matrix) {
    const e = transform.matrix.elements;
    if (!e.every(Number.isFinite) || e[2] !== 0 || e[5] !== 0 || e[8] !== 1)
      throw new RangeError("Expected a finite affine texture UV matrix.");
    rows[base] = e[0] - 1;
    rows[base + 1] = e[3];
    rows[base + 2] = e[6];
    rows[base + 3] = set;
    rows[base + 4] = e[1];
    rows[base + 5] = e[4] - 1;
    rows[base + 6] = e[7];
    return;
  }
  const u = transform?.offset?.[0] ?? 0;
  const v = transform?.offset?.[1] ?? 0;
  const sx = transform?.repeat?.[0] ?? 1;
  const sy = transform?.repeat?.[1] ?? 1;
  const angle = transform?.rotation ?? 0;
  if (![u, v, sx, sy, angle].every(Number.isFinite)) {
    throw new RangeError(
      "Texture UV offset, repeat and rotation must be finite.",
    );
  }
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  rows[base + 3] = set;
  rows[base] = c * sx - 1;
  rows[base + 1] = -s * sy;
  rows[base + 2] = u;
  rows[base + 4] = s * sx;
  rows[base + 5] = c * sy - 1;
  rows[base + 6] = v;
}

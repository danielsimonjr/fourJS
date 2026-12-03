/**
 * Independent expected values for the physical (lit) MaterialX sampled-
 * arithmetic comparison.
 *
 * Nothing here imports fourJS or three. The fixture feeds the same authored
 * textures to fourJS's `instantiateMaterialXSurface` and to r187's own
 * `MaterialXLoader`, then checks the sampled factors and the lit pixels against
 * these numbers and each other.
 *
 * **Sampled factors.** Each document authors `multiply(channel, scale)` for
 * roughness and again for metalness, so a texel produces
 *
 * ```text
 * roughness = roughnessImage[texel].g * roughnessScale
 * metalness = metalnessImage[texel].b * metalnessScale
 * ```
 *
 * **Lit colour.** The surface is then shaded by r187's direct-light model for one
 * punctual light, per channel:
 *
 * ```text
 * alpha    = max(roughness, 0.045)²                        // punctual floor
 * Fd       = F_Schlick(specularColor, 1, dotVH)
 * Fs       = F_Schlick(specularColorBlended, 1, dotVH)
 * Ess      = DFG(roughness, dotNV).x + DFG(roughness, dotNV).y
 * msc      = specularColorBlended (1/Ess − 1) + 1           // energy compensation
 * diffuse  = dotNL · albedo (1 − metalness) / π · (1 − Fd)
 * specular = dotNL · Fs · V_GGX_Smith · D_GGX · msc
 * out.rgb  = (diffuse + specular) · irradiance
 * ```
 *
 * `specularColor` is the dielectric reflectance r187's
 * `MeshPhysicalNodeMaterial.setupSpecular` derives from its default IOR of 1.5,
 * `((1.5 − 1)/(1.5 + 1))² = 0.04`; `specularColorBlended` is
 * `mix(specularColor, albedo, metalness)` and `specularF90` is one. The diffuse
 * term uses the *unblended* `specularColor` Fresnel, as
 * `PhysicalLightingModel.direct` does. `irradiance` is π on every channel:
 * fourJS's directional intensity 1 is r187's π (see `LIGHT`).
 *
 * The DFG table is a **parameter**, supplied by the caller from
 * `GGX_DFG_LUT_HALVES` the way `shader-bsdf-ggx-expected.mjs` takes it, so this
 * file stays free of renderer imports. `packages/render/tests/ggx-energy.test.mjs`
 * proves that table is word-for-word r187's `DFGLUTData`, which is what makes the
 * energy term here a CPU computation rather than a readback.
 */

/** Columns in the comparison target: one per source texel. */
export const WIDTH = 2;

/** r187's punctual-light roughness floor. */
const MIN_ROUGHNESS = 0.045;

/** The DFG table is 16 × 16 texels. */
const DFG_SIZE = 16;

/** fourJS's `DirectionalLight` intensity is irradiance/π, so intensity 1 is r187's π. */
export const LIGHT = [Math.PI, Math.PI, Math.PI];

/** The quad's view-space frame: camera on +z looking down −z at an unrotated quad. */
export const NORMAL = [0, 0, 1];
export const VIEW = [0, 0, 1];

/** The light's rotation about +y, and the resulting unit direction toward the light. */
export const LIGHT_ANGLE = 0.6;
export const LIGHT_DIRECTION = [
  Math.sin(LIGHT_ANGLE),
  0,
  Math.cos(LIGHT_ANGLE),
];

/** r187's dielectric reflectance at the loader's default IOR of 1.5; also fourJS's `DIELECTRIC_F0`. */
export const SPECULAR_COLOR = [0.04, 0.04, 0.04];

/** The documents' authored `base_color`, which is the albedo on both sides. */
export const BASE_COLOR = [0.8, 0.7, 0.6];

/**
 * The two 2 × 1 RGBA images both documents sample. Only `ROUGH_IMAGE`'s green
 * lane (128/255 and 51/255) and `METAL_IMAGE`'s blue lane (255/255 and 51/255)
 * are read, and each column differs, so a graph reading the wrong channel, the
 * wrong texel or the texture's average cannot reproduce the numbers below.
 */
export const ROUGH_IMAGE = [10, 128, 20, 255, 30, 51, 40, 255];
export const METAL_IMAGE = [50, 60, 255, 255, 70, 80, 51, 255];

/** Green lane of the roughness image at `texel`, in linear [0, 1]. */
export function roughnessTexel(texel) {
  return ROUGH_IMAGE[texel * 4 + 1] / 255;
}

/** Blue lane of the metalness image at `texel`, in linear [0, 1]. */
export function metalnessTexel(texel) {
  return METAL_IMAGE[texel * 4 + 2] / 255;
}

/**
 * The three documents, each a pair of scales written into the same two graphs:
 * `base` (roughness ×0.5, metalness ×0.75), `factorSwap` (those scales
 * exchanged, so every product must exchange by its ratio) and `dielectric`
 * (metalness ×0, which must shade as a dielectric).
 */
export const DOCUMENTS = {
  base: { roughnessScale: 0.5, metalnessScale: 0.75 },
  factorSwap: { roughnessScale: 0.75, metalnessScale: 0.5 },
  dielectric: { roughnessScale: 0.5, metalnessScale: 0 },
};

/** Every document name, in the order the fixture renders them. */
export const DOCUMENT_NAMES = ["base", "factorSwap", "dielectric"];

/** The sampled `[roughness, metalness]` a document produces at `texel`. */
export function expectedSample(document, texel) {
  const { roughnessScale, metalnessScale } = DOCUMENTS[document];
  return [
    roughnessTexel(texel) * roughnessScale,
    metalnessTexel(texel) * metalnessScale,
  ];
}

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Decodes a binary16 word. */
export function decodeHalf(word) {
  const sign = word & 0x8000 ? -1 : 1;
  const exponent = (word >> 10) & 0x1f;
  const mantissa = word & 0x3ff;
  if (exponent === 0) return sign * mantissa * 2 ** -24;
  if (exponent === 0x1f) return mantissa === 0 ? sign * Infinity : NaN;
  return sign * (1 + mantissa / 1024) * 2 ** (exponent - 15);
}

/** `F_Schlick` — Epic's `exp2` fit, `f0 (1 − F) + f90 F`. */
function schlick(f0, f90, dotVH) {
  const f = 2 ** (dotVH * (-5.55473 * dotVH - 6.98316));
  return f0 * (1 - f) + f90 * f;
}

/** `D_GGX`, `α² / (1 − N·H² (1 − α²))² / π`. */
function distributionGGX(alpha, dotNH) {
  const a2 = alpha * alpha;
  const denominator = 1 - dotNH * dotNH * (1 - a2);
  return a2 / (denominator * denominator) / Math.PI;
}

/** `V_GGX_SmithCorrelated`, `0.5 / max(gv + gl, 1e-6)`. */
function visibilityGGX(alpha, dotNL, dotNV) {
  const a2 = alpha * alpha;
  const gv = dotNL * Math.sqrt(a2 + (1 - a2) * dotNV * dotNV);
  const gl = dotNV * Math.sqrt(a2 + (1 - a2) * dotNL * dotNL);
  return 0.5 / Math.max(gv + gl, 1e-6);
}

/**
 * The `(scale, bias)` pair r187's `DFGLUT` returns at `(roughness, dotNV)`,
 * bilinearly filtered as the hardware sampler does: the coordinate is
 * `uv · 16 − 0.5` clamped into the table and the four neighbours blend by its
 * fraction. fourJS's packed energy table uses the same grid.
 */
export function expectedDfg(halves, roughness, dotNV) {
  const u = clamp01(roughness) * DFG_SIZE - 0.5;
  const v = clamp01(dotNV) * DFG_SIZE - 0.5;
  const u0 = Math.min(DFG_SIZE - 1, Math.max(0, Math.floor(u)));
  const v0 = Math.min(DFG_SIZE - 1, Math.max(0, Math.floor(v)));
  const du = u - u0;
  const dv = v - v0;
  const u1 = Math.min(DFG_SIZE - 1, u0 + 1);
  const v1 = Math.min(DFG_SIZE - 1, v0 + 1);
  const texel = (column, row) => {
    const word = row * DFG_SIZE + column;
    return [decodeHalf(halves[2 * word]), decodeHalf(halves[2 * word + 1])];
  };
  const a = texel(u0, v0);
  const b = texel(u1, v0);
  const c = texel(u0, v1);
  const d = texel(u1, v1);
  return [0, 1].map(
    (lane) =>
      (a[lane] * (1 - du) + b[lane] * du) * (1 - dv) +
      (c[lane] * (1 - du) + d[lane] * du) * dv,
  );
}

/** The lit RGBA a document produces at `texel`. `halves` is the 512-word DFG table. */
export function expectedLit(document, texel, halves) {
  const [roughness, metalness] = expectedSample(document, texel);
  return litColor(roughness, metalness, halves);
}

/**
 * The lit RGBA at zero metalness. `expectedLit` is this at a document's own
 * sampled factors, so the zero-metalness challenge row is checked against a
 * separate derivation rather than the same evaluation twice.
 */
export function expectedDielectricLit(roughness, halves) {
  return litColor(roughness, 0, halves);
}

/** The direct-light model's per-channel colour at one sampled factor pair. */
export function litColor(roughness, metalness, halves) {
  const alpha = Math.max(roughness, MIN_ROUGHNESS) ** 2;

  const dotNL = clamp01(dot3(NORMAL, LIGHT_DIRECTION));
  const dotNV = clamp01(dot3(NORMAL, VIEW));
  const half = [
    LIGHT_DIRECTION[0] + VIEW[0],
    LIGHT_DIRECTION[1] + VIEW[1],
    LIGHT_DIRECTION[2] + VIEW[2],
  ];
  const halfLength = Math.hypot(half[0], half[1], half[2]);
  const dotNH = clamp01(dot3(NORMAL, half) / halfLength);
  const dotVH = clamp01(dot3(VIEW, half) / halfLength);

  const [scale, bias] = expectedDfg(halves, roughness, dotNV);
  const Ess = scale + bias;

  return BASE_COLOR.map((albedo, channel) => {
    const blended =
      SPECULAR_COLOR[channel] * (1 - metalness) + albedo * metalness;
    const reflectance = schlick(SPECULAR_COLOR[channel], 1, dotVH);
    const fresnel = schlick(blended, 1, dotVH);
    const lobe =
      fresnel *
      visibilityGGX(alpha, dotNL, dotNV) *
      distributionGGX(alpha, dotNH);
    const energy = 1 + blended * (1 / Ess - 1);
    const diffuse = (albedo * (1 - metalness) * (1 - reflectance)) / Math.PI;
    return dotNL * (diffuse + lobe * energy) * LIGHT[channel];
  }).concat(1);
}

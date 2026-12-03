/**
 * Independent expected values for the physical (lit) MaterialX sampled-
 * arithmetic comparison.
 *
 * Nothing here imports fourJS or three. The fixture feeds the same authored
 * textures to fourJS's `instantiateMaterialXSurface` and to r187's own
 * `MaterialXLoader`, then checks the sampled factors and the lit pixels against
 * these numbers and against each other.
 *
 * ## The two halves of the comparison
 *
 * **Sampled factors.** Each document authors a `multiply(channel, scale)` for
 * roughness and one for metalness, so the factor a texel produces is
 *
 * ```text
 * roughness = roughnessImage[texel].g * roughnessScale
 * metalness = metalnessImage[texel].b * metalnessScale
 * ```
 *
 * **Lit colour.** The physical surface is then shaded by r187's direct-light
 * model for one punctual light, written out per channel:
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
 * `mix(specularColor, albedo, metalness)` and `specularF90` is
 * `mix(1, 1, metalness)`, i.e. one. The diffuse term uses the *unblended*
 * `specularColor` Fresnel, exactly as `PhysicalLightingModel.direct` does.
 * `irradiance` is π on every channel: fourJS's directional light intensity 1 is
 * r187's intensity π (see `LIGHT`).
 *
 * The DFG table is a **parameter**, supplied by the page from
 * `GGX_DFG_LUT_HALVES` the way `shader-bsdf-ggx-expected.mjs` takes it, so this
 * file stays free of renderer imports. `packages/render/tests/ggx-energy.test.mjs`
 * proves that table is word-for-word r187's `DFGLUTData`, which is what makes
 * the energy term here a CPU computation rather than a readback.
 */

/** Columns in the comparison target: one per source texel. */
export const WIDTH = 2;

/** r187's punctual-light roughness floor. */
const MIN_ROUGHNESS = 0.045;

/** The DFG table is 16 × 16 texels. */
const DFG_SIZE = 16;

/**
 * The light the fixture places. fourJS's `DirectionalLight` intensity is the
 * irradiance divided by π, so intensity 1 is r187's intensity π; both sides end
 * up with this irradiance on the quad.
 */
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

/**
 * The dielectric reflectance r187 derives from the MaterialX loader's default
 * IOR of 1.5. It is also fourJS's `DIELECTRIC_F0` for the same IOR.
 */
export const SPECULAR_COLOR = [0.04, 0.04, 0.04];

/** The documents' authored `base_color`, which is the albedo on both sides. */
export const BASE_COLOR = [0.8, 0.7, 0.6];

/**
 * The two 2 × 1 RGBA images both documents sample.
 *
 * Only two lanes are read: `ROUGH_IMAGE`'s **green** lane feeds roughness and
 * `METAL_IMAGE`'s **blue** lane feeds metalness. Each lane holds a different
 * value in each column (and never the same value as the other lane), so a graph
 * that read the wrong channel, the wrong texel, or the texture's average cannot
 * reproduce the per-texel numbers below. The green lane's two texels are
 * 128/255 ≈ 0.502 and 51/255 = 0.2; the blue lane's are 255/255 = 1 and
 * 51/255 = 0.2.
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
 * The three documents. Each is one pair of scales written into the same two
 * graphs:
 *
 * - `base` — the plan's numbers: roughness ×0.5, metalness ×0.75, so texel 1
 *   (green 255) gives exactly 0.1 and texel 0 (blue 255) gives exactly 0.75.
 * - `factorSwap` — the same two scales exchanged, with the graphs untouched.
 *   Every sampled product must exchange by exactly 0.75/0.5 = 1.5.
 * - `dielectric` — metalness ×0, so the sampled metalness is exactly zero at
 *   both texels and the surface must shade as a dielectric.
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
 * bilinearly filtered the way the hardware sampler filters it: the lookup
 * coordinate is `uv · 16 − 0.5` clamped into the table, and the four
 * neighbouring texels are blended by its fraction. fourJS's packed energy table
 * uses the same grid, so this is the shared convention rather than a
 * fourJS-specific choice.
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

/**
 * The lit RGBA a document produces at `texel`, written out from the formula in
 * this file's header. `halves` is the 512-word DFG table, which the page
 * supplies so that nothing here imports a renderer.
 */
export function expectedLit(document, texel, halves) {
  const [roughness, metalness] = expectedSample(document, texel);
  return litColor(roughness, metalness, halves);
}

/**
 * The lit RGBA of a surface at a given metalness, independent of which document
 * produced the factors.
 *
 * `expectedLit(document, texel, halves)` is this function at the document's own
 * sampled factors. The check file calls it directly for the zero-metalness
 * challenge row, so that "metalness zero stays dielectric" is compared against a
 * **second** derivation of the closed form (`metalness = 0` substituted by hand)
 * rather than against the same evaluation twice.
 */
export function expectedDielectricLit(roughness, halves) {
  return litColor(roughness, 0, halves);
}

/** The direct-light model's per-channel colour at one sampled factor pair. */
function litColor(roughness, metalness, halves) {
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

/**
 * Independent expected values for the r187 BSDF comparisons.
 *
 * Nothing here imports fourJS or three: every function is the arithmetic the
 * r187 source states. The fixture feeds the same inputs to the fourJS helper and
 * to the r187 `three/tsl` export, and checks both against these numbers.
 */

const RECIPROCAL_PI = 1 / Math.PI;
const EPSILON = 1e-6;
const MIN_ROUGHNESS = 0.045;

/** Fragments per axis of the comparison viewport. */
export const SIZE = 16;

/** Slope of the bent quad's authored normal. */
const BENT_SLOPE = 3;

/**
 * Every helper's arguments as an affine function of the fragment's `uv`, so one
 * table drives the fourJS graph, the r187 node and the CPU arithmetic. Each
 * entry is `[du, dv, constant]`.
 *
 * A shared table is what keeps a coefficient typo from silently passing: the
 * three consumers cannot drift, and only the *arithmetic* differs between them.
 */
export const ARGS = {
  dggx: { alpha: [0.7, 0, 0.2], dotNH: [0, 0.7, 0.2] },
  schlick: { f0: [0.5, 0, 0.04], dotVH: [0, 0.9, 0.05] },
  smith: { alpha: [0.6, 0, 0.3], dotNL: [0, 0.7, 0.25], dotNV: [0.6, 0, 0.35] },
  schlickToF0: { dotVH: [0, 0.7, 0.1] },
  dggxAniso: {
    alphaT: [0.5, 0, 0.3],
    alphaB: [0, 0.35, 0.5],
    dotNH: [0, 0.6, 0.25],
    dotTH: [0.7, 0, 0.2],
    dotBH: [0.5, 0, 0.15],
  },
  smithAniso: {
    alphaT: [0.5, 0, 0.25],
    alphaB: [0, 0.4, 0.4],
    dotTV: [0.6, 0, 0.3],
    dotBV: [0, 0.7, 0.2],
    dotTL: [0, 0.6, 0.25],
    dotBL: [0.5, 0, 0.35],
    dotNV: [0.55, 0, 0.4],
    dotNL: [0, 0.6, 0.3],
  },
  ggx: { f0: [0.5, 0, 0.04], roughness: [0, 0.4, 0.5], alphaT: [0.4, 0, 0.35] },
  sheen: { sheenRoughness: [0, 0.6, 0.3] },
  roughness: { roughness: [0.4, 0, 0.05] },
  lambert: {},
};

/** Evaluates one {@link ARGS} coefficient at `uv`. */
export function arg(coefficient, u, v) {
  return coefficient[0] * u + coefficient[1] * v + coefficient[2];
}

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit3 = (v) => {
  const length = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / length, v[1] / length, v[2] / length];
};

/**
 * The directional rows' per-fragment vectors, shared by the graphs and the CPU
 * arithmetic: a light, a shading normal and a diffuse colour that all sweep the
 * view.
 */
export function rowInputs(u, v) {
  return {
    light: unit3([0.25 + 0.6 * u, -0.35 + 0.7 * v, 0.8]),
    /**
     * The sheen row's light. A light near the view puts the half vector on the
     * normal, where `D_Charlie`'s `sin2h` is floored and the lobe collapses to
     * the clear colour; this oblique one keeps the row in a readable range.
     */
    sheenLight: unit3([0.75, 0.35, 0.45]),
    normal: unit3([-0.35 + 0.7 * u, -0.2 + 0.4 * v, 0.9]),
    diffuse: [0.2 + 0.6 * u, 0.15 + 0.5 * v, 0.9 - 0.6 * u],
    tangent: unit3([1, 0.4 * u - 0.2, 0]),
    view: [0, 0, 1],
    bitangent: [0, 1, 0],
    sheen: [0.4, 0.55, 0.75],
    fresnel: [0.3 + 0.5 * u, 0.25 + 0.6 * v, 0.8 - 0.4 * u],
  };
}

/** `BRDF_Lambert`: `diffuseColor / π`. */
export function expectedLambert(diffuseColor) {
  return diffuseColor.map((c) => c * RECIPROCAL_PI);
}

/** `D_GGX`: `alpha² / (1 - dotNH² (1 - alpha²))² / π`. */
export function expectedDggx(alpha, dotNH) {
  const a2 = alpha * alpha;
  const denominator = 1 - dotNH * dotNH * (1 - a2);
  return (a2 / (denominator * denominator)) * RECIPROCAL_PI;
}

/** `F_Schlick`: Epic's exp2 fit, `f0 (1 - F) + f90 F`. */
export function expectedFSchlick(f0, f90, dotVH) {
  const fresnel = 2 ** (dotVH * (-5.55473 * dotVH - 6.98316));
  return f0 * (1 - fresnel) + f90 * fresnel;
}

/** `V_GGX_SmithCorrelated`: `0.5 / max(gv + gl, EPSILON)`. */
export function expectedVSmith(alpha, dotNL, dotNV) {
  const a2 = alpha * alpha;
  const gv = dotNL * Math.sqrt(a2 + (1 - a2) * dotNV * dotNV);
  const gl = dotNV * Math.sqrt(a2 + (1 - a2) * dotNL * dotNL);
  return 0.5 / Math.max(gv + gl, EPSILON);
}

/** `Schlick_to_F0`, including the `0.9999` clamp on `x⁵`. */
export function expectedSchlickToF0(f, f90, dotVH) {
  const x = clamp01(1 - dotVH);
  const x2 = x * x;
  const x5 = Math.min(0.9999, Math.max(0, x * x2 * x2));
  return f.map((c) => (c - f90 * x5) / (1 - x5));
}

/** `D_GGX_Anisotropic`: `π⁻¹ alphaT alphaB w²` with `w = alphaT alphaB / |v|²`. */
export function expectedDggxAnisotropic(alphaT, alphaB, dotNH, dotTH, dotBH) {
  const a2 = alphaT * alphaB;
  const v = [alphaB * dotTH, alphaT * dotBH, a2 * dotNH];
  const w2 = a2 / dot3(v, v);
  return RECIPROCAL_PI * a2 * w2 * w2;
}

/** `V_GGX_SmithCorrelated_Anisotropic`. */
export function expectedVSmithAnisotropic(inputs) {
  const { alphaT, alphaB, dotTV, dotBV, dotTL, dotBL, dotNV, dotNL } = inputs;
  const gv = dotNL * Math.hypot(alphaT * dotTV, alphaB * dotBV, dotNV);
  const gl = dotNV * Math.hypot(alphaT * dotTL, alphaB * dotBL, dotNL);
  return 0.5 / Math.max(gv + gl, EPSILON);
}

/** r187's `alpha = max(roughness, 0.045)²` punctual-light floor. */
function punctualAlpha(roughness) {
  const floored = Math.max(roughness, MIN_ROUGHNESS);
  return floored * floored;
}

/** The half vector between a light and the view direction. */
function halfVector(lightDirection, viewDirection) {
  return unit3([
    lightDirection[0] + viewDirection[0],
    lightDirection[1] + viewDirection[1],
    lightDirection[2] + viewDirection[2],
  ]);
}

/** `BRDF_GGX` on r187's isotropic branch: `F · V · D`. */
export function expectedBrdfGgx(inputs, f0, roughness) {
  const { light, normal, view } = inputs;
  const alpha = punctualAlpha(roughness);
  const half = halfVector(light, view);
  return (
    expectedFSchlick(f0, 1, clamp01(dot3(view, half))) *
    expectedVSmith(
      alpha,
      clamp01(dot3(normal, light)),
      clamp01(dot3(normal, view)),
    ) *
    expectedDggx(alpha, clamp01(dot3(normal, half)))
  );
}

/**
 * `BRDF_GGX` on r187's anisotropic branch, where `alphaT = max(alphaT, alpha)`
 * and `alphaB = alpha`. The bitangent is the quad's `+Y`.
 */
export function expectedBrdfGgxAnisotropic(inputs, alphaTInput, f0, roughness) {
  const { light, normal, view, tangent, bitangent } = inputs;
  const alpha = punctualAlpha(roughness);
  const clampedAlphaT = Math.max(alphaTInput, alpha);
  const half = halfVector(light, view);
  return (
    expectedFSchlick(f0, 1, clamp01(dot3(view, half))) *
    expectedVSmithAnisotropic({
      alphaT: clampedAlphaT,
      alphaB: alpha,
      dotTV: dot3(tangent, view),
      dotBV: dot3(bitangent, view),
      dotTL: dot3(tangent, light),
      dotBL: dot3(bitangent, light),
      dotNV: clamp01(dot3(normal, view)),
      dotNL: clamp01(dot3(normal, light)),
    }) *
    expectedDggxAnisotropic(
      clampedAlphaT,
      alpha,
      clamp01(dot3(normal, half)),
      dot3(tangent, half),
      dot3(bitangent, half),
    )
  );
}

/** `BRDF_Sheen`: `sheen · D_Charlie · V_Neubelt`. */
export function expectedBrdfSheen(inputs, sheenRoughness) {
  const { sheenLight: lightDirection, view: viewDirection, sheen } = inputs;
  const normalView = viewDirection;
  const half = halfVector(lightDirection, viewDirection);
  const dotNL = clamp01(dot3(normalView, lightDirection));
  const dotNV = clamp01(dot3(normalView, viewDirection));
  const dotNH = clamp01(dot3(normalView, half));
  const alpha = sheenRoughness * sheenRoughness;
  const invAlpha = 1 / alpha;
  const sin2h = Math.max(1 - dotNH * dotNH, 0.0078125);
  const charlie = ((2 + invAlpha) * sin2h ** (invAlpha * 0.5)) / (2 * Math.PI);
  const neubelt = clamp01(1 / (4 * (dotNL + dotNV - dotNL * dotNV)));
  return sheen.map((c) => c * charlie * neubelt);
}

/** The bent quad's authored corner normal at `u = 0` or `u = 1`: unit `(k t, 0, 1)`. */
export function bentNormal(u, k = BENT_SLOPE) {
  const x = k * (2 * u - 1);
  const length = Math.hypot(x, 1);
  return [x / length, 0, 1 / length];
}

/**
 * The bent quad's normal at fragment column `column`: interpolate the corner
 * normals and normalize, exactly as the rasteriser does for a quad facing the
 * camera head-on (`u` is affine in screen `x`).
 */
function bentShadingNormal(column) {
  const u = (column + 0.5) / SIZE;
  const left = bentNormal(0),
    right = bentNormal(1);
  const x = left[0] * (1 - u) + right[0] * u;
  const z = left[2] * (1 - u) + right[2] * u;
  const length = Math.hypot(x, z);
  return [x / length, 0, z / length];
}

/**
 * `getGeometryRoughness` for the bent quad at horizontal position `u`.
 *
 * The normal depends on `x` alone, so `dFdy` is exactly zero, and `dFdx` is the
 * one value per 2×2 quad both rasterisers emit — the forward difference from
 * the quad's left column to its right one, which never straddles its edge.
 */
export function bentGeometryRoughness(u) {
  const column = Math.min(SIZE - 1, Math.floor(u * SIZE));
  const pair = column - (column % 2);
  const left = bentShadingNormal(pair),
    right = bentShadingNormal(pair + 1);
  let result = 0;
  for (let axis = 0; axis < 3; axis++)
    result = Math.max(result, Math.abs(right[axis] - left[axis]));
  return result;
}

/** `getRoughness`: `min(max(roughness, 0.045) + geometryRoughness, 1)`. */
export function expectedRoughness(roughness, geometryRoughness) {
  return Math.min(Math.max(roughness, MIN_ROUGHNESS) + geometryRoughness, 1);
}

/** Decodes a binary16 word. */
export function decodeHalf(word) {
  const sign = word & 0x8000 ? -1 : 1;
  const exponent = (word >> 10) & 0x1f;
  const mantissa = word & 0x3ff;
  if (exponent === 0) return sign * mantissa * 2 ** -24;
  if (exponent === 0x1f) return mantissa === 0 ? sign * Infinity : NaN;
  return sign * (1 + mantissa / 1024) * 2 ** (exponent - 15);
}

/**
 * `DFGLUT`: the `(scale, bias)` texel r187's RG16F table holds at the centre of
 * the texel `uv` selects.
 *
 * `halves` is the 512-word table, passed in so this file stays free of renderer
 * imports. `packages/render/tests/ggx-energy.test.mjs` proves that table is
 * word-for-word r187's `DFGLUTData`, which is what makes this a CPU oracle
 * rather than a readback.
 */
export function expectedDfgLut(halves, roughness, dotNV) {
  const column = Math.min(15, Math.max(0, Math.floor(roughness * 16)));
  const row = Math.min(15, Math.max(0, Math.floor(dotNV * 16)));
  const texel = row * 16 + column;
  return [decodeHalf(halves[2 * texel]), decodeHalf(halves[2 * texel + 1])];
}

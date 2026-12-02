/**
 * Independent expected values for the r187 EON, environment-BRDF and SH
 * comparisons.
 *
 * Nothing here imports fourJS or three: `BRDF_EON`, `EON_DirectionalAlbedo`,
 * `getShIrradianceAt` and the DFG split-sum combination are the arithmetic
 * `nodes/functions/BSDF/BRDF_EON.js`, `nodes/functions/BSDF/EnvironmentBRDF.js`
 * and `nodes/functions/material/getShIrradianceAt.js` state in three.js r187,
 * retyped here. The fixture feeds the same inputs to the fourJS helper and to
 * the r187 `three/tsl` export, and checks both against these numbers.
 *
 * The DFG table is passed in, not imported: the words live in
 * `@fourjs/render`, and an import here would make this file a readback instead
 * of an oracle.
 */

import { expectedDfgLut } from "./shader-bsdf-ggx-expected.mjs";

/** Fragments per axis of the comparison viewport. */
export const SIZE = 16;

/** The clear colour every row draws over, as #1382a used. */
export const CLEAR = [0.05, 0.1, 0.15, 1];

/** The EON albedo the rough rows hold, from the plan. */
export const DIFFUSE = [0.5, 0.25, 0.125];

/**
 * The `EnvironmentBRDF` Fresnel pair. `specularF90` is deliberately different
 * from `specularColor`, so a helper that returns the DFG table's first lane
 * alone (`specularColor * fab.x`) cannot match.
 */
export const SPECULAR_COLOR = [0.04, 0.2, 0.6];

/** Grazing Fresnel reflectance, one as in r187's physical lighting model. */
export const SPECULAR_F90 = 1;

/** r187's `EON_EPSILON`. */
const EON_EPSILON = 1e-7;

/** `0.5 - 2/(3π)` — the Portsmouth EON `A` amplitude's slope. */
const FON_A_COEFFICIENT = 0.5 - 2 / (3 * Math.PI);

/** `2/3 - 28/(15π)` — the average-albedo slope of the multi-scatter term. */
const FON_AVERAGE_ALBEDO_COEFFICIENT = 2 / 3 - 28 / (15 * Math.PI);

const RECIPROCAL_PI = 1 / Math.PI;

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

function unit(a) {
  const length = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / length, a[1] / length, a[2] / length];
}

/**
 * The shading frame every `BRDF_EON` row shares. `dot(N, V)` is 0.526 while
 * `dot(N, L)` sweeps 0.35 to 1.0, so the two cosines differ at every fragment
 * and a swap of them moves the texel rather than cancelling.
 *
 * The light crosses the view, so `s = L·V − dotNL·dotNV` is positive on 135 of
 * the 256 fragments and negative on the other 121. r187 divides `s` by
 * `max(dotNL, dotNV)` only on the positive branch and keeps it raw otherwise;
 * the row therefore exercises both branches, and a `min` divisor or a
 * branch-less form is a mismatch instead of a coincidence.
 */
export const NORMAL_VIEW = [0, 0.894427191, 0.4472135955];

/** `dot(normal, view) = 0.526`, close to but distinct from the light cosines. */
export const VIEW_DIRECTION = [0.8148, 0.3621, 0.4527];

/** The per-fragment light direction: unit length, crossing the view. */
export function lightDirection(u, v) {
  return unit(lightSweep(u, v));
}

/**
 * The unnormalized light sweep, as `[perU, perV, constant]` per component. The
 * fixture rebuilds {@link lightDirection} from this table so the graph and the
 * oracle cannot drift, and `lightDirection` normalizes it exactly as the graph
 * does.
 */
export const LIGHT_SWEEP = [
  [1.4, 0, -0.7],
  [0, 0.6, 0.1],
  [0, 0, 0.35],
];

/** The unnormalized light at `(u, v)`. */
export function lightSweep(u, v) {
  return LIGHT_SWEEP.map(
    ([perU, perV, constant]) => perU * u + perV * v + constant,
  );
}

/**
 * The albedo the zero-roughness rows use. It sweeps the view — a constant
 * albedo would make the gate rows constant, and a constant row proves nothing.
 * At `(0, 0)` it is {@link DIFFUSE}.
 */
export function diffuseSweep(u, v) {
  return [0.5 - 0.3 * u, 0.25 + 0.15 * v, 0.125 + 0.3 * u];
}

/** The cosine `EON_DirectionalAlbedo` rows sweep: 0.1 at `u = 0`, 0.9 at `u = 1`. */
export function albedoDotNV(u) {
  return 0.1 + 0.8 * u;
}

/**
 * The nine real spherical-harmonic coefficients the SH rows evaluate, in
 * r187's order. Every lane sweeps the view, so both the `y`-major and the
 * `x`-major row change in all three channels; bands 1 (`y`) and 3 (`x`) never
 * cross, so swapping them moves every fragment rather than one column.
 */
export function shCoefficients(u, v = 0.5) {
  return [
    [0.1 + 0.1 * u, 0.12 + 0.05 * v, 0.08 + 0.04 * u],
    [0.4 + 0.4 * u, 0.3 + 0.1 * v, 0.2 + 0.05 * u],
    [0.05 + 0.03 * v, 0.3 + 0.06 * u, 0.15 + 0.05 * v],
    [1.2 - 0.4 * u, 0.25 + 0.08 * v, 0.35 - 0.1 * u],
    [0.06 + 0.02 * u, 0.04 + 0.02 * v, 0.03 + 0.01 * u],
    [0.02 + 0.01 * v, 0.07 + 0.02 * u, 0.05 + 0.02 * v],
    [0.3 + 0.05 * u, 0.2 + 0.05 * v, 0.1 + 0.03 * u],
    [0.12 + 0.03 * u, 0.09 + 0.02 * v, 0.11 + 0.02 * u],
    [0.25 - 0.05 * u, 0.15 + 0.04 * v, 0.05 + 0.03 * u],
  ];
}

/** The two SH normals: `y`-major and `x`-major. */
export const SH_NORMALS = {
  up: [0, 1, 0],
  right: [1, 0, 0],
  /**
   * The only normal whose `z` is nonzero: bands 2 (`z`), 5 (`yz`) and 7
   * (`xz`) vanish on `up` and `right`, so their weights are invisible to
   * those rows and a wrong weight on any of them would pass unnoticed.
   */
  diagonal: [0.5773502691896258, 0.5773502691896258, 0.5773502691896258],
};

/** r187's `FON_DirectionalAlbedo({ mu, roughness, A })`. */
function fonDirectionalAlbedo(mu, roughness, A) {
  const muComp = 1 - mu;
  const gOverPi =
    muComp *
    (muComp * (muComp * (muComp * 0.0714429953 - 0.332181442) + 0.491881867) +
      0.0571085289);
  return A * (roughness * gOverPi + 1);
}

/** r187's `BRDF_EON` at one fragment's inputs. */
export function expectedBrdfEon(
  lightDirection,
  diffuseColor,
  roughness,
  normalView = NORMAL_VIEW,
  viewDirection = VIEW_DIRECTION,
) {
  const rho = diffuseColor.map(clamp01);
  const dotNL = clamp01(dot3(normalView, lightDirection));
  const dotNV = clamp01(dot3(normalView, viewDirection));
  // At or below the epsilon r187 returns the Lambert term, before any of the
  // polynomial work. The gate comes first so the zero row cannot drift.
  if (roughness <= EON_EPSILON) return rho.map((c) => c * RECIPROCAL_PI);

  const s = dot3(lightDirection, viewDirection) - dotNL * dotNV;
  const sOverT = s > 0 ? s / Math.max(Math.max(dotNL, dotNV), EON_EPSILON) : s;
  const A = 1 / (roughness * FON_A_COEFFICIENT + 1);
  const singleScatter = rho.map(
    (c) => c * RECIPROCAL_PI * A * (roughness * sOverT + 1),
  );

  const averageAlbedo = A * (roughness * FON_AVERAGE_ALBEDO_COEFFICIENT + 1);
  const averageComplement = 1 - averageAlbedo;
  const albedoV = fonDirectionalAlbedo(dotNV, roughness, A);
  const albedoL = fonDirectionalAlbedo(dotNL, roughness, A);
  return rho.map((c, lane) => {
    const rhoMultiScatter =
      (c * c * averageAlbedo) /
      Math.max(1 - c * averageComplement, EON_EPSILON);
    const multiScatter =
      (rhoMultiScatter *
        RECIPROCAL_PI *
        Math.max(1 - albedoV, EON_EPSILON) *
        Math.max(1 - albedoL, EON_EPSILON)) /
      Math.max(averageComplement, EON_EPSILON);
    return (singleScatter[lane] ?? 0) + multiScatter;
  });
}

/** r187's `EON_DirectionalAlbedo`. At or below the epsilon this is the raw colour. */
export function expectedEonAlbedo(diffuseColor, roughness, dotNV) {
  const rho = diffuseColor.map(clamp01);
  if (roughness <= EON_EPSILON) return rho;
  const A = 1 / (roughness * FON_A_COEFFICIENT + 1);
  const directionalAlbedo = fonDirectionalAlbedo(clamp01(dotNV), roughness, A);
  const averageAlbedo = A * (roughness * FON_AVERAGE_ALBEDO_COEFFICIENT + 1);
  return rho.map((c) => {
    const rhoMultiScatter =
      (c * c * averageAlbedo) /
      Math.max(1 - c * (1 - averageAlbedo), EON_EPSILON);
    return c * directionalAlbedo + rhoMultiScatter * (1 - directionalAlbedo);
  });
}

/** r187's `getShIrradianceAt([normal, shCoefficients])`, per channel. */
export function expectedIrradiance(normal, coefficients) {
  const [x, y, z] = normal;
  const at = (index) => coefficients[index] ?? [0, 0, 0];
  const result = at(0).map((v) => v * 0.886227);
  const add = (index, weight) => {
    const term = at(index);
    for (let lane = 0; lane < 3; lane++)
      result[lane] += (term[lane] ?? 0) * weight;
  };
  // Band 1 reads `y`, band 2 `z`, band 3 `x` — in that order.
  add(1, 2 * 0.511664 * y);
  add(2, 2 * 0.511664 * z);
  add(3, 2 * 0.511664 * x);
  add(4, 2 * 0.429043 * x * y);
  add(5, 2 * 0.429043 * y * z);
  add(6, z * z * 0.743125 - 0.247708);
  add(7, 2 * 0.429043 * x * z);
  // Band 8 carries no extra factor of two.
  add(8, 0.429043 * (x * x - y * y));
  return result;
}

/** The DFG `(scale, bias)` pair `EnvironmentBRDF` reads at `(roughness, dotNV)`. */
export function dfgPair(halves, roughness, dotNV) {
  return expectedDfgLut(halves, roughness, dotNV);
}

/** `EnvironmentBRDF` — `specularColor * fab.x + specularF90 * fab.y`. */
export function expectedEnvironmentBrdf(
  halves,
  roughness,
  dotNV,
  specularColor = SPECULAR_COLOR,
  specularF90 = SPECULAR_F90,
) {
  const [scale, bias] = dfgPair(halves, roughness, dotNV);
  return specularColor.map((c) => c * scale + specularF90 * bias);
}

/** The row names, in the order the fixture draws them. */
export const OPS = [
  "BRDF_EON_zero",
  "BRDF_EON_rough",
  "EON_DirectionalAlbedo_zero",
  "EON_DirectionalAlbedo_rough",
  "EnvironmentBRDF",
  "getShIrradianceAt_up",
  "getShIrradianceAt_right",
  "getShIrradianceAt_diagonal",
];

/**
 * One row's RGBA value at `(u, v)`, as the target stores it. `halves` is the
 * 512-word RG16F DFG table the environment row samples.
 */
export function expectedRow(op, u, v, halves) {
  let value;
  switch (op) {
    case "BRDF_EON_zero":
      value = expectedBrdfEon(lightDirection(u, v), diffuseSweep(u, v), 0);
      break;
    case "BRDF_EON_rough":
      value = expectedBrdfEon(lightDirection(u, v), DIFFUSE, 0.4);
      break;
    case "EON_DirectionalAlbedo_zero":
      value = expectedEonAlbedo(diffuseSweep(u, v), 0, albedoDotNV(u));
      break;
    case "EON_DirectionalAlbedo_rough":
      value = expectedEonAlbedo(DIFFUSE, 0.4, albedoDotNV(u));
      break;
    case "EnvironmentBRDF":
      value = expectedEnvironmentBrdf(halves, u, v);
      break;
    case "getShIrradianceAt_up":
      value = expectedIrradiance(SH_NORMALS.up, shCoefficients(u, v));
      break;
    case "getShIrradianceAt_right":
      value = expectedIrradiance(SH_NORMALS.right, shCoefficients(u, v));
      break;
    case "getShIrradianceAt_diagonal":
      value = expectedIrradiance(SH_NORMALS.diagonal, shCoefficients(u, v));
      break;
    default:
      throw new Error("Unknown row: " + op);
  }
  return [...value, 1];
}

/**
 * The same row evaluated with two SH band coefficients exchanged, for the
 * check file's "a swap of these bands must fail the row" assertions. `up`
 * and `right` separate the `y` band (1) from the `x` band (3); `diagonal`
 * has `x == y == z`, which makes any linear-vs-linear swap cancel there, so
 * it separates the `y` band (1) from the `z²` band (6) instead — the `z²`
 * basis factor is ~0 at the diagonal, so the swap survives.
 */
export function expectedRowWithSwappedShBands(op, u, v, first = 1, second = 3) {
  const coefficients = shCoefficients(u, v);
  const swapped = coefficients.map((value, index) =>
    index === first
      ? coefficients[second]
      : index === second
        ? coefficients[first]
        : value,
  );
  const normal =
    op === "getShIrradianceAt_up"
      ? SH_NORMALS.up
      : op === "getShIrradianceAt_diagonal"
        ? SH_NORMALS.diagonal
        : SH_NORMALS.right;
  return [...expectedIrradiance(normal, swapped), 1];
}

/**
 * The value a helper that drops the `specularF90 * fab.y` term would write, so
 * the check file can require the two to differ.
 */
export function expectedEnvironmentBrdfScaleOnly(halves, roughness, dotNV) {
  const [scale] = dfgPair(halves, roughness, dotNV);
  return SPECULAR_COLOR.map((c) => c * scale);
}

/**
 * Independent expected values for the r187 LTC comparisons.
 *
 * Nothing here imports fourJS or three: `LTC_EdgeVectorFormFactor`,
 * `LTC_ClippedSphereFormFactor`, the LUT mapping and both evaluate functions
 * are the arithmetic `nodes/functions/BSDF/LTC.js` states in three.js r187,
 * retyped here. The fixture feeds the same rectangle and shading point to the
 * fourJS helper and to the r187 `three/tsl` export, and checks both against
 * these numbers.
 */

/** Fragments per axis of the comparison viewport. */
export const SIZE = 16;

/** The transparent clear every row draws over. */
export const CLEAR = [0.05, 0.1, 0.15, 1];

/**
 * What a row adds where the back-face gate rejects the fragment. The helper
 * itself returns the zero vector there, and a framebuffer that stored plain
 * black would be indistinguishable from one that never drew — the
 * black-on-black trap. Adding this offset keeps the rejected half visibly
 * drawn on both engines while leaving a helper that fails to gate its own
 * output off by exactly this vector.
 */
export const ESCAPE = [0, 0.5, 0.25];

/**
 * The area light: a rectangle tilted in depth, so its two long edges sit at
 * different distances and the light-plane test splits the viewport in half.
 * `p0 → p1 → p2 → p3` winds counter-clockwise seen from the camera side, which
 * is the winding r187 assumes.
 */
export const CORNERS = [
  [-0.9, -0.55, -0.2],
  [-0.9, 0.55, -0.2],
  [0.9, 0.55, 1],
  [0.9, -0.55, 1],
];

/** The same four corners wound the other way; the lit half is the mirror image. */
export const CORNERS_CLOCKWISE = [
  CORNERS[0],
  CORNERS[3],
  CORNERS[2],
  CORNERS[1],
];

/** The LTC matrix `mInv`, column-major, nine numbers. Not a multiple of the identity. */
export const M_INV = [1.35, 0.22, 0.12, 0.31, 0.72, 0.09, 0.18, 0.07, 0.95];

const LUT_SIZE = 64;
const LUT_SCALE = (LUT_SIZE - 1) / LUT_SIZE;
const LUT_BIAS = 0.5 / LUT_SIZE;

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const subtract = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const lengthOf = (a) => Math.hypot(a[0], a[1], a[2]);
function unit(a) {
  const length = lengthOf(a) || 1;
  return [a[0] / length, a[1] / length, a[2] / length];
}

/** The shading normal every `LTC_Evaluate` fragment uses, normalized. */
export const SHADING_NORMAL = unit([0.25, 0.1, 0.96]);

/** The `dot(N, V)` both `LTC_Uv` rows hold or sweep, chosen so `sqrt(1 - N·V)` is 0.8 and not zero. */
export const UV_DOT_NV = 0.36;

/** Column-major 3×3 times a column vector, as GLSL and WGSL both read it. */
function transform(matrix, v) {
  return [
    matrix[0] * v[0] + matrix[3] * v[1] + matrix[6] * v[2],
    matrix[1] * v[0] + matrix[4] * v[1] + matrix[7] * v[2],
    matrix[2] * v[0] + matrix[5] * v[1] + matrix[8] * v[2],
  ];
}

/** Column-major 3×3 product `a · b`. */
function multiply(matrix, other) {
  const out = new Array(9);
  for (let column = 0; column < 3; column++)
    for (let row = 0; row < 3; row++)
      out[column * 3 + row] =
        matrix[row] * other[column * 3] +
        matrix[3 + row] * other[column * 3 + 1] +
        matrix[6 + row] * other[column * 3 + 2];
  return out;
}

/** The shading point for fragment `(u, v)`, in front of the tilted rectangle. */
export function shadingPoint(u, v) {
  return [-0.95 + 1.9 * u, -0.65 + 1.3 * v, 0.4];
}

/** `lightNormal · (P - p0) >= 0`, the gate both evaluate helpers apply. */
export function litSide(corners, point) {
  const lightNormal = cross(
    subtract(corners[1], corners[0]),
    subtract(corners[3], corners[0]),
  );
  return dot3(lightNormal, subtract(point, corners[0])) >= 0;
}

/** r187's `LTC_Uv` for one roughness and `dot(N, V)`. */
export function expectedLtcUv(roughness, dotNV) {
  return [
    roughness * LUT_SCALE + LUT_BIAS,
    Math.sqrt(1 - clamp01(dotNV)) * LUT_SCALE + LUT_BIAS,
  ];
}

/** r187's `LTC_EdgeVectorFormFactor`. */
function edgeVectorFormFactor(v1, v2) {
  const x = dot3(v1, v2);
  const y = Math.abs(x);
  const a = (y * 0.0145206 + 0.4965155) * y + 0.8543985;
  const b = (y + 4.1616724) * y + 3.417594;
  const v = a / b;
  const theta = x > 0 ? v : 0.5 / Math.sqrt(Math.max(1 - x * x, 1e-7)) - v;
  return scale(cross(v1, v2), theta);
}

/** r187's `LTC_ClippedSphereFormFactor`. */
function clippedSphereFormFactor(f) {
  const l = lengthOf(f);
  return Math.max((l * l + f[2]) / (l + 1), 0);
}

/** The signed sum of the four edge form factors around a closed rectangle. */
function rectangleFormFactor(coords) {
  let total = [0, 0, 0];
  for (let i = 0; i < 4; i++)
    total = add(total, edgeVectorFormFactor(coords[i], coords[(i + 1) % 4]));
  return total;
}

/**
 * r187's `LTC_Evaluate` at `point`, as the scalar all three result lanes carry.
 * The basis is built around {@link SHADING_NORMAL} and the view direction
 * `-P`, matching the fixture's per-fragment `N` and `V`.
 */
export function expectedLtcEvaluate(point, corners = CORNERS) {
  if (!litSide(corners, point)) return 0;
  const N = SHADING_NORMAL;
  const V = unit(scale(point, -1));
  const t1 = unit(subtract(V, scale(N, dot3(V, N))));
  const t2 = scale(cross(N, t1), -1);
  // `mInv · [T1 T2 N]ᵀ`: row `r` of the product is
  // `sum_k mInv[r][k] · B[column][k]`, and in column-major storage
  // `mInv[r][k]` is `M_INV[k * 3 + r]` while `B[column][k]` is
  // `basis[k * 3 + column]`.
  const basis = [...t1, ...t2, ...N];
  const matrix = new Array(9);
  for (let column = 0; column < 3; column++)
    for (let row = 0; row < 3; row++)
      matrix[column * 3 + row] =
        M_INV[row] * basis[column] +
        M_INV[3 + row] * basis[3 + column] +
        M_INV[6 + row] * basis[6 + column];
  const coords = corners.map((corner) =>
    unit(transform(matrix, subtract(corner, point))),
  );
  return clippedSphereFormFactor(rectangleFormFactor(coords));
}

/** r187's `LTC_Evaluate_Volume` — no basis, and `abs()` before the clip. */
export function expectedLtcEvaluateVolume(point, corners = CORNERS) {
  if (!litSide(corners, point)) return 0;
  const coords = corners.map((corner) => unit(subtract(corner, point)));
  return clippedSphereFormFactor(
    rectangleFormFactor(coords).map((lane) => Math.abs(lane)),
  );
}

/** The corners a row evaluates against: the clockwise rows mirror the winding. */
export function rowCorners(op) {
  return op.endsWith("_clockwise") ? CORNERS_CLOCKWISE : CORNERS;
}

/** Whether `op` names the volumetric helper rather than the LTC one. */
export function rowIsVolume(op) {
  return op.startsWith("LTC_Evaluate_Volume");
}

/**
 * The value a row draws at `(u, v)`, expanded to the RGBA the target stores:
 * the helper's scalar repeated over RGB, plus {@link ESCAPE} wherever the
 * back-face gate closes.
 */
export function expectedRow(op, u, v) {
  if (op === "LTC_Uv_roughness") {
    const [x, y] = expectedLtcUv(0.15 + 0.7 * u, UV_DOT_NV);
    return [x, y, 0, 1];
  }
  if (op === "LTC_Uv_dotNV") {
    const [x, y] = expectedLtcUv(0.75, UV_DOT_NV + 0.6 * v);
    return [x, y, 0, 1];
  }
  const point = shadingPoint(u, v),
    corners = rowCorners(op);
  const value = rowIsVolume(op)
    ? expectedLtcEvaluateVolume(point, corners)
    : expectedLtcEvaluate(point, corners);
  const escape = litSide(corners, point) ? 0 : 1;
  return [0, 1, 2].map((lane) => value + ESCAPE[lane] * escape).concat(1);
}

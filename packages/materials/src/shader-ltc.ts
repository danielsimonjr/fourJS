import { Matrix3 } from "@fourjs/math";
import type {
  ShaderExpression,
  ShaderGraphBuilder,
  ShaderOperand,
} from "./node-material-builder.js";
import { shaderMat3 } from "./shader-constructors.js";

/** r187's `LUT_SIZE`, the table the LTC lookup samples. */
const LTC_LUT_SIZE = 64;

/** `(LUT_SIZE - 1) / LUT_SIZE` — the LTC lookup's scale. */
const LTC_LUT_SCALE = (LTC_LUT_SIZE - 1) / LTC_LUT_SIZE;

/** `0.5 / LUT_SIZE` — the LTC lookup's half-texel bias. */
const LTC_LUT_BIAS = 0.5 / LTC_LUT_SIZE;

/**
 * `LTC_Uv` — the lookup coordinate into r187's 64×64 LTC table, from the
 * surface roughness and the cosine between the shading normal and the view.
 *
 * The table is parameterized by `sqrt(alpha)` and `sqrt(1 - cos theta)`, so the
 * second lane is a square root and not the raw `1 - dot(N, V)`. Both lanes are
 * then scaled by `(64 - 1) / 64` and biased by `0.5 / 64` to land on texel
 * centres.
 */
export function shaderLtcUv(
  b: ShaderGraphBuilder,
  inputs: {
    readonly N: ShaderOperand;
    readonly V: ShaderOperand;
    readonly roughness: ShaderOperand;
  },
): ShaderExpression {
  const dotNV = b.expression(inputs.N).dot(inputs.V).saturate();
  return b
    .vec2(b.expression(inputs.roughness), b.unary("sqrt", dotNV.oneMinus()))
    .multiply(LTC_LUT_SCALE)
    .add(LTC_LUT_BIAS);
}

/**
 * `LTC_EdgeVectorFormFactor` — the rational-polynomial approximation to
 * `theta / sin(theta) / 2 pi` along one rectangle edge, returned already
 * scaled by the edge's cross product.
 */
function edgeVectorFormFactor(
  b: ShaderGraphBuilder,
  v1: ShaderExpression,
  v2: ShaderExpression,
): ShaderExpression {
  const x = v1.dot(v2);
  const y = x.abs();
  // `((0.0145206 y + 0.4965155) y + 0.8543985) / ((y + 4.1616724) y + 3.417594)`.
  const v = y
    .multiply(0.0145206)
    .add(0.4965155)
    .multiply(y)
    .add(0.8543985)
    .divide(y.add(4.1616724).multiply(y).add(3.417594));
  // Behind the edge (negative `x`) the half-angle form `0.5 / sqrt(1 - x²)`
  // replaces `v`, with r187's `1e-7` floor under the subtraction.
  const behind = x
    .multiply(x)
    .oneMinus()
    .max(1e-7)
    .inverseSqrt()
    .multiply(0.5)
    .subtract(v);
  return v1.cross(v2).multiply(x.compare(">", 0).choose(v, behind));
}

/**
 * `LTC_ClippedSphereFormFactor` — the horizon-clipped rectangle form factor
 * from the accumulated edge vectors.
 */
function clippedSphereFormFactor(f: ShaderExpression): ShaderExpression {
  const length = f.length();
  return length
    .multiply(length)
    .add(f.swizzle("z"))
    .divide(length.add(1))
    .max(0);
}

/** Sums the four edge form factors of the closed rectangle `c0 → c1 → c2 → c3`. */
function rectangleFormFactor(
  b: ShaderGraphBuilder,
  c: readonly ShaderExpression[],
): ShaderExpression {
  let total = edgeVectorFormFactor(b, c[0], c[1]);
  for (let i = 1; i < 4; i++)
    total = total.add(edgeVectorFormFactor(b, c[i], c[(i + 1) % 4]));
  return total;
}

/**
 * The back-face gate both evaluate helpers share: r187 assumes the rectangle's
 * vertices wind counter-clockwise, so a shading point behind the light plane
 * (`lightNormal · (P - p0) < 0`) returns zero.
 */
function lightPlaneGate(
  b: ShaderGraphBuilder,
  corners: readonly ShaderExpression[],
  point: ShaderExpression,
): ShaderExpression {
  const lightNormal = corners[1]
    .subtract(corners[0])
    .cross(corners[3].subtract(corners[0]));
  return lightNormal.dot(point.subtract(corners[0])).compare(">=", 0);
}

/**
 * `LTC_Evaluate` — the form factor of a rectangular area light at `P`, with
 * the linearly transformed cosine applied to the clipped sphere.
 *
 * Argument order is r187's: `N`, `V`, `P`, `mInv`, then the four corners. The
 * rectangle must wind counter-clockwise when seen from the lit side; a shading
 * point behind it returns the zero vector.
 *
 * `mInv` is a 3×3 matrix — a `Matrix3`, nine column-major numbers, or a mat3
 * expression such as {@link shaderMat3}'s output.
 */
export function shaderLtcEvaluate(
  b: ShaderGraphBuilder,
  inputs: {
    readonly N: ShaderOperand;
    readonly V: ShaderOperand;
    readonly P: ShaderOperand;
    readonly mInv: ShaderOperand | Matrix3;
    readonly p0: ShaderOperand;
    readonly p1: ShaderOperand;
    readonly p2: ShaderOperand;
    readonly p3: ShaderOperand;
  },
): ShaderExpression {
  const N = b.expression(inputs.N),
    V = b.expression(inputs.V),
    P = b.expression(inputs.P);
  const corners = [
    b.expression(inputs.p0),
    b.expression(inputs.p1),
    b.expression(inputs.p2),
    b.expression(inputs.p3),
  ];
  // Orthonormal basis around N, then the transform `mInv · [T1 T2 N]ᵀ`.
  const t1 = V.subtract(N.multiply(V.dot(N))).normalize();
  const t2 = N.cross(t1).negate();
  const transform = shaderMat3(b, inputs.mInv).multiply(
    b.matrixFromColumns(t1, t2, N).transpose(),
  );
  const coords = corners.map((corner) =>
    transform.multiply(corner.subtract(P)).normalize(),
  );
  // Not `abs()` here, unlike the volume helper: r187 clips the signed vector.
  const value = clippedSphereFormFactor(rectangleFormFactor(b, coords));
  return b.vec3(value, value, value).multiply(lightPlaneGate(b, corners, P));
}

/**
 * `LTC_Evaluate_Volume` — the volumetric form factor of the same rectangle,
 * the one r187's volumetric lighting model consumes.
 *
 * There is no `N`, `V` or `mInv`: the corners are projected straight onto the
 * unit sphere around `P`. The accumulated edge vector is absolute-valued
 * before the horizon clip, which is what separates this helper from
 * {@link shaderLtcEvaluate} on identical geometry.
 */
export function shaderLtcEvaluateVolume(
  b: ShaderGraphBuilder,
  inputs: {
    readonly P: ShaderOperand;
    readonly p0: ShaderOperand;
    readonly p1: ShaderOperand;
    readonly p2: ShaderOperand;
    readonly p3: ShaderOperand;
  },
): ShaderExpression {
  const P = b.expression(inputs.P);
  const corners = [
    b.expression(inputs.p0),
    b.expression(inputs.p1),
    b.expression(inputs.p2),
    b.expression(inputs.p3),
  ];
  const coords = corners.map((corner) => corner.subtract(P).normalize());
  const value = clippedSphereFormFactor(rectangleFormFactor(b, coords).abs());
  return b.vec3(value, value, value).multiply(lightPlaneGate(b, corners, P));
}

import { rationalCurveDerivatives } from "@fourjs/motion";
import { Vector3, Vector4 } from "../../math.js";
import {
  type Row,
  type Net,
  type Grid,
  accumulate,
  basis,
  derivativeCount,
  checkResult,
  checkDimension,
} from "./nurbs-support.js";

/** Index of the active knot interval, selecting its right side at an interior knot. */
export function findSpan(p: number, u: number, knots: readonly number[]) {
  return basis(p, knots, u).span;
}

/** Basis weights in order from control index span minus degree through span. */
export function calcBasisFunctions(
  span: number,
  u: number,
  p: number,
  knots: readonly number[],
) {
  return Array.from(basis(p, knots, u, 0, span).weights);
}

/** Basis rows from the value through the requested derivative, in knot units. */
export function calcBasisFunctionDerivatives(
  span: number,
  u: number,
  p: number,
  order: number,
  knots: readonly number[],
) {
  return Array.from({ length: derivativeCount(order) }, (_, k) =>
    Array.from(basis(p, knots, u, k, span).weights),
  );
}

/** Binomial coefficient for a nonnegative integer pair. */
export function calcKoverI(k: number, i: number) {
  if (
    !Number.isSafeInteger(k) ||
    !Number.isSafeInteger(i) ||
    k < 0 ||
    i < 0 ||
    i > k
  )
    throw new RangeError("Expected integers with 0 ≤ i ≤ k.");
  let value = 1;
  for (let j = 1; j <= Math.min(i, k - i); j++) {
    value = (value * (k - j + 1)) / j;
    if (!Number.isFinite(value))
      throw new RangeError("Binomial coefficient overflow.");
  }
  return value;
}

function weightedPoint(
  p: number,
  knots: readonly number[],
  points: Row,
  u: number,
  order: number,
) {
  const { first, count, weights } = basis(p, knots, u, order);
  checkDimension(points, count);
  const sum = new Vector4(0, 0, 0, 0);
  for (let i = 0; i < weights.length; i++)
    accumulate(sum, points[first + i], weights[i]);
  return checkResult(sum);
}

/** Evaluate the homogeneous point before dividing by its weight. */
export function calcBSplinePoint(
  p: number,
  knots: readonly number[],
  points: Row,
  u: number,
) {
  return weightedPoint(p, knots, points, u, 0);
}

/** Evaluate homogeneous derivatives, including the point as element zero. */
export function calcBSplineDerivatives(
  p: number,
  knots: readonly number[],
  points: Row,
  u: number,
  order: number,
) {
  return Array.from({ length: derivativeCount(order) }, (_, k) =>
    weightedPoint(p, knots, points, u, k),
  );
}

/** Project weighted derivative rows to Cartesian coordinates. */
export function calcRationalCurveDerivatives(weighted: readonly Vector4[]) {
  if (weighted.length) derivativeCount(weighted.length - 1);
  return rationalCurveDerivatives(weighted).map(
    (v) => new Vector3(v.x, v.y, v.z),
  );
}

/** Evaluate the rational point and derivatives in original knot units. */
export function calcNURBSDerivatives(
  p: number,
  knots: readonly number[],
  points: Row,
  u: number,
  order: number,
) {
  return calcRationalCurveDerivatives(
    calcBSplineDerivatives(p, knots, points, u, order),
  );
}

function project(sum: Vector4, target: Vector3) {
  checkResult(sum);
  if (!sum.w) throw new RangeError("Cannot project a zero NURBS weight.");
  return target.set(sum.x / sum.w, sum.y / sum.w, sum.z / sum.w);
}

/** Evaluate a tensor product in knot coordinates with V varying fastest. */
export function calcSurfacePoint(
  p: number,
  q: number,
  uk: readonly number[],
  vk: readonly number[],
  points: Net,
  u: number,
  v: number,
  target = new Vector3(),
) {
  const a = basis(p, uk, u),
    b = basis(q, vk, v);
  checkDimension(points, a.count);
  const sum = new Vector4(0, 0, 0, 0);
  for (let i = 0; i <= p; i++) {
    const row = points[a.first + i];
    checkDimension(row, b.count);
    for (let j = 0; j <= q; j++)
      accumulate(sum, row[b.first + j], a.weights[i] * b.weights[j]);
  }
  return project(sum, target);
}

/** Evaluate the local support of a volume in knot coordinates with W varying fastest. */
export function calcVolumePoint(
  p: number,
  q: number,
  r: number,
  uk: readonly number[],
  vk: readonly number[],
  wk: readonly number[],
  points: Grid,
  u: number,
  v: number,
  w: number,
  target = new Vector3(),
) {
  const a = basis(p, uk, u),
    b = basis(q, vk, v),
    c = basis(r, wk, w);
  checkDimension(points, a.count);
  const sum = new Vector4(0, 0, 0, 0);
  for (let i = 0; i <= p; i++) {
    const net = points[a.first + i];
    checkDimension(net, b.count);
    for (let j = 0; j <= q; j++) {
      const row = net[b.first + j];
      checkDimension(row, c.count);
      const uv = a.weights[i] * b.weights[j];
      for (let k = 0; k <= r; k++)
        accumulate(sum, row[c.first + k], uv * c.weights[k]);
    }
  }
  return project(sum, target);
}

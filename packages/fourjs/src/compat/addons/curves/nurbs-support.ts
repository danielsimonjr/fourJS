import { sampleNurbsBasisAtKnot } from "@fourjs/motion";
import { Vector4 } from "../../math.js";

/** Cartesian coordinates with an optional rational weight. */
export type Control = { x: number; y: number; z?: number; w?: number };
/** Ordered controls along one axis. */
export type Row = readonly Control[];
/** Rectangular control rows with the second axis varying fastest. */
export type Net = readonly Row[];
/** Rectangular lattice of control nets. */
export type Grid = readonly Net[];

/** Copy a control and supply absent height and weight. */
export function controlVector({ x, y, z = 0, w = 1 }: Control) {
  if (![x, y, z, w].every(Number.isFinite))
    throw new RangeError("Expected finite NURBS coordinates and weight.");
  return new Vector4(x, y, z, w);
}
/** Bound the local basis before forming a derivative table. */
export function axisCount(p: number, knots: readonly number[]) {
  if (!Number.isSafeInteger(p) || p < 0 || p > 64)
    throw new RangeError("Expected a NURBS degree from 0 to 64.");
  return knots.length - p - 1;
}
/** Include the function value in the requested derivative rows. */
export function derivativeCount(order: number) {
  if (!Number.isSafeInteger(order) || order < 0 || order > 64)
    throw new RangeError("Expected derivative order from 0 to 64.");
  return order + 1;
}
/** Map a normalized coordinate to a selected knot interval. */
export function knotParameter(
  knots: readonly number[],
  t: number,
  first = 0,
  last = knots.length - 1,
) {
  if (
    !Number.isInteger(first) ||
    !Number.isInteger(last) ||
    !(knots[first] < knots[last])
  )
    throw new RangeError("Expected an increasing NURBS knot interval.");
  return t === 1
    ? knots[last]
    : knots[first] + t * (knots[last] - knots[first]);
}

/** Identify the controls contributing to a single basis sample. */
export function basis(
  p: number,
  knots: readonly number[],
  u: number,
  order = 0,
  span?: number,
) {
  const count = axisCount(p, knots);
  const sample = sampleNurbsBasisAtKnot({ degree: p, knots }, u, order, span);
  return { ...sample, first: sample.span - p, count };
}

/** Check a control row against its knot vector. */
export function checkDimension(row: readonly unknown[], count: number) {
  if (row.length !== count)
    throw new RangeError("Control count does not match NURBS knot vector.");
}

/** Add a single weighted control to a homogeneous point. */
export function accumulate(
  sum: Vector4,
  { x, y, z = 0, w = 1 }: Control,
  coefficient: number,
) {
  const weight = w * coefficient;
  sum.x += x * weight;
  sum.y += y * weight;
  sum.z += z * weight;
  sum.w += weight;
}
/** Check accumulated components before projection. */
export function checkResult(value: Vector4) {
  if (![value.x, value.y, value.z, value.w].every(Number.isFinite))
    throw new RangeError("Expected finite weighted NURBS coordinates.");
  return value;
}

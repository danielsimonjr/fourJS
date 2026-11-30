import { Vector3, Vector4 } from "@fourjs/math";
import type { Trajectory } from "./trajectories.js";

/** Nonuniform rational B-spline control points use Euclidean coordinates and an optional weight. */
export interface NurbsTrajectoryOptions {
  readonly degree: number;
  readonly knots: readonly number[];
  readonly points: readonly { x: number; y: number; z?: number; w?: number }[];
  readonly duration: number;
  /** Optional knot indices delimiting the portion traversed over the duration. */
  readonly knotRange?: readonly [number, number];
}

/** Degree and nondecreasing knot vector for one parameter of a rational spline. */
export interface NurbsAxis {
  readonly degree: number;
  readonly knots: readonly number[];
}

function packPoints(points: NurbsTrajectoryOptions["points"]): Float64Array {
  const packed = new Float64Array(points.length * 4);
  points.forEach(({ x, y, z = 0, w = 1 }, i) => {
    const coords = [x * w, y * w, z * w, w];
    if (!coords.every(Number.isFinite))
      throw new RangeError(
        "NURBS control coordinates and weights must be finite.",
      );
    packed.set(coords, 4 * i);
  });
  return packed;
}

function validateAxis(
  degree: number,
  knots: readonly number[],
  count: number,
): void {
  if (!Number.isSafeInteger(degree) || degree < 0 || degree >= count)
    throw new RangeError(
      "NURBS degree must be nonnegative and smaller than the control point count.",
    );
  if (
    knots.length !== count + degree + 1 ||
    knots.some((v, i) => !Number.isFinite(v) || (i > 0 && v < knots[i - 1])) ||
    knots[degree] >= knots[count]
  )
    throw new RangeError(
      "NURBS needs a nondecreasing knot vector with a nonempty parameter interval.",
    );
}

function findSpan(
  p: number,
  knots: readonly number[],
  count: number,
  u: number,
): number {
  let low = p,
    high = count;
  const lookup = Math.max(knots[p], u);
  while (high - low > 1) {
    const mid = Math.floor((low + high) / 2);
    if (knots[mid] <= lookup) low = mid;
    else high = mid;
  }
  while (low > p && knots[low] === knots[low + 1]) low--;
  return low;
}

function projectWeightedDerivatives(
  work: Float64Array,
  base: number,
  order: number,
  degree: number,
): void {
  const weight = work[base + 3];
  if (!Number.isFinite(weight) || weight === 0)
    throw new RangeError(
      "NURBS homogeneous weight is undefined at the sample time.",
    );
  // Recover Cartesian derivatives in ascending order from (weight * position)^(n).
  for (let n = 0; n <= order; n++) {
    const dst = base + 4 * n;
    let binomial = 1;
    for (let j = 1; j <= Math.min(n, degree); j++) {
      binomial *= (n - j + 1) / j;
      const coefficient = binomial * work[base + 4 * j + 3];
      for (let k = 0; k < 3; k++)
        work[dst + k] -= coefficient * work[dst - 4 * j + k];
    }
    for (let k = 0; k < 3; k++) work[dst + k] /= weight;
  }
}

/** Converts successive derivatives of (xw, yw, zw, w) to Cartesian position and derivatives. */
export function rationalCurveDerivatives(
  weighted: readonly Readonly<Pick<Vector4, "x" | "y" | "z" | "w">>[],
): Vector3[] {
  if (weighted.length === 0) return [];
  const work = new Float64Array(4 * weighted.length);
  weighted.forEach(({ x, y, z, w }, i) => work.set([x, y, z, w], 4 * i));
  const order = weighted.length - 1;
  projectWeightedDerivatives(work, 0, order, order);
  return weighted.map(
    (_, i) => new Vector3(work[4 * i], work[4 * i + 1], work[4 * i + 2]),
  );
}

/** Evaluates a spatial NURBS curve and its analytic time derivatives. */
export class NurbsTrajectory implements Trajectory {
  readonly duration: number;
  readonly #degree: number;
  readonly #knots: readonly number[];
  readonly #points: Float64Array;
  #work: Float64Array;
  readonly #rate: number;
  readonly #controlPoints: NurbsTrajectoryOptions["points"];
  readonly #knotRange: readonly [number, number];
  readonly #start: number;
  readonly #end: number;

  constructor({
    degree,
    knots,
    points,
    duration,
    knotRange,
  }: NurbsTrajectoryOptions) {
    validateAxis(degree, knots, points.length);
    if (!(Number.isFinite(duration) && duration > 0))
      throw new RangeError("NURBS duration must be positive and finite.");
    this.duration = duration;
    this.#degree = degree;
    this.#knots = knots.slice();
    const [start, end] = knotRange ?? [degree, points.length];
    if (
      !Number.isInteger(start) ||
      !Number.isInteger(end) ||
      start < 0 ||
      end >= knots.length ||
      !(knots[start] < knots[end])
    )
      throw new RangeError(
        "NURBS knot range must select two increasing knot values.",
      );
    this.#knotRange = [start, end];
    this.#controlPoints = points.map(({ x, y, z = 0, w = 1 }) => ({
      x,
      y,
      z,
      w,
    }));
    this.#start = knots[start];
    this.#end = knots[end];
    this.#rate = (this.#end - this.#start) / duration;
    this.#points = packPoints(points);
    this.#work = new Float64Array(12 * (degree + 1));
  }

  /** Produces independent constructor data suitable for JSON serialization. */
  toJSON(): NurbsTrajectoryOptions {
    return {
      degree: this.#degree,
      duration: this.duration,
      knots: this.#knots.slice(),
      knotRange: [...this.#knotRange],
      points: this.#controlPoints.map((point) => ({ ...point })),
    };
  }

  /** Copies the curve, including control coordinates whose weight is zero. */
  clone(): NurbsTrajectory {
    return new NurbsTrajectory(this.toJSON());
  }

  samplePosition(time: number, out = new Vector3()): Vector3 {
    return this.#evaluate(time, 0, out);
  }
  sampleVelocity(time: number, out = new Vector3()): Vector3 {
    return this.#evaluate(time, 1, out);
  }
  sampleAcceleration(time: number, out = new Vector3()): Vector3 {
    return this.#evaluate(time, 2, out);
  }

  /** Samples the specified time derivative. Order zero returns position, and higher orders use seconds as the time unit. */
  sampleDerivative(time: number, order: number, out = new Vector3()): Vector3 {
    return this.#evaluate(time, order, out);
  }

  /** Samples weighted coordinates (xw, yw, zw, w) or their time derivative before perspective division. */
  sampleHomogeneous(time: number, order = 0, out = new Vector4()): Vector4 {
    const base = this.#evaluateWeighted(time, order) + 4 * order;
    const work = this.#work;
    return out.set(work[base], work[base + 1], work[base + 2], work[base + 3]);
  }

  #evaluateWeighted(time: number, order: number): number {
    if (!Number.isSafeInteger(order) || order < 0)
      throw new RangeError(
        "NURBS derivative order must be a nonnegative integer.",
      );
    const p = this.#degree,
      knots = this.#knots;
    const stride = 4 * (order + 1);
    const length = stride * (p + 1);
    if (length > this.#work.length) this.#work = new Float64Array(length);
    const work = this.#work;
    const count = this.#points.length / 4;
    const u =
      time === this.duration ? this.#end : this.#start + time * this.#rate;
    // Choose the right-hand span at interior knots and extrapolate the end spans.
    const low = findSpan(p, knots, count, u);
    for (let j = 0; j <= p; j++) {
      const src = 4 * (low - p + j),
        dst = stride * j;
      for (let k = 0; k < 4; k++) work[dst + k] = this.#points[src + k];
      work.fill(0, dst + 4, dst + stride);
    }
    // Differentiate each affine blend in de Boor's recurrence before overwriting its inputs.
    for (let level = 1; level <= p; level++) {
      for (let j = p; j >= level; j--) {
        const i = low - p + j,
          width = knots[i + p - level + 1] - knots[i];
        const alpha = (u - knots[i]) / width,
          slope = this.#rate / width;
        for (let k = 0; k < 4; k++) {
          const b = stride * j + k,
            a = b - stride;
          for (
            let derivative = Math.min(order, level);
            derivative >= 0;
            derivative--
          ) {
            const d = 4 * derivative;
            work[b + d] =
              (1 - alpha) * work[a + d] +
              alpha * work[b + d] +
              (derivative
                ? derivative * slope * (work[b + d - 4] - work[a + d - 4])
                : 0);
          }
        }
      }
    }
    return stride * p;
  }

  #evaluate(time: number, order: number, out: Vector3): Vector3 {
    const base = this.#evaluateWeighted(time, order);
    const work = this.#work;
    projectWeightedDerivatives(work, base, order, this.#degree);
    const offset = base + 4 * order;
    return out.set(work[offset], work[offset + 1], work[offset + 2]);
  }
}

/** Scratch storage for the nonzero basis coefficients of one tensor-product axis. */
class BasisAxis {
  readonly degree: number;
  readonly knots: readonly number[];
  readonly count: number;
  readonly values: Float64Array;
  readonly left: Float64Array;
  readonly right: Float64Array;

  constructor({ degree, knots }: NurbsAxis) {
    this.count = knots.length - degree - 1;
    validateAxis(degree, knots, this.count);
    this.degree = degree;
    this.knots = knots.slice();
    this.values = new Float64Array(degree + 1);
    this.left = new Float64Array(degree + 1);
    this.right = new Float64Array(degree + 1);
  }

  /** Computes the basis at a normalized parameter and returns its first control index. */
  evaluate(parameter: number, lowerDegrees?: Float64Array[]): number {
    const { knots, degree, count, values, left, right } = this;
    const u =
      parameter === 1
        ? knots[count]
        : knots[degree] + parameter * (knots[count] - knots[degree]);
    const span = findSpan(degree, knots, count, u);
    values[0] = 1;
    for (let j = 1; j <= degree; j++) {
      lowerDegrees?.push(values.slice(0, j));
      left[j] = u - knots[span + 1 - j];
      right[j] = knots[span + j] - u;
      let saved = 0;
      for (let r = 0; r < j; r++) {
        const factor =
          values[r] / (knots[span + r + 1] - knots[span + r + 1 - j]);
        values[r] = saved + right[r + 1] * factor;
        saved = left[j - r] * factor;
      }
      values[j] = saved;
    }
    return span - degree;
  }
}

/** Returns the active knot span and its nonzero B-spline basis weights at a normalized parameter.
 * Weight j applies to control point span - degree + j. A positive derivative order returns
 * derivatives with respect to the normalized parameter. Results own their weight storage.
 */
export function sampleNurbsBasis(
  axis: NurbsAxis,
  parameter: number,
  derivativeOrder = 0,
): { span: number; weights: Float64Array } {
  if (!Number.isFinite(parameter))
    throw new RangeError("NURBS parameter must be finite.");
  const basis = new BasisAxis(axis);
  if (!Number.isSafeInteger(derivativeOrder) || derivativeOrder < 0)
    throw new RangeError(
      "NURBS basis derivative order must be a nonnegative integer.",
    );
  const { degree, knots, values } = basis;
  const rows: Float64Array[] = [];
  const differentiating = derivativeOrder > 0 && derivativeOrder <= degree;
  const span =
    basis.evaluate(parameter, differentiating ? rows : undefined) + degree;
  if (derivativeOrder > degree) values.fill(0);
  if (differentiating) {
    rows.push(values);
    const rate = knots[basis.count] - knots[degree];
    // Each derivative is the scaled difference of two lower-degree basis functions.
    // Descend through degree so the previous derivative row remains available.
    for (let order = 1; order <= derivativeOrder; order++) {
      for (let q = degree; q >= order; q--) {
        const lower = rows[q - 1];
        for (let j = 0; j <= q; j++) {
          const i = span - q + j;
          const left = j > 0 ? lower[j - 1] / (knots[i + q] - knots[i]) : 0;
          const right =
            j < q ? lower[j] / (knots[i + q + 1] - knots[i + 1]) : 0;
          rows[q][j] = rate * q * (left - right);
        }
      }
    }
  }
  return { span, weights: values };
}

/** Rational tensor-product surface or volume, with the last axis varying fastest in the control lattice. */
export class NurbsLattice {
  readonly #u: BasisAxis;
  readonly #v: BasisAxis;
  readonly #w?: BasisAxis;
  readonly #points: Float64Array;

  constructor(
    axes:
      | readonly [NurbsAxis, NurbsAxis]
      | readonly [NurbsAxis, NurbsAxis, NurbsAxis],
    points: NurbsTrajectoryOptions["points"],
  ) {
    this.#u = new BasisAxis(axes[0]);
    this.#v = new BasisAxis(axes[1]);
    if (axes[2]) this.#w = new BasisAxis(axes[2]);
    if (points.length !== this.#u.count * this.#v.count * (this.#w?.count ?? 1))
      throw new RangeError(
        "NURBS lattice shape must match its control point count.",
      );
    this.#points = packPoints(points);
  }

  /** Samples normalized U/V or U/V/W coordinates. Supply an output vector to reuse storage. */
  getPoint(
    parameters: readonly [number, number] | readonly [number, number, number],
    out = new Vector3(),
  ): Vector3 {
    const u = this.#u,
      v = this.#v,
      w = this.#w;
    if (parameters.length !== (w ? 3 : 2))
      throw new RangeError(
        "NURBS sampling coordinates must match lattice dimensions.",
      );
    const a = u.evaluate(parameters[0]),
      b = v.evaluate(parameters[1]),
      c = w?.evaluate(parameters[2] ?? 0) ?? 0;
    let x = 0,
      y = 0,
      z = 0,
      weight = 0;
    for (let i = 0; i <= u.degree; i++) {
      for (let j = 0; j <= v.degree; j++) {
        const uv = u.values[i] * v.values[j];
        const base = ((a + i) * v.count + b + j) * (w?.count ?? 1) + c;
        for (let k = 0; k <= (w?.degree ?? 0); k++) {
          const coeff = uv * (w?.values[k] ?? 1);
          const offset = 4 * (base + k);
          x += coeff * this.#points[offset];
          y += coeff * this.#points[offset + 1];
          z += coeff * this.#points[offset + 2];
          weight += coeff * this.#points[offset + 3];
        }
      }
    }
    if (!Number.isFinite(weight) || weight === 0)
      throw new RangeError(
        "NURBS homogeneous weight is undefined at the sample coordinates.",
      );
    return out.set(x / weight, y / weight, z / weight);
  }
}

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
  knots: ArrayLike<number>,
  count: number,
  u: number,
): number {
  let low = p,
    high = count;
  const kp = knots[p];
  const lookup = u > kp ? u : kp;
  while (high - low > 1) {
    const mid = (low + high) >>> 1;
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
  readonly #knots: Float64Array;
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
    this.#knots = Float64Array.from(knots);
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
      knots: Array.from(this.#knots),
      knotRange: [...this.#knotRange],
      points: this.#controlPoints.map((point) => ({ ...point })),
    };
  }

  /** Copies the curve, including control coordinates whose weight is zero. */
  clone(): NurbsTrajectory {
    return new NurbsTrajectory(this.toJSON());
  }

  samplePosition(time: number, out = new Vector3()): Vector3 {
    return this.#evaluatePosition(time, out);
  }
  sampleVelocity(time: number, out = new Vector3()): Vector3 {
    return this.#evaluate(time, 1, out);
  }
  sampleAcceleration(time: number, out = new Vector3()): Vector3 {
    return this.#evaluate(time, 2, out);
  }

  /** Samples the specified time derivative. Order zero returns position, and higher orders use seconds as the time unit. */
  sampleDerivative(time: number, order: number, out = new Vector3()): Vector3 {
    if (order === 0) return this.#evaluatePosition(time, out);
    return this.#evaluate(time, order, out);
  }

  /** Samples weighted coordinates (xw, yw, zw, w) or their time derivative before perspective division. */
  sampleHomogeneous(time: number, order = 0, out = new Vector4()): Vector4 {
    const base = this.#evaluateWeighted(time, order) + 4 * order;
    const work = this.#work;
    return out.set(work[base], work[base + 1], work[base + 2], work[base + 3]);
  }

  #evaluatePosition(time: number, out: Vector3): Vector3 {
    const p = this.#degree;
    const knots = this.#knots;
    const points = this.#points;
    const work = this.#work;
    const count = points.length >>> 2;
    const u =
      time === this.duration ? this.#end : this.#start + time * this.#rate;
    const low = findSpan(p, knots, count, u);
    const startIdx = (low - p) << 2;
    const copyLen = (p + 1) << 2;
    for (let i = 0; i < copyLen; i += 4) {
      const s = startIdx + i;
      work[i] = points[s];
      work[i + 1] = points[s + 1];
      work[i + 2] = points[s + 2];
      work[i + 3] = points[s + 3];
    }
    for (let level = 1; level <= p; level += 1) {
      const spanOffset = p - level + 1;
      for (let j = p; j >= level; j -= 1) {
        const i = low - p + j;
        const ki = knots[i];
        const alpha = (u - ki) / (knots[i + spanOffset] - ki);
        const oneMinusAlpha = 1 - alpha;
        const b = j << 2;
        const a = b - 4;
        work[b] = oneMinusAlpha * work[a] + alpha * work[b];
        work[b + 1] = oneMinusAlpha * work[a + 1] + alpha * work[b + 1];
        work[b + 2] = oneMinusAlpha * work[a + 2] + alpha * work[b + 2];
        work[b + 3] = oneMinusAlpha * work[a + 3] + alpha * work[b + 3];
      }
    }
    const base = p << 2;
    const weight = work[base + 3];
    if (!Number.isFinite(weight) || weight === 0)
      throw new RangeError(
        "NURBS homogeneous weight is undefined at the sample time.",
      );
    return out.set(
      work[base] / weight,
      work[base + 1] / weight,
      work[base + 2] / weight,
    );
  }

  #evaluateWeighted(time: number, order: number): number {
    if (!Number.isSafeInteger(order) || order < 0)
      throw new RangeError(
        "NURBS derivative order must be a nonnegative integer.",
      );
    const p = this.#degree,
      knots = this.#knots,
      points = this.#points;
    const stride = 4 * (order + 1);
    const length = stride * (p + 1);
    if (length > this.#work.length) this.#work = new Float64Array(length);
    const work = this.#work;
    const count = points.length >>> 2;
    const u =
      time === this.duration ? this.#end : this.#start + time * this.#rate;
    // Choose the right-hand span at interior knots and extrapolate the end spans.
    const low = findSpan(p, knots, count, u);
    for (let j = 0; j <= p; j++) {
      const src = (low - p + j) << 2,
        dst = stride * j;
      work[dst] = points[src];
      work[dst + 1] = points[src + 1];
      work[dst + 2] = points[src + 2];
      work[dst + 3] = points[src + 3];
      if (order > 0) {
        work.fill(0, dst + 4, dst + stride);
      }
    }
    const rate = this.#rate;
    // Differentiate each affine blend in de Boor's recurrence before overwriting its inputs.
    for (let level = 1; level <= p; level++) {
      const maxDeriv = order < level ? order : level;
      const spanOffset = p - level + 1;
      for (let j = p; j >= level; j--) {
        const i = low - p + j;
        const ki = knots[i];
        const invWidth = 1 / (knots[i + spanOffset] - ki);
        const alpha = (u - ki) * invWidth;
        const oneMinusAlpha = 1 - alpha;
        const slope = rate * invWidth;
        const bBase = stride * j;
        const aBase = bBase - stride;
        for (let derivative = maxDeriv; derivative > 0; derivative--) {
          const d = derivative << 2;
          const ds = derivative * slope;
          const b0 = bBase + d;
          const a0 = aBase + d;
          work[b0] =
            oneMinusAlpha * work[a0] +
            alpha * work[b0] +
            ds * (work[b0 - 4] - work[a0 - 4]);
          work[b0 + 1] =
            oneMinusAlpha * work[a0 + 1] +
            alpha * work[b0 + 1] +
            ds * (work[b0 - 3] - work[a0 - 3]);
          work[b0 + 2] =
            oneMinusAlpha * work[a0 + 2] +
            alpha * work[b0 + 2] +
            ds * (work[b0 - 2] - work[a0 - 2]);
          work[b0 + 3] =
            oneMinusAlpha * work[a0 + 3] +
            alpha * work[b0 + 3] +
            ds * (work[b0 - 1] - work[a0 - 1]);
        }
        work[bBase] = oneMinusAlpha * work[aBase] + alpha * work[bBase];
        work[bBase + 1] =
          oneMinusAlpha * work[aBase + 1] + alpha * work[bBase + 1];
        work[bBase + 2] =
          oneMinusAlpha * work[aBase + 2] + alpha * work[bBase + 2];
        work[bBase + 3] =
          oneMinusAlpha * work[aBase + 3] + alpha * work[bBase + 3];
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
    const { knots, degree, count } = this;
    const u =
      parameter === 1
        ? knots[count]
        : knots[degree] + parameter * (knots[count] - knots[degree]);
    return this.atKnot(u, lowerDegrees);
  }

  atKnot(u: number, lowerDegrees?: Float64Array[], selected?: number): number {
    const { knots, degree, count, values, left, right } = this;
    const span = selected ?? findSpan(degree, knots, count, u);
    if (
      selected !== undefined &&
      (!Number.isInteger(span) ||
        span < degree ||
        span >= count ||
        knots[span] >= knots[span + 1])
    )
      throw new RangeError("Expected a nonempty knot span.");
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
  return evaluateBasis(axis, parameter, derivativeOrder, true);
}

/** Evaluate a B-spline basis and its derivatives in original knot units.
 * Pass a specific nonempty span to select a one-sided derivative at a knot. */
export function sampleNurbsBasisAtKnot(
  axis: NurbsAxis,
  parameter: number,
  derivativeOrder = 0,
  span?: number,
): { span: number; weights: Float64Array } {
  return evaluateBasis(axis, parameter, derivativeOrder, false, span);
}

function evaluateBasis(
  axis: NurbsAxis,
  parameter: number,
  derivativeOrder: number,
  normalized: boolean,
  selected?: number,
) {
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
  const levels = differentiating ? rows : undefined;
  const span =
    degree +
    (normalized
      ? basis.evaluate(parameter, levels)
      : basis.atKnot(parameter, levels, selected));
  if (derivativeOrder > degree) values.fill(0);
  if (differentiating) {
    rows.push(values);
    const rate = normalized ? knots[basis.count] - knots[degree] : 1;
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

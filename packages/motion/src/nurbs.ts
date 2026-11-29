import { Vector3 } from "@fourjs/math";
import type { Trajectory } from "./trajectories.js";

/** Nonuniform rational B-spline control points use Euclidean coordinates and an optional weight. */
export interface NurbsTrajectoryOptions {
  readonly degree: number;
  readonly knots: readonly number[];
  readonly points: readonly { x: number; y: number; z: number; w?: number }[];
  readonly duration: number;
}

/** Evaluates a spatial NURBS curve and its analytic first two time derivatives. */
export class NurbsTrajectory implements Trajectory {
  readonly duration: number;
  readonly #degree: number;
  readonly #knots: readonly number[];
  readonly #points: Float64Array;
  readonly #work: Float64Array;
  readonly #rate: number;

  constructor({ degree, knots, points, duration }: NurbsTrajectoryOptions) {
    if (!Number.isSafeInteger(degree) || degree < 1 || degree >= points.length)
      throw new RangeError(
        "NURBS degree must be positive and smaller than the control point count.",
      );
    if (
      knots.length !== points.length + degree + 1 ||
      knots.some(
        (v, i) => !Number.isFinite(v) || (i > 0 && v < knots[i - 1]),
      ) ||
      knots[degree] >= knots[points.length]
    )
      throw new RangeError(
        "NURBS needs a nondecreasing knot vector with a nonempty parameter interval.",
      );
    if (!(Number.isFinite(duration) && duration > 0))
      throw new RangeError("NURBS duration must be positive and finite.");
    this.duration = duration;
    this.#degree = degree;
    this.#knots = knots.slice();
    this.#rate = (knots[points.length] - knots[degree]) / duration;
    this.#points = new Float64Array(points.length * 4);
    points.forEach(({ x, y, z, w = 1 }, i) => {
      const coords = [x * w, y * w, z * w, w];
      if (!coords.every(Number.isFinite))
        throw new RangeError(
          "NURBS control coordinates and weights must be finite.",
        );
      this.#points.set(coords, 4 * i);
    });
    this.#work = new Float64Array(12 * (degree + 1));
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

  #evaluate(time: number, order: number, out: Vector3): Vector3 {
    const p = this.#degree,
      knots = this.#knots,
      work = this.#work;
    const count = this.#points.length / 4;
    const u =
      time === this.duration ? knots[count] : knots[p] + time * this.#rate;
    // Choose the right-hand span at interior knots and extrapolate the end spans.
    let low = p,
      high = count;
    const lookup = Math.max(knots[p], u);
    while (high - low > 1) {
      const mid = Math.floor((low + high) / 2);
      if (knots[mid] <= lookup) low = mid;
      else high = mid;
    }
    while (low > p && knots[low] === knots[low + 1]) low--;
    for (let j = 0; j <= p; j++) {
      const src = 4 * (low - p + j),
        dst = 12 * j;
      for (let k = 0; k < 4; k++) work[dst + k] = this.#points[src + k];
      work.fill(0, dst + 4, dst + 12);
    }
    // Differentiate each affine blend in de Boor's recurrence before overwriting its inputs.
    for (let level = 1; level <= p; level++) {
      for (let j = p; j >= level; j--) {
        const i = low - p + j,
          width = knots[i + p - level + 1] - knots[i];
        const alpha = (u - knots[i]) / width,
          slope = this.#rate / width;
        for (let k = 0; k < 4; k++) {
          const b = 12 * j + k,
            a = b - 12;
          for (let derivative = order; derivative >= 0; derivative--) {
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
    const base = 12 * p,
      weight = work[base + 3];
    if (!Number.isFinite(weight) || weight === 0)
      throw new RangeError(
        "NURBS homogeneous weight is undefined at the sample time.",
      );
    for (let k = 0; k < 3; k++) {
      const i = base + k;
      work[i] /= weight;
      if (order >= 1)
        work[i + 4] = (work[i + 4] - work[i] * work[base + 7]) / weight;
      if (order === 2)
        work[i + 8] =
          (work[i + 8] -
            2 * work[i + 4] * work[base + 7] -
            work[i] * work[base + 11]) /
          weight;
    }
    const offset = base + 4 * order;
    return out.set(work[offset], work[offset + 1], work[offset + 2]);
  }
}

import { Vector3 } from "@fourjs/math";
import { CubicBezierTrajectory, type Trajectory } from "./trajectories.js";

/** Inputs for a spline with equal travel time between successive waypoints. */
export interface CardinalSplineOptions {
  /** Ordered waypoints. Closed curves wrap to the first waypoint. */
  points: readonly Vector3[];
  /** Duration in seconds across all spans. Defaults to one. */
  duration?: number;
  /** Tangent construction, defaulting to centripetal. */
  mode?: "uniform" | "centripetal" | "chordal";
  /** Tangent strength for uniform splines. Defaults to 0.5. */
  tension?: number;
  /** Forms a continuous loop through the waypoints. */
  closed?: boolean;
}

/** Constructs an equal-span-time trajectory with analytic derivatives.
 * Uniform mode supports cardinal tension; chordal and centripetal modes
 * adjust the tangents to local knot spacing, including coincident waypoints. */
export function cardinalSplineTrajectory(
  options: CardinalSplineOptions,
): Trajectory {
  const {
    points,
    duration = 1,
    closed = false,
    mode = "centripetal",
    tension = 0.5,
  } = options;
  const count = points.length;
  if (
    count < 2 ||
    !Number.isFinite(duration) ||
    duration <= 0 ||
    !Number.isFinite(tension)
  )
    throw new RangeError(
      "A spline needs two or more points, finite tension and positive finite duration.",
    );
  for (const p of points)
    if (![p.x, p.y, p.z].every(Number.isFinite))
      throw new RangeError("Spline waypoints must be finite.");
  const sections: CubicBezierTrajectory[] = [];
  const uniform = mode === "uniform",
    exponent = mode === "chordal" ? 1 : 0.5;
  const spanDuration = duration / (closed ? count : count - 1);
  const at = (i: number) => points[(i + count) % count];
  function tangent(
    prev: Vector3,
    center: Vector3,
    next: Vector3,
    a: number,
    b: number,
    span: number,
  ) {
    if (uniform) return next.clone().sub(prev).scale(tension);
    return center
      .clone()
      .sub(prev)
      .scale(1 / a)
      .sub(
        next
          .clone()
          .sub(prev)
          .scale(1 / (a + b)),
      )
      .add(
        next
          .clone()
          .sub(center)
          .scale(1 / b),
      )
      .scale(span);
  }
  for (let i = 0; i < count - (closed ? 0 : 1); i++) {
    const from = at(i),
      to = at(i + 1),
      before = i === 0 && !closed ? from.clone().scale(2).sub(to) : at(i - 1),
      after =
        i === count - 2 && !closed ? to.clone().scale(2).sub(from) : at(i + 2);
    const spacing = (a: Vector3, b: Vector3) => a.distanceTo(b) ** exponent;
    const interval = spacing(from, to),
      b = interval < 1e-4 ? 1 : interval,
      prior = spacing(before, from),
      next = spacing(to, after);
    const t1 = tangent(before, from, to, prior < 1e-4 ? b : prior, b, b),
      t2 = tangent(from, to, after, b, next < 1e-4 ? b : next, b);
    sections.push(
      new CubicBezierTrajectory({
        duration: spanDuration,
        p0: from,
        p1: from.clone().addScaled(t1, 1 / 3),
        p2: to.clone().addScaled(t2, -1 / 3),
        p3: to,
      }),
    );
  }
  function sample(
    time: number,
    method: "samplePosition" | "sampleVelocity" | "sampleAcceleration",
    out?: Vector3,
  ) {
    const index = Math.max(
      0,
      Math.min(sections.length - 1, Math.floor(time / spanDuration)),
    );
    return sections[index][method](time - index * spanDuration, out);
  }
  return {
    duration,
    samplePosition: (t, out) => sample(t, "samplePosition", out),
    sampleVelocity: (t, out) => sample(t, "sampleVelocity", out),
    sampleAcceleration: (t, out) => sample(t, "sampleAcceleration", out),
  };
}

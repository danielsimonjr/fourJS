import type { Vector3 } from "@fourjs/math";
import { ParametricTrajectory } from "./trajectories.js";

const turn = 2 * Math.PI;
function around(out: Vector3, angle: number, radius: number, z: number) {
  return out.set(radius * Math.cos(angle), radius * Math.sin(angle), z);
}
function torus(t: number, out: Vector3, p: number, q: number) {
  const angle = t * turn;
  return around(out, p * angle, 2 + Math.cos(q * angle), Math.sin(q * angle));
}
const paths = {
  granny(t, out) {
    const a = t * turn;
    return out.set(
      -0.22 * Math.cos(a) -
        1.28 * Math.sin(a) -
        0.44 * Math.cos(3 * a) -
        0.78 * Math.sin(3 * a),
      -0.1 * Math.cos(2 * a) -
        0.27 * Math.sin(2 * a) +
        0.38 * Math.cos(4 * a) +
        0.46 * Math.sin(4 * a),
      0.7 * Math.cos(3 * a) - 0.4 * Math.sin(3 * a),
    );
  },
  heart(t, out) {
    const a = t * turn;
    return out.set(
      16 * Math.sin(a) ** 3,
      13 * Math.cos(a) -
        5 * Math.cos(2 * a) -
        2 * Math.cos(3 * a) -
        Math.cos(4 * a),
      0,
    );
  },
  viviani(t, out) {
    const a = t * turn;
    return out.set((1 + Math.cos(2 * a)) / 2, Math.sin(2 * a) / 2, Math.sin(a));
  },
  knot(t, out) {
    const a = t * turn,
      r = 10 + 50 * Math.cos(a);
    return out.set(50 * Math.sin(a), r * Math.cos(a), r * Math.sin(a));
  },
  helix(t, out) {
    return around(out, 5 * t * turn, 30, 150 * t);
  },
  trefoil: (t, out) => torus(t, out, 2, 3),
  torus: (t, out) => torus(t, out, 3, 4),
  cinquefoil: (t, out) => torus(t, out, 2, 5),
  polynomialTrefoil(t, out) {
    const x = 4 * t - 2;
    return out.set(x ** 3 - 3 * x, x ** 4 - 4 * x * x, x ** 5 / 5 - 2 * x);
  },
  polynomialFigureEight(t, out) {
    const x = 8 * t - 4,
      s = x * x;
    return out.set(
      0.4 * x * (s - 7) * (s - 10),
      s * s - 13 * s,
      0.1 * x * (s - 4) * (s - 9) * (s - 12),
    );
  },
  decorated4a(t, out) {
    const a = t * turn;
    return around(
      out,
      2 * a,
      1 + 0.6 * (Math.cos(5 * a) + 0.75 * Math.cos(10 * a)),
      0.35 * Math.sin(5 * a),
    );
  },
  decorated4b(t, out) {
    const a = t * turn;
    return around(
      out,
      2 * a,
      1 + 0.45 * Math.cos(3 * a) + 0.4 * Math.cos(9 * a),
      0.2 * Math.sin(9 * a),
    );
  },
  decorated5a(t, out) {
    const a = t * turn;
    return around(
      out,
      3 * a,
      1 + 0.3 * Math.cos(5 * a) + 0.5 * Math.cos(10 * a),
      0.2 * Math.sin(20 * a),
    );
  },
  decorated5c(t, out) {
    const a = t * turn;
    return around(
      out,
      4 * a,
      1 + 0.5 * (Math.cos(5 * a) + 0.4 * Math.cos(20 * a)),
      0.35 * Math.sin(15 * a),
    );
  },
} satisfies Record<string, (t: number, out: Vector3) => Vector3>;

/** Named mathematical paths available to the native trajectory and path-following APIs. */
export type ClassicTrajectoryName = keyof typeof paths;
const scales: Record<ClassicTrajectoryName, number> = {
  granny: 20,
  heart: 5,
  viviani: 70,
  knot: 1,
  helix: 1,
  trefoil: 10,
  torus: 10,
  cinquefoil: 10,
  polynomialTrefoil: 10,
  polynomialFigureEight: 1,
  decorated4a: 40,
  decorated4b: 40,
  decorated5a: 40,
  decorated5c: 40,
};

/** Sample a classic curve over a duration in seconds. Scale defaults to the reference curve's dimensions. */
export function classicTrajectory(
  name: ClassicTrajectoryName,
  options: { duration?: number; scale?: number } = {},
): ParametricTrajectory {
  if (!Object.hasOwn(paths, name))
    throw new RangeError(`Unknown classic trajectory "${String(name)}".`);
  const duration = options.duration ?? 1,
    scale = options.scale ?? scales[name];
  if (!Number.isFinite(scale))
    throw new RangeError("Curve scale must be finite.");
  const sample = paths[name];
  return new ParametricTrajectory({
    duration,
    position: (time, out) => sample(time / duration, out).multiplyScalar(scale),
  });
}

import { expect, it } from "vitest";
import { CatmullRomCurve3, Vector3 as ThreeVector } from "three";
import { Vector3 } from "@fourjs/math";
import { cardinalSplineTrajectory } from "../src/index.js";

const points = [
  new Vector3(-2, 1, 4),
  new Vector3(0, 2, 6),
  new Vector3(0, 2, 6),
  new Vector3(5, -3, 0),
  new Vector3(7, 4, 2),
];
for (const mode of ["uniform", "centripetal", "chordal"] as const) {
  for (const closed of [false, true]) {
    it(`matches r187 ${mode} positions and derivatives with closed=${closed}`, () => {
      const duration = 3,
        tension = 0.83;
      const trajectory = cardinalSplineTrajectory({
        points,
        mode,
        closed,
        duration,
        tension,
      });
      const ref = new CatmullRomCurve3(
        points.map((p) => new ThreeVector(p.x, p.y, p.z)),
        closed,
        mode === "uniform" ? "catmullrom" : mode,
        tension,
      );
      for (let i = 0; i <= 40; i++) {
        const t = i / 40,
          r = ref.getPoint(t),
          p = trajectory.samplePosition(duration * t);
        expect(Math.hypot(p.x - r.x, p.y - r.y, p.z - r.z)).toBeLessThan(1e-10);
      }
      const t = 0.341,
        h = 0.00005;
      const a = ref.getPoint(t - h),
        b = ref.getPoint(t),
        c = ref.getPoint(t + h);
      const v = trajectory.sampleVelocity(duration * t),
        accel = trajectory.sampleAcceleration(duration * t);
      for (const k of ["x", "y", "z"] as const) {
        expect(v[k]).toBeCloseTo((c[k] - a[k]) / (2 * h * duration), 5);
        expect(accel[k]).toBeCloseTo(
          (c[k] - 2 * b[k] + a[k]) / (h * duration) ** 2,
          5,
        );
      }
    });
  }
}
it("supports two points and rejects unusable trajectory parameters", () => {
  const t = cardinalSplineTrajectory({ points: points.slice(0, 2) });
  expect(t.samplePosition(0.5)).toEqual(new Vector3(-1, 1.5, 5));
  for (const options of [
    { points: [] },
    { points, duration: 0 },
    { points, duration: Infinity },
    { points, tension: Infinity },
    { points: [...points, new Vector3(NaN, 0, 0)] },
  ])
    expect(() => cardinalSplineTrajectory(options)).toThrow(RangeError);
});

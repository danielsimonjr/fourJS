import { expect, it } from "vitest";
import { Vector3 } from "@fourjs/math";
import { cardinalSplineTrajectory } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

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
      const r187 = recording.inOrder(
        `matches r187 ${mode} positions and derivatives with closed=${closed}`,
      );

      const duration = 3,
        tension = 0.83;
      const trajectory = cardinalSplineTrajectory({
        points,
        mode,
        closed,
        duration,
        tension,
      });
      for (let i = 0; i <= 40; i++) {
        const t = i / 40,
          r = r187("getPoint"),
          p = trajectory.samplePosition(duration * t);
        expect(Math.hypot(p.x - r.x, p.y - r.y, p.z - r.z)).toBeLessThan(1e-10);
      }
      const t = 0.341,
        h = 0.00005;
      const a = r187("ref.getPoint"),
        b = r187("ref.getPoint 2"),
        c = r187("ref.getPoint 3");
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

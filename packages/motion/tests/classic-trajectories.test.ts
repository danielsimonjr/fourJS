import { Vector3 } from "@fourjs/math";
import { expect, it } from "vitest";
import { classicTrajectory, type ClassicTrajectoryName } from "../src/index.js";
const names: ClassicTrajectoryName[] = [
  "granny",
  "heart",
  "viviani",
  "knot",
  "helix",
  "trefoil",
  "torus",
  "cinquefoil",
  "polynomialTrefoil",
  "polynomialFigureEight",
  "decorated4a",
  "decorated4b",
  "decorated5a",
  "decorated5c",
];
it.each(names)(
  "samples %s in seconds and preserves output-vector identity",
  (name) => {
    const normal = classicTrajectory(name, { scale: 1 }),
      timed = classicTrajectory(name, { duration: 4, scale: 2 });
    const p = new Vector3();
    expect(timed.samplePosition(1, p)).toBe(p);
    expect(
      p.distanceTo(normal.samplePosition(0.25).multiplyScalar(2)),
    ).toBeLessThan(1e-10);
    expect(
      timed
        .sampleVelocity(1)
        .distanceTo(normal.sampleVelocity(0.25).multiplyScalar(0.5)),
    ).toBeLessThan(0.005);
    expect(
      Number.isFinite(
        classicTrajectory(name).sampleAcceleration(0.37).length(),
      ),
    ).toBe(true);
  },
);
it("applies reference dimensions, supports a zero scale and rejects nonfinite scales", () => {
  expect(classicTrajectory("helix").samplePosition(1).z).toBe(150);
  expect(classicTrajectory("trefoil").samplePosition(0).x).toBe(30);
  expect(
    classicTrajectory("heart", { scale: 0 }).sampleVelocity(0.3).length(),
  ).toBe(0);
  expect(() => classicTrajectory("viviani", { scale: NaN })).toThrow(/scale/);
});

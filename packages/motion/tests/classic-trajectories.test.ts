import { Vector3 } from "@fourjs/math";
import { expect, it } from "vitest";
import { classicTrajectory, type ClassicTrajectoryName } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

const names = Object.keys({
  granny: true,
  heart: true,
  viviani: true,
  knot: true,
  helix: true,
  trefoil: true,
  torus: true,
  cinquefoil: true,
  polynomialTrefoil: true,
  polynomialFigureEight: true,
  decorated4a: true,
  decorated4b: true,
  decorated5a: true,
  decorated5c: true,
} satisfies Record<ClassicTrajectoryName, true>) as ClassicTrajectoryName[];
it.each(names)(
  "matches the r187 %s curve across its parameter interval",
  (name) => {
    const r187 = recording.inOrder(
      `curve across its parameter interval ${name}`,
    );

    const native = classicTrajectory(name);
    for (let i = 0; i <= 64; i++) {
      const actual = native.samplePosition(i / 64),
        expected = r187("expected");
      expect(
        Math.hypot(
          actual.x - expected.x,
          actual.y - expected.y,
          actual.z - expected.z,
        ),
      ).toBeLessThan(1e-10);
    }
  },
);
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

it("refuses a name that is not one of the classic curves", () => {
  for (const name of ["constructor", "toString", "__proto__", "spiral"]) {
    expect(() =>
      classicTrajectory(name as ClassicTrajectoryName, { scale: 1 }),
    ).toThrow(RangeError);
  }
});

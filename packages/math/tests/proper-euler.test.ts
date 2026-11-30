import * as three from "three";
import { expect, it } from "vitest";
import { Quaternion, setQuaternionFromProperEuler } from "../src/index.js";

for (const order of ["XYX", "XZX", "YXY", "YZY", "ZXZ", "ZYZ"] as const) {
  it(`converts intrinsic ${order} rotations into caller-owned storage`, () => {
    const out = new Quaternion();
    const reference = new three.Quaternion();
    let changes = 0;
    out.onChanged = () => changes++;
    const angles = [0, -0.39, Math.PI, 2 * Math.PI + 0.7];
    for (const first of angles)
      for (const middle of angles)
        for (const last of angles) {
          three.MathUtils.setQuaternionFromProperEuler(
            reference,
            first,
            middle,
            last,
            order,
          );
          expect(
            setQuaternionFromProperEuler(out, first, middle, last, order),
          ).toBe(out);
          for (const component of ["x", "y", "z", "w"] as const) {
            expect(out[component]).toBeCloseTo(reference[component], 14);
          }
        }
    expect(changes).toBe(angles.length ** 3);
  });
}

import { expect, it } from "vitest";
import { Quaternion, setQuaternionFromProperEuler } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

for (const order of ["XYX", "XZX", "YXY", "YZY", "ZXZ", "ZYZ"] as const) {
  it(`converts intrinsic ${order} rotations into caller-owned storage`, () => {
    const r187 = recording.inOrder(
      `converts intrinsic ${order} rotations into caller-owned storage`,
    );

    const out = new Quaternion();
    let changes = 0;
    out.onChanged = () => changes++;
    const angles = [0, -0.39, Math.PI, 2 * Math.PI + 0.7];
    for (const first of angles)
      for (const middle of angles)
        for (const last of angles) {
          expect(
            setQuaternionFromProperEuler(out, first, middle, last, order),
          ).toBe(out);
          for (const component of ["x", "y", "z", "w"] as const) {
            expect(out[component]).toBeCloseTo(r187("component"), 14);
          }
        }
    expect(changes).toBe(angles.length ** 3);
  });
}

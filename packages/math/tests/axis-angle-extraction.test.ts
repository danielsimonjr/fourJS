import { expect, it } from "vitest";
import { Matrix4, Quaternion, Vector3, Vector4 } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it("recovers matrix rotations for the identity, tiny angles, half turns and reversed axes", () => {
  const r187 = recording.inOrder("recovers matrix rotations for the identity");

  for (const angle of [0, 1e-10, 0.72, Math.PI - 1e-6, Math.PI, 4.4]) {
    for (const axis of [
      new Vector3(0, 1, 0),
      new Vector3(-4, 2, 1).normalize(),
    ]) {
      const rotation = new Matrix4().makeRotationAxis(axis, angle);
      const output = new Vector4();
      let changed = 0;
      output.onChanged = () => {
        changed++;
      };
      expect(output.setAxisAngleFromRotationMatrix(rotation)).toBe(output);
      expect(changed).toBe(1);
      expect(output.w).toBeLessThanOrEqual(Math.PI);
      const sine = Math.sin(output.w / 2);
      const actual = new Quaternion(
        output.x * sine,
        output.y * sine,
        output.z * sine,
        Math.cos(output.w / 2),
      );
      const expected = new Quaternion(...r187("reference"));
      const sign = actual.dot(expected) < 0 ? -1 : 1;
      for (const k of ["x", "y", "z", "w"] as const)
        expect(actual[k]).toBeCloseTo(sign * expected[k], 13);
    }
  }
});

it("retains a tiny quaternion's axis and represents a negative identity as a full turn", () => {
  const output = new Vector4().setAxisAngleFromQuaternion(
    new Quaternion(0, 5e-12, 0, 1),
  );
  expect(output.toArray()).toEqual([0, 1, 0, 1e-11]);
  expect(
    output.setAxisAngleFromQuaternion(new Quaternion(0, 0, 0, -1)).toArray(),
  ).toEqual([1, 0, 0, 2 * Math.PI]);
});

import { expect, it } from "vitest";
import * as three from "three";
import { Matrix4, Quaternion, Vector3, Vector4 } from "../src/index.js";

it("recovers matrix rotations for the identity, tiny angles, half turns and reversed axes", () => {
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
      const actual = new three.Quaternion().setFromAxisAngle(
        new three.Vector3(output.x, output.y, output.z),
        output.w,
      );
      const reference = new three.Quaternion().setFromAxisAngle(
        new three.Vector3(axis.x, axis.y, axis.z),
        angle,
      );
      for (const k of ["x", "y", "z", "w"] as const)
        expect(actual[k]).toBeCloseTo(
          actual.dot(reference) < 0 ? -reference[k] : reference[k],
          13,
        );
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

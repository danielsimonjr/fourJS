import { Matrix4, Vector3 } from "@fourjs/math";
import { expect, it } from "vitest";
import {
  Group,
  Gyroscope,
  reparentPreservingWorld,
  resolveWorldTransform,
} from "../src/index.js";
it("keeps authored orientation while moving with the parent and aiming at a world target", () => {
  const parent = new Group(),
    gyro = new Gyroscope(),
    next = new Group();
  parent.rotation.setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2);
  parent.scale.set(-2, 3, 1);
  parent.add(gyro);
  gyro.position.set(1, 0, 0);
  const before = resolveWorldTransform(gyro).clone();
  expect(before.elements[13]).toBeCloseTo(-2);
  next.scale.set(3, 2, -1);
  reparentPreservingWorld(gyro, next);
  before.elements.forEach((v, i) =>
    expect(resolveWorldTransform(gyro).elements[i]).toBeCloseTo(v, 9),
  );
  gyro.lookAt(new Vector3(0, -2, -10));
  expect(gyro.rotation.w).toBeCloseTo(1);
});
it("rejects reparenting a root gyroscope when it would lose authored shear", () => {
  const gyro = new Gyroscope();
  gyro.transform.matrixAutoUpdate = false;
  const matrix = new Matrix4();
  matrix.elements[4] = 0.25;
  gyro.transform.setLocalMatrix(matrix);
  expect(() => reparentPreservingWorld(gyro, new Group())).toThrow(/sheared/);
  expect(gyro.parent).toBeNull();
});

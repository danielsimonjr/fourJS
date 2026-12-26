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

it("preserves a rotated gyroscope across nonuniform, reflected parents", () => {
  for (const fromSign of [-1, 1]) {
    for (const toSign of [-1, 1]) {
      for (const localSign of [-1, 1]) {
        const parent = new Group(),
          next = new Group(),
          gyro = new Gyroscope();
        parent.scale.set(fromSign * 2, 1.3, 0.7);
        next.scale.set(1.1, 2.3, toSign * 0.4);
        parent.rotation.setFromAxisAngle(
          new Vector3(1, 2, -1).normalize(),
          1.2,
        );
        next.rotation.setFromAxisAngle(new Vector3(1, -1, 3).normalize(), 0.7);
        gyro.rotation.setFromAxisAngle(new Vector3(1, 2, 3).normalize(), 0.4);
        gyro.position.set(2, -4, 1);
        gyro.scale.set(1, localSign * 2, 3);
        parent.add(gyro);
        const before = resolveWorldTransform(gyro).clone();
        reparentPreservingWorld(gyro, next);
        const after = resolveWorldTransform(gyro);
        before.elements.forEach((v, i) =>
          expect(after.elements[i]).toBeCloseTo(v, 9),
        );
      }
    }
  }
});

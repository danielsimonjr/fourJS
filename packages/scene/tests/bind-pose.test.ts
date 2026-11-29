import { expect, it } from "vitest";
import { Matrix4, Vector3 } from "@fourjs/math";
import {
  Bone,
  Group,
  captureSkeletonBindPose,
  restoreSkeletonBindPose,
  resolveWorldTransform,
} from "../src/index.js";
it("restores an unordered animated rig across intermediate groups, a pivot, reflected scale and a moved skin root", () => {
  const parent = new Group(),
    mesh = new Group(),
    base = new Bone(),
    helper = new Group(),
    tip = new Bone();
  parent.add(mesh);
  mesh.add(base);
  base.add(helper);
  helper.add(tip);
  base.transform.position.set(2, 1, 0);
  base.transform.pivot.set(1, 0, 0);
  base.transform.rotation.setFromAxisAngle(new Vector3(0, 0, 1), 0.4);
  base.transform.scale.set(-1, 1, 1);
  helper.transform.position.set(0, 2, 0);
  tip.transform.position.set(3, 0, 0);
  const rig = captureSkeletonBindPose([tip, base], mesh);
  parent.transform.position.set(10, 0, 0);
  const expected = resolveWorldTransform(tip).clone();
  base.transform.position.set(-7, 0, 3);
  tip.transform.position.set(1, 7, 2);
  restoreSkeletonBindPose(rig, mesh);
  expect(base.transform.matrixAutoUpdate).toBe(true);
  expect(tip.transform.matrixAutoUpdate).toBe(true);
  resolveWorldTransform(tip).elements.forEach((v, i) =>
    expect(v).toBeCloseTo(expected.elements[i], 5),
  );
  rig.jointMatrices.forEach((v, i) =>
    expect(v).toBeCloseTo((i % 16) % 5 === 0 ? 1 : 0, 5),
  );
});
it("preserves manual shear and rejects a bad bind without disturbing other joints", () => {
  const root = new Group(),
    a = new Bone(),
    b = new Bone();
  root.add(a, b);
  const shear = new Matrix4();
  shear.elements[4] = 0.6;
  b.transform.matrixAutoUpdate = false;
  b.transform.setLocalMatrix(shear);
  const rig = captureSkeletonBindPose([a, b], root);
  b.transform.matrixAutoUpdate = true;
  b.transform.position.set(1, 0, 0);
  restoreSkeletonBindPose(rig, root);
  expect(b.transform.matrixAutoUpdate).toBe(false);
  expect(resolveWorldTransform(b).elements[4]).toBeCloseTo(0.6);
  a.transform.position.set(4, 0, 0);
  rig.inverseBindMatrices.fill(0, 16);
  expect(() => restoreSkeletonBindPose(rig, root)).toThrow(RangeError);
  expect(a.transform.position.x).toBe(4);
  root.transform.scale.set(1, 0, 1);
  expect(() => captureSkeletonBindPose([a], root)).toThrow();
});
it("rejects a bind that would move its own reference mesh and catches float32 underflow at capture", () => {
  const joint = new Bone(),
    mesh = new Group();
  joint.add(mesh);
  mesh.transform.position.set(0, 4, 0);
  const rig = captureSkeletonBindPose([joint], mesh);
  mesh.transform.position.set(0, 6, 0);
  expect(() => restoreSkeletonBindPose(rig, mesh)).toThrow(/skin root/);
  expect(joint.transform.position.y).toBe(0);
  const root = new Group();
  const large = new Bone();
  large.transform.scale.set(1e50, 1, 1);
  expect(() => captureSkeletonBindPose([large], root)).toThrow(RangeError);
});

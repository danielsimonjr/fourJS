import { expect, it } from "vitest";
import { Quaternion, Vector3 } from "@fourjs/math";
import {
  Bone,
  Group,
  Skeleton,
  SkeletonRetarget,
  resolveWorldTransform,
} from "../src/index.js";
const z = new Vector3(0, 0, 1);
function rig(length: number, angle: number) {
  const base = new Group(),
    hips = new Bone(),
    middle = new Group(),
    tip = new Bone();
  hips.name = "hips";
  tip.name = "wrist";
  base.add(hips);
  hips.add(middle);
  middle.add(tip);
  middle.transform.rotation.setFromAxisAngle(z, angle);
  tip.transform.position.set(length, 0, 0);
  return { base, hips, middle, tip, rig: new Skeleton([tip, hips]) };
}
it("transfers rotation through different rest axes and keeps target proportions and independent rig placement", () => {
  const s = rig(1, 0),
    t = rig(3, Math.PI / 2);
  s.base.transform.position.set(10, 0, 0);
  t.base.transform.position.set(-5, 1, 0);
  t.base.transform.scale.set(2, 2, 2);
  const link = new SkeletonRetarget(s.rig, t.rig, {
    sourceSpace: s.base,
    targetSpace: t.base,
    translationJoint: 1,
    translationScale: 3,
  });
  const turn = new Quaternion().setFromAxisAngle(
    new Vector3(1, 0, 0),
    Math.PI / 2,
  );
  s.hips.transform.position.set(2, 0, 0);
  s.hips.transform.rotation.setFromAxisAngle(z, Math.PI / 2);
  s.tip.transform.rotation.copy(turn);
  link.update();
  expect(t.hips.transform.position.toArray()).toEqual([6, 0, 0]);
  expect(t.tip.transform.position.toArray()).toEqual([3, 0, 0]);
  const expected = s.hips.transform.rotation
    .clone()
    .multiply(turn)
    .multiply(t.middle.transform.rotation);
  const actual = t.hips.transform.rotation
    .clone()
    .multiply(t.middle.transform.rotation)
    .multiply(t.tip.transform.rotation);
  expect(actual.angleTo(expected)).toBeLessThan(1e-6);
  const world = new Vector3().setFromMatrixPosition(
    resolveWorldTransform(t.tip),
  );
  link.update();
  expect(
    new Vector3()
      .setFromMatrixPosition(resolveWorldTransform(t.tip))
      .distanceTo(world),
  ).toBeLessThan(1e-9);
});
it("handles duplicate names by explicit indices and rejects unmatched or invalid bindings before changing poses", () => {
  const s = rig(1, 0),
    t = rig(2, 0);
  s.hips.name = s.tip.name = "same";
  t.hips.name = t.tip.name = "same";
  expect(() => new SkeletonRetarget(s.rig, t.rig)).toThrow(/explicit/);
  const joints = [
    [0, 0],
    [1, 1],
  ] as const;
  const link = new SkeletonRetarget(s.rig, t.rig, {
    joints,
    translationJoint: 0,
  });
  expect(
    () =>
      new SkeletonRetarget(s.rig, t.rig, {
        joints: [
          [0, 0],
          [1, 0],
        ],
      }),
  ).toThrow();
  expect(
    () =>
      new SkeletonRetarget(s.rig, t.rig, { joints, sourceSpace: new Group() }),
  ).toThrow();
  t.hips.transform.scale.set(0, 1, 1);
  s.hips.transform.rotation.setFromAxisAngle(z, 1);
  expect(() => link.update()).toThrow(/singular/);
  expect(t.hips.transform.rotation.w).toBe(1);
});
it("can retarget a standalone world-space hip and leaves rotation-only target translations authored", () => {
  const source = new Bone(),
    target = new Bone();
  source.name = target.name = "hip";
  target.transform.position.set(5, 1, 0);
  const a = new Skeleton([source]),
    b = new Skeleton([target]);
  const angles = new SkeletonRetarget(a, b);
  const motion = new SkeletonRetarget(a, b, { translationJoint: 0 });
  source.transform.position.set(-2, 3, 1);
  angles.update();
  expect(target.transform.position.toArray()).toEqual([5, 1, 0]);
  motion.update();
  expect(target.transform.position.toArray()).toEqual([3, 4, 1]);
  expect(() => new SkeletonRetarget(a, b, { translationJoint: 4 })).toThrow(
    /mapped/,
  );
  expect(() => new SkeletonRetarget(a, b, { translationScale: NaN })).toThrow(
    /finite/,
  );
  target.transform.matrixAutoUpdate = false;
  expect(() => angles.update()).toThrow(/writable/);
  expect(() => new SkeletonRetarget(a, b)).toThrow(/TRS/);
});

it("reports selected target joints in caller-supplied mapping order", () => {
  const source = rig(2, 0),
    target = rig(3, 1);
  const retarget = new SkeletonRetarget(source.rig, target.rig, {
    joints: [
      [0, 1],
      [1, 0],
    ],
  });
  expect(retarget.targetJoints).toEqual([target.hips, target.tip]);
});

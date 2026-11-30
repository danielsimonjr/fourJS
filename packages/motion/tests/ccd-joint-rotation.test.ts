import { Quaternion, Vector3 } from "@fourjs/math";
import { Bone, SkinnedMesh, Skeleton, Vector3 as ThreeVector3 } from "three";
import { CCDIKSolver } from "three/addons/animation/CCDIKSolver.js";
import { expect, it } from "vitest";
import { constrainCCDRotation } from "../src/index.js";

function solve(angle: number, min?: ThreeVector3, max?: ThreeVector3) {
  const mesh = new SkinnedMesh(),
    [joint, tip, target] = [new Bone(), new Bone(), new Bone()];
  mesh.add(joint, target);
  joint.add(tip);
  tip.position.x = 1;
  target.position.set(Math.cos(angle), Math.sin(angle), 0);
  mesh.bind(new Skeleton([joint, tip, target]));
  mesh.updateMatrixWorld(true);
  new CCDIKSolver(mesh, [
    {
      target: 2,
      effector: 1,
      links: [{ index: 0, rotationMin: min, rotationMax: max }],
    },
  ]).update();
  return new Quaternion(...joint.quaternion.toArray());
}
it("matches r187 local quaternion stops, including the rotation seam", () => {
  for (const [angle, low, high] of [
    [0.9, -0.1, 0.3],
    [-0.9, -0.4, 0.1],
    [-3.05, 2.9, 3.5],
    [0.9, undefined, 0.15],
    [-0.9, -0.15, undefined],
    [0.5, undefined, undefined],
  ] as const) {
    const min = low === undefined ? undefined : new ThreeVector3(-1, -1, low);
    const max = high === undefined ? undefined : new ThreeVector3(1, 1, high);
    const value = solve(angle),
      out = new Quaternion();
    const expected = solve(angle, min, max);
    expect(constrainCCDRotation(value, { min, max }, out)).toBe(out);
    expect(Math.abs(out.dot(expected))).toBeCloseTo(1, 12);
  }
  expect(() =>
    constrainCCDRotation(new Quaternion(), {
      min: new Vector3(2, 0, 0),
      max: new Vector3(1, 0, 0),
    }),
  ).toThrow(/stops/);
});

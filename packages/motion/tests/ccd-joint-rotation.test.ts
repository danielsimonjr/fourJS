import { Group } from "@fourjs/scene";
import { solveCCDPose } from "../src/index.js";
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

it("updates and blends a constrained two-link hierarchy like r187", () => {
  for (const blend of [0, 0.35, 1]) {
    for (const [parentAngle, scaleX] of [
      [0, 1.5],
      [0.6, 1.5],
      [0.6, -1.5],
    ]) {
      const mesh = new SkinnedMesh(),
        bones = [new Bone(), new Bone(), new Bone(), new Bone()];
      mesh.add(bones[0], bones[3]);
      bones[0].add(bones[1]);
      bones[1].add(bones[2]);
      bones[1].position.x = bones[2].position.x = 1;
      const target = new Vector3(1.1, -1, 0.3);
      bones[3].position.set(target.x, target.y, target.z);
      mesh.rotation.y = parentAngle;
      mesh.position.set(1, -2, 3);
      mesh.scale.set(scaleX, 1.5, 1.5);
      mesh.bind(new Skeleton(bones));
      mesh.updateMatrixWorld(true);
      const targetWorld = bones[3].getWorldPosition(new ThreeVector3());
      target.set(targetWorld.x, targetWorld.y, targetWorld.z);
      const bound = new ThreeVector3(1, 1, 0.3);
      new CCDIKSolver(mesh, [
        {
          target: 3,
          effector: 2,
          links: [
            { index: 1, limitation: new ThreeVector3(0, 0, 1) },
            { index: 0, rotationMax: bound },
          ],
          iteration: 3,
          maxAngle: 0.8,
          blendFactor: blend,
        },
      ]).update();
      const [root, middle, tip] = [new Group(), new Group(), new Group()];
      const parent = new Group();
      parent.position.set(1, -2, 3);
      parent.transform.rotation.setFromAxisAngle(
        new Vector3(0, 1, 0),
        parentAngle,
      );
      parent.transform.scale.set(scaleX, 1.5, 1.5);
      parent.add(root);
      root.add(middle);
      middle.add(tip);
      middle.position.x = tip.position.x = 1;
      root.transformAuthority = middle.transformAuthority = "constraint";
      const links = [
        { joint: middle, axis: new Vector3(0, 0, 1) },
        { joint: root, max: bound },
      ];
      solveCCDPose(tip, target, links, { iterations: 3, maxAngle: 0.8, blend });
      for (const [i, node] of [root, middle, tip].entries()) {
        const q = node.transform.rotation;
        expect(
          Math.abs(q.dot(new Quaternion(...bones[i].quaternion.toArray()))),
        ).toBeCloseTo(1, 10);
      }
      const old = middle.transform.rotation.clone();
      expect(() =>
        solveCCDPose(tip, target, [
          links[0],
          { joint: root, min: new Vector3(2, 2, 2), max: bound },
        ]),
      ).toThrow();
      expect(middle.transform.rotation.toArray()).toEqual(old.toArray());
    }
  }
});

it("handles fixed links, coincident points, aligned poses and invalid inputs", () => {
  const joint = new Group(),
    tip = new Group(),
    link = { joint };
  joint.add(tip);
  joint.transformAuthority = "constraint";
  const target = new Vector3(1, 0, 0);
  solveCCDPose(tip, target, [link]);
  tip.position.x = 1;
  solveCCDPose(tip, new Vector3(), [link]);
  solveCCDPose(tip, target, [link]);
  solveCCDPose(tip, new Vector3(-1, 0, 0), [{ joint, enabled: false }]);
  expect(joint.transform.rotation.w).toBe(1);
  for (const options of [{ iterations: 0 }, { blend: -1 }, { maxAngle: -1 }])
    expect(() => solveCCDPose(tip, target, [link], options)).toThrow(
      RangeError,
    );
  expect(() => solveCCDPose(tip, new Vector3(NaN, 0, 0), [link])).toThrow(
    RangeError,
  );
  expect(() =>
    solveCCDPose(tip, target, [{ joint, axis: new Vector3() }]),
  ).toThrow(/axis/);
  expect(() => solveCCDPose(tip, target, [{ joint: tip }])).toThrow(/parent/);
  joint.transform.matrixAutoUpdate = false;
  expect(() => solveCCDPose(tip, target, [link])).toThrow(/authored/);
  joint.transform.matrixAutoUpdate = true;
  joint.transformAuthority = "manual";
  expect(() => solveCCDPose(tip, target, [link])).toThrow(/authority/);
});

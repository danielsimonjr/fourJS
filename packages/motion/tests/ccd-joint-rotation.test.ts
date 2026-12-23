import { Group } from "@fourjs/scene";
import { solveCCDPose } from "../src/index.js";
import { Quaternion, Vector3 } from "@fourjs/math";
import { expect, it } from "vitest";
import { constrainCCDRotation } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it("matches r187 local quaternion stops, including the rotation seam", () => {
  const r187 = recording.inOrder("local quaternion stops, including");

  // Unlimited and limited CCDIKSolver poses for a unit bone whose target lies at
  // 0.9, -0.9, -3.05, 0.9, -0.9 and 0.5 radians.
  for (const [low, high] of [
    [-0.1, 0.3],
    [-0.4, 0.1],
    [2.9, 3.5],
    [undefined, 0.15],
    [-0.15, undefined],
    [undefined, undefined],
  ] as const) {
    const min = low === undefined ? undefined : new Vector3(-1, -1, low);
    const max = high === undefined ? undefined : new Vector3(1, 1, high);
    const value = new Quaternion(...r187("solve")),
      out = new Quaternion();
    const expected = new Quaternion(...r187("solve 2"));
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
  const r187 = recording.inOrder("updates and blends a constrained two-link");

  for (const blend of [0, 0.35, 1]) {
    for (const [parentAngle, scaleX] of [
      [0, 1.5],
      [0.6, 1.5],
      [0.6, -1.5],
    ]) {
      const targetWorld = r187("targetWorld");
      const target = new Vector3(targetWorld.x, targetWorld.y, targetWorld.z);
      const bound = new Vector3(1, 1, 0.3);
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
      for (const node of [root, middle, tip]) {
        const q = node.transform.rotation;
        expect(
          Math.abs(q.dot(new Quaternion(...r187("quaternion")))),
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

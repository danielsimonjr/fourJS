import { expect, it } from "vitest";
import * as THREE from "three";
import { Vector3 } from "@fourjs/math";
import { Group, PointLight, resolveWorldTransform } from "@fourjs/scene";
import { PointLightHelper } from "../src/point-light-helper.js";

it("matches the rendered r187 point marker edges, pose and color through light edits", () => {
  const light = new PointLight(),
    rig = new Group();
  rig.add(light);
  const referenceLight = new THREE.PointLight(),
    referenceRig = new THREE.Group();
  referenceRig.add(referenceLight);
  const helper = new PointLightHelper(light, 2),
    reference = new THREE.PointLightHelper(referenceLight, 2);
  const parent = new Group();
  parent.position.set(4, 5, 6);
  parent.add(helper);
  const key = (p) => [p.x, p.y, p.z].map((x) => Math.round(x * 1e5)).join(",");
  const edge = (a, b) => (a < b ? a + ";" + b : b + ";" + a);
  for (const x of [0, 2]) {
    rig.position.set(x, 2, 1);
    referenceRig.position.set(x, 2, 1);
    light.position.set(0, 3, x);
    referenceLight.position.set(0, 3, x);
    rig.rotation.setFromAxisAngle(new Vector3(0, 1, 0), 0.3);
    referenceRig.rotation.y = 0.3;
    rig.scale.set(1, 2, 3);
    referenceRig.scale.set(1, 2, 3);
    light.range = x;
    referenceLight.distance = x;
    light.color[0] = 0.4;
    referenceLight.color.r = 0.4;
    helper.update();
    reference.update();
    reference.updateMatrixWorld(true);
    const actual = new Set(),
      expected = new Set();
    const p = helper.geometry.positions,
      m = resolveWorldTransform(helper);
    for (let i = 0; i < p.length; i += 6)
      actual.add(
        edge(
          key(new Vector3().fromArray(p, i).applyMatrix4(m)),
          key(new Vector3().fromArray(p, i + 3).applyMatrix4(m)),
        ),
      );
    const g = reference.geometry;
    for (let i = 0; i < g.index.count; i += 3) {
      const corners = [0, 1, 2].map((j) =>
        key(
          new THREE.Vector3()
            .fromBufferAttribute(g.attributes.position, g.index.getX(i + j))
            .applyMatrix4(reference.matrixWorld),
        ),
      );
      for (let j = 0; j < 3; j++)
        expected.add(edge(corners[j], corners[(j + 1) % 3]));
    }
    expect(actual).toEqual(expected);
    expect(actual.size).toBe(12);
    expect(helper.material.color[0]).toBe(reference.material.color.r);
  }
  helper.color = [0.1, 0.2, 0.3];
  helper.update();
  expect(helper.material.color).toEqual([0.1, 0.2, 0.3, 1]);
  helper.dispose();
  reference.dispose();
  expect(helper.geometry.disposed).toBe(true);
  expect(helper.material.disposed).toBe(true);
});

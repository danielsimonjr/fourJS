import { expect, it } from "vitest";
import * as THREE from "three";
import { Vector3 } from "@fourjs/math";
import { Group, DirectionalLight, resolveWorldTransform } from "@fourjs/scene";
import { DirectionalLightHelper } from "../src/directional-light-helper.js";

it("matches the r187 emitter corners and target ray through target and light motion", () => {
  const light = new DirectionalLight(),
    target = new Group(),
    rig = new Group();
  const refLight = new THREE.DirectionalLight(),
    refRig = new THREE.Group();
  rig.add(light);
  refRig.add(refLight);
  light.position.set(2, 0, -1);
  refLight.position.set(2, 0, -1);
  const helper = new DirectionalLightHelper(light, 3, target),
    reference = new THREE.DirectionalLightHelper(refLight, 3);
  for (const t of [1, 3, 0]) {
    rig.position.set(t, 2, 4);
    refRig.position.set(t, 2, 4);
    rig.rotation.setFromAxisAngle(new Vector3(0, 1, 0), 0.4);
    refRig.rotation.y = 0.4;
    target.position.set(-t, 3 * t, 1);
    refLight.target.position.set(-t, 3 * t, 1);
    light.color[1] = 0.2 * t;
    refLight.color.g = 0.2 * t;
    helper.update();
    reference.update();
    reference.updateMatrixWorld(true);
    const expected = [];
    for (const segment of [reference.lightPlane, reference.targetLine]) {
      const p = segment.geometry.attributes.position;
      for (let i = 1; i < p.count; i++)
        for (const j of [i - 1, i])
          expected.push(
            new THREE.Vector3()
              .fromBufferAttribute(p, j)
              .applyMatrix4(segment.matrixWorld),
          );
    }
    const m = resolveWorldTransform(helper);
    helper.geometry.indices.forEach((index, i) => {
      const p = new Vector3()
        .fromArray(helper.geometry.positions, index * 3)
        .applyMatrix4(m);
      for (const axis of ["x", "y", "z"])
        expect(p[axis]).toBeCloseTo(expected[i][axis], 5);
    });
    expect(helper.material.color[1]).toBe(
      reference.lightPlane.material.color.g,
    );
  }
  helper.target = undefined;
  helper.color = [0.1, 0.2, 0.3];
  helper.update();
  expect(helper.geometry.positions[17]).toBe(1);
  expect(helper.material.color).toEqual([0.1, 0.2, 0.3, 1]);
  expect(() => new DirectionalLightHelper(light, -1)).toThrow(RangeError);
  helper.dispose();
  reference.dispose();
  expect(helper.geometry.disposed).toBe(true);
  expect(helper.material.disposed).toBe(true);
});

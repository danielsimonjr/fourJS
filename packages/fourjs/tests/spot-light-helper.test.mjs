import { expect, it } from "vitest";
import * as T from "three";
import { Vector3 } from "@fourjs/math";
import { Group, SpotLight, resolveWorldTransform } from "@fourjs/scene";
import { SpotLightHelper } from "../src/index.js";

it("matches all 37 r187 cone segments through live changes to emitter pose, parent, range, angle and colors", () => {
  const rig = new Group(),
    parent = new Group(),
    light = new SpotLight({
      range: 7,
      outerConeAngle: 0.4,
      color: [0.2, 0.7, 0.3],
    });
  rig.add(light);
  parent.position.set(9, -2, 6);
  const helper = new SpotLightHelper(light);
  parent.add(helper);
  const refRig = new T.Group(),
    refParent = new T.Group(),
    refLight = new T.SpotLight();
  refRig.add(refLight);
  refParent.position.set(9, -2, 6);
  const ref = new T.SpotLightHelper(refLight);
  refParent.add(ref);
  for (const range of [7, 0]) {
    rig.position.set(2, 1, -3);
    refRig.position.set(2, 1, -3);
    rig.rotation.setFromAxisAngle(new Vector3(0, 1, 0), 0.5);
    refRig.rotation.y = 0.5;
    light.position.set(2, 3, 1);
    refLight.position.set(2, 3, 1);
    light.rotation.setFromAxisAngle(new Vector3(1, 0, 0), range ? 0.4 : -0.5);
    light.range = refLight.distance = range;
    light.outerConeAngle = refLight.angle = range ? 0.4 : 0.55;
    const origin = light.getWorldPosition(new Vector3()),
      direction = light.getWorldDirection(new Vector3());
    refLight.target.position.set(
      origin.x + direction.x,
      origin.y + direction.y,
      origin.z + direction.z,
    );
    helper.update();
    ref.update();
    ref.updateMatrixWorld(true);
    const attr = ref.cone.geometry.attributes.position,
      m = resolveWorldTransform(helper);
    expect(helper.geometry.indices.length).toBe(attr.count);
    for (let i = 0; i < attr.count; i++) {
      const p = new Vector3()
        .fromArray(helper.geometry.positions, helper.geometry.indices[i] * 3)
        .applyMatrix4(m);
      const q = new T.Vector3()
        .fromBufferAttribute(attr, i)
        .applyMatrix4(ref.cone.matrixWorld);
      expect(p.distanceTo(new Vector3(q.x, q.y, q.z))).toBeLessThan(0.0002);
    }
  }
  expect(helper.material.color).toEqual([0.2, 0.7, 0.3, 1]);
  helper.color = [0.8, 0.1, 0.6];
  light.color[0] = 0;
  helper.update();
  expect(helper.material.color).toEqual([0.8, 0.1, 0.6, 1]);
  helper.color = undefined;
  helper.update();
  expect(helper.material.color[0]).toBe(0);
  helper.dispose();
  ref.dispose();
  expect(helper.geometry.disposed).toBe(true);
  expect(helper.material.disposed).toBe(true);
  expect(light.parent).toBe(rig);
});

import { expect, it } from "vitest";
import { Vector3 } from "@fourjs/math";
import { Group, SpotLight, resolveWorldTransform } from "@fourjs/scene";
import { SpotLightHelper } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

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
  for (const range of [7, 0]) {
    rig.position.set(2, 1, -3);
    rig.rotation.setFromAxisAngle(new Vector3(0, 1, 0), 0.5);
    light.position.set(2, 3, 1);
    light.rotation.setFromAxisAngle(new Vector3(1, 0, 0), range ? 0.4 : -0.5);
    light.range = range;
    light.outerConeAngle = range ? 0.4 : 0.55;
    // World-space endpoints of the r187 SpotLightHelper cone for the same pose.
    const cone = reference(`cone with range ${range}`);
    helper.update();
    const m = resolveWorldTransform(helper);
    expect(helper.geometry.indices.length).toBe(cone.length);
    for (let i = 0; i < cone.length; i++) {
      const p = new Vector3()
        .fromArray(helper.geometry.positions, helper.geometry.indices[i] * 3)
        .applyMatrix4(m);
      expect(p.distanceTo(new Vector3(...cone[i]))).toBeLessThan(0.0002);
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
  expect(helper.geometry.disposed).toBe(true);
  expect(helper.material.disposed).toBe(true);
  expect(light.parent).toBe(rig);
});

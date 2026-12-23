import { expect, it } from "vitest";
import { Vector3 } from "@fourjs/math";
import { Group, DirectionalLight, resolveWorldTransform } from "@fourjs/scene";
import { DirectionalLightHelper } from "../src/directional-light-helper.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it("matches the r187 emitter corners and target ray through target and light motion", () => {
  const r187 = recording.inOrder("emitter corners and target ray through");

  const light = new DirectionalLight(),
    target = new Group(),
    rig = new Group();
  rig.add(light);
  light.position.set(2, 0, -1);
  const helper = new DirectionalLightHelper(light, 3, target);
  for (const t of [1, 3, 0]) {
    rig.position.set(t, 2, 4);
    rig.rotation.setFromAxisAngle(new Vector3(0, 1, 0), 0.4);
    target.position.set(-t, 3 * t, 1);
    light.color[1] = 0.2 * t;
    helper.update();
    // World-space ends of every emitter edge, then of the target ray.
    const expected = recording(`segment ends ${t}`);
    const m = resolveWorldTransform(helper);
    helper.geometry.indices.forEach((index, i) => {
      const p = new Vector3()
        .fromArray(helper.geometry.positions, index * 3)
        .applyMatrix4(m);
      for (const axis of ["x", "y", "z"])
        expect(p[axis]).toBeCloseTo(expected[i][axis], 5);
    });
    expect(helper.material.color[1]).toBe(r187("g"));
  }
  helper.target = undefined;
  helper.color = [0.1, 0.2, 0.3];
  helper.update();
  expect(helper.geometry.positions[17]).toBe(1);
  expect(helper.material.color).toEqual([0.1, 0.2, 0.3, 1]);
  expect(() => new DirectionalLightHelper(light, -1)).toThrow(RangeError);
  helper.dispose();
  expect(helper.geometry.disposed).toBe(true);
  expect(helper.material.disposed).toBe(true);
});

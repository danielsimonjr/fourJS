import { expect, it } from "vitest";
import { Vector3 } from "@fourjs/math";
import { Group, HemisphereLight, resolveWorldTransform } from "@fourjs/scene";
import { HemisphereLightHelper } from "../src/hemisphere-light-helper.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it("matches r187 wireframe face positions and colors when the light and its parent move", () => {
  const r187 = recording.inOrder("faces");

  const light = new HemisphereLight();
  const rig = new Group();
  rig.add(light);
  const helper = new HemisphereLightHelper(light, 3);
  for (const t of [1, -2, 4]) {
    rig.position.set(t, 2, 0);
    light.position.set(0, 3, t);
    rig.rotation.setFromAxisAngle(new Vector3(0, 1, 0), 0.3);
    light.color[1] = 0.8;
    light.groundColor[2] = 0.4;
    helper.update();
    const positions = helper.geometry.positions;
    for (let i = 0; i < positions.length / 3; i++) {
      const p = new Vector3()
        .fromArray(positions, i * 3)
        .applyMatrix4(resolveWorldTransform(helper));
      const q = r187("position");
      for (const axis of ["x", "y", "z"])
        expect(p[axis]).toBeCloseTo(q[axis], 5);
      expect(
        Array.from(helper.geometry.colors.slice(i * 4, i * 4 + 3)),
      ).toEqual(r187("color"));
    }
  }
  helper.color = [0.25, 0.5, 0.75];
  helper.update();
  for (let i = 0; i < helper.geometry.colors.length; i += 4)
    expect(Array.from(helper.geometry.colors.slice(i, i + 4))).toEqual([
      0.25, 0.5, 0.75, 1,
    ]);
  helper.dispose();
  expect(helper.geometry.disposed).toBe(true);
  expect(helper.material.disposed).toBe(true);
});

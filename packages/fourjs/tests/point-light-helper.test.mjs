import { expect, it } from "vitest";
import { Vector3 } from "@fourjs/math";
import { Group, PointLight, resolveWorldTransform } from "@fourjs/scene";
import { PointLightHelper } from "../src/point-light-helper.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it("matches the rendered r187 point marker edges, pose and color through light edits", () => {
  const light = new PointLight(),
    rig = new Group();
  rig.add(light);
  const helper = new PointLightHelper(light, 2);
  const parent = new Group();
  parent.position.set(4, 5, 6);
  parent.add(helper);
  const key = (p) => [p.x, p.y, p.z].map((x) => Math.round(x * 1e5)).join(",");
  const edge = (a, b) => (a < b ? a + ";" + b : b + ";" + a);
  for (const x of [0, 2]) {
    rig.position.set(x, 2, 1);
    light.position.set(0, 3, x);
    rig.rotation.setFromAxisAngle(new Vector3(0, 1, 0), 0.3);
    rig.scale.set(1, 2, 3);
    light.range = x;
    light.color[0] = 0.4;
    helper.update();
    const actual = new Set();
    const p = helper.geometry.positions,
      m = resolveWorldTransform(helper);
    for (let i = 0; i < p.length; i += 6)
      actual.add(
        edge(
          key(new Vector3().fromArray(p, i).applyMatrix4(m)),
          key(new Vector3().fromArray(p, i + 3).applyMatrix4(m)),
        ),
      );
    const { edges, red } = reference(`light at ${x}`);
    expect(actual).toEqual(new Set(edges));
    expect(actual.size).toBe(12);
    expect(helper.material.color[0]).toBe(red);
  }
  helper.color = [0.1, 0.2, 0.3];
  helper.update();
  expect(helper.material.color).toEqual([0.1, 0.2, 0.3, 1]);
  helper.dispose();
  expect(helper.geometry.disposed).toBe(true);
  expect(helper.material.disposed).toBe(true);
});

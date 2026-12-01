import { expect, it } from "vitest";
import { SunLight as ThreeSunLight } from "three/addons/lights/SunLight.js";
import { Group, Vector3 as ThreeVector } from "three";
import { Matrix4, Vector3 } from "@fourjs/math";
import { SunLight, Node } from "../src/index.js";

it("emits parallel rays from the resolved world position like r187 SunLight", () => {
  const sun = new SunLight(),
    reference = new ThreeSunLight();
  const rig = new Node(),
    upstreamRig = new Group();
  expect(sun.getWorldTargetPosition(new Vector3(10, 20, 30)).toArray()).toEqual(
    [0, 0, 0],
  );
  rig.add(sun);
  upstreamRig.add(reference);
  expect(sun.position.toArray()).toEqual(reference.position.toArray());
  expect(sun.shadow.mapSize).toBe(reference.shadow.mapSize.x);
  expect(sun.shadow.cascades).toBe(reference.shadow.getViewportCount());
  for (const p of [
    [0, 1, 0],
    [2, 3, -4],
    [0, 0, 0],
  ]) {
    rig.position.set(...p);
    upstreamRig.position.set(...p);
    const expected = reference
      .getWorldPosition(new ThreeVector())
      .normalize()
      .negate();
    const direction = sun.getWorldDirection(new Vector3());
    expect(direction.toArray()).toEqual(expected.toArray());
    const projection = sun.computeShadowMatrix(new Matrix4());
    const center = new Vector3().applyMatrix4(projection);
    expect(center.x).toBeCloseTo(0, 6);
    expect(center.y).toBeCloseTo(0, 6);
  }
  reference.dispose();
});

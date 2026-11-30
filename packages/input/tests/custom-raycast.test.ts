import { expect, it } from "vitest";
import { Vector3 } from "@fourjs/math";
import { Group, OrthographicCamera } from "@fourjs/scene";
import { pick, pickFromNode, type Pickable } from "../src/index.js";
const box = (z: number): Pickable => {
  const node = new Group();
  node.transform.position.z = z;
  return {
    node,
    boundsMin: new Vector3(-1, -1, -1),
    boundsMax: new Vector3(1, 1, 1),
  };
};
it("refines the bounds hit with a scaled local ray and preserves the outer query across nested picks", () => {
  const viewer = new Group(),
    a = box(-4),
    b = box(-9),
    nested = new Group();
  nested.transform.position.set(8, 0, 2);
  a.node.hitTestMode = "custom";
  a.node.transform.scale.z = 2;
  a.customRaycast = (o, d, t) => {
    expect([o.z, d.z, t]).toEqual([2, -0.5, 2]);
    pickFromNode(nested, [b]);
    o.set(88, 1, 1);
    d.set(0, 0, 0);
    return 4;
  };
  const hits = pickFromNode(viewer, [a, b]);
  expect(hits.map((h) => h.distance)).toEqual([4, 8]);
  expect(hits.map((h) => h.point.z)).toEqual([-4, -8]);
  expect(hits[0].surface).toBeUndefined();
});
it("honors explicit custom mode, early rejection, null misses, and invalid callback results", () => {
  const camera = new OrthographicCamera({ near: 1, far: 10 }),
    a = box(-3);
  a.node.hitTestMode = "custom";
  expect(() => pick(camera, 0, 0, [a])).toThrow(/customRaycast/);
  a.customRaycast = () => null;
  expect(pick(camera, 0, 0, [a])).toEqual([]);
  for (const value of [Infinity, -1, NaN]) {
    a.customRaycast = () => value;
    expect(() => pick(camera, 0, 0, [a])).toThrow(/distance/);
  }
  a.customRaycast = () => {
    throw new Error("user callback");
  };
  expect(() => pick(camera, 0, 0, [a])).toThrow("user callback");
  a.node.transform.position.set(10, 0, -3);
  expect(pick(camera, 0, 0, [a])).toEqual([]);
  a.node.hitTestMode = "bounds";
  a.node.transform.position.set(0, 0, -3);
  expect(pick(camera, 0, 0, [a])).toHaveLength(1);
});

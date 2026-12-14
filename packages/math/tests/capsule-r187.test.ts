import * as T from "three";
import { Capsule as Reference } from "three/addons/math/Capsule.js";
import { expect, it } from "vitest";
import { Box3, Capsule, Vector3 } from "../src/index.js";

it("compares capsule centers and records strict broad-phase versus closed contact at a collapsed axis", () => {
  const box = new Box3(new Vector3(0, 0, 0), new Vector3(1, 1, 1));
  const bounds = new T.Box3(new T.Vector3(), new T.Vector3(1, 1, 1));
  const source = new Capsule(new Vector3(), new Vector3(1, 2, 3), 1);
  const reference = new Reference(new T.Vector3(), new T.Vector3(1, 2, 3), 1);
  const native = source.clone().translate(new Vector3(-3, 4, 2));
  const model = reference.clone().translate(new T.Vector3(-3, 4, 2));
  const { x, y, z } = native.getCenter(new Vector3());
  expect([x, y, z]).toEqual(model.getCenter(new T.Vector3()).toArray());
  expect(source.axis.start).toEqual(new Vector3());
  for (const [x, y, contact, candidate] of [
    [1.25, 0.5, true, true],
    [2.25, 0.5, false, false],
    [2, 0.5, true, false],
    [1.75, 1.75, false, true],
  ] as const) {
    native.set(new Vector3(x, y, 0.5), new Vector3(x, y, 0.5), 1);
    model.set(new T.Vector3(x, y, 0.5), new T.Vector3(x, y, 0.5), 1);
    expect(native.intersectsBox(box)).toBe(contact);
    expect(model.intersectsBox(bounds)).toBe(candidate);
  }
});

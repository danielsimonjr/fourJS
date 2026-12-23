import { expect, it } from "vitest";
import { Box3, Capsule, Vector3 } from "../src/index.js";

it("compares capsule centers and records strict broad-phase versus closed contact at a collapsed axis", () => {
  const box = new Box3(new Vector3(0, 0, 0), new Vector3(1, 1, 1));
  const source = new Capsule(new Vector3(), new Vector3(1, 2, 3), 1);
  const native = source.clone().translate(new Vector3(-3, 4, 2));
  const { x, y, z } = native.getCenter(new Vector3());
  expect([x, y, z]).toEqual([-2.5, 5, 3.5]);
  expect(source.axis.start).toEqual(new Vector3());
  // The r187 broad phase returns true, false, false and true for these rows.
  for (const [x, y, contact] of [
    [1.25, 0.5, true],
    [2.25, 0.5, false],
    [2, 0.5, true],
    [1.75, 1.75, false],
  ] as const) {
    native.set(new Vector3(x, y, 0.5), new Vector3(x, y, 0.5), 1);
    expect(native.intersectsBox(box)).toBe(contact);
  }
});

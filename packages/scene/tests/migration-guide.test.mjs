import { expect, it } from "vitest";
import * as T from "three";
import { Vector3 } from "@fourjs/math";
import { Group, rotateNodeOnAxis, getNodeWorldPosition } from "../src/index.js";

it("places the child from the migration guide in the same world position as r187", () => {
  const root = new Group(),
    tip = new Group();
  root.add(tip);
  root.position.set(3, 0, 0);
  rotateNodeOnAxis(root, new Vector3(0, 0, 1), Math.PI / 2);
  tip.position.set(2, 0, 0);
  const out = getNodeWorldPosition(tip, new Vector3());
  const parent = new T.Group(),
    child = new T.Group();
  parent.add(child);
  parent.position.set(3, 0, 0);
  parent.rotateZ(Math.PI / 2);
  child.position.set(2, 0, 0);
  const ref = child.getWorldPosition(new T.Vector3());
  for (const [i, axis] of ["x", "y", "z"].entries()) {
    expect(out[axis]).toBeCloseTo([3, 2, 0][i], 10);
    expect(out[axis]).toBeCloseTo(ref[axis], 10);
  }
});

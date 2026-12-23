import { expect, it } from "vitest";
import { Vector3 } from "@fourjs/math";
import { Group, rotateNodeOnAxis, getNodeWorldPosition } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it("places the child from the migration guide in the same world position as r187", () => {
  const r187 = recording.inOrder("places the child from the migration guide");

  const root = new Group(),
    tip = new Group();
  root.add(tip);
  root.position.set(3, 0, 0);
  rotateNodeOnAxis(root, new Vector3(0, 0, 1), Math.PI / 2);
  tip.position.set(2, 0, 0);
  const out = getNodeWorldPosition(tip, new Vector3());
  const ref = r187("ref");
  for (const [i, axis] of ["x", "y", "z"].entries()) {
    expect(out[axis]).toBeCloseTo([3, 2, 0][i], 10);
    expect(out[axis]).toBeCloseTo(ref[axis], 10);
  }
});

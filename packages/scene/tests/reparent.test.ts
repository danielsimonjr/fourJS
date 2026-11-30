import { expect, it } from "vitest";
import { Matrix4, Vector3 } from "@fourjs/math";
import {
  Group,
  localToWorld,
  worldToLocal,
  reparentPreservingWorld,
  resolveWorldTransform,
} from "../src/index.js";

it("preserves world-space descendants, editable pivots and reflected scale across attach and detach", () => {
  const old = new Group(),
    parent = new Group(),
    node = new Group(),
    leaf = new Group();
  old.add(node);
  node.add(leaf);
  old.position.set(7, 2, -1);
  parent.position.set(-3, 4, 9);
  parent.rotation.setFromAxisAngle(new Vector3(0, 1, 0), 0.7);
  node.rotation.setFromAxisAngle(new Vector3(1, 0, 0), 0.4);
  node.position.set(1, 2, 3);
  node.scale.set(-2, 3, 4);
  node.transform.pivot.set(2, -1, 3);
  leaf.position.set(2, 2, 2);
  const before = resolveWorldTransform(node).clone(),
    child = resolveWorldTransform(leaf).clone();
  const events: string[] = [];
  node.on("removed", () => events.push("removed"));
  node.on("added", () => {
    events.push("added");
    expect(resolveWorldTransform(node).equalsApprox(before)).toBe(true);
  });
  reparentPreservingWorld(node, parent);
  reparentPreservingWorld(node, parent);
  expect(resolveWorldTransform(leaf).equalsApprox(child)).toBe(true);
  expect(node.transform.matrixAutoUpdate).toBe(true);
  reparentPreservingWorld(node, null);
  expect(events).toEqual(["removed", "added", "removed"]);
  expect(resolveWorldTransform(node).equalsApprox(before)).toBe(true);
  expect(node.transform.pivot.toArray()).toEqual([2, -1, 3]);
});

it("fails atomically for cycles, singular destinations and authored shear, and retains shear in manual matrices", () => {
  const node = new Group(),
    child = new Group(),
    parent = new Group();
  node.add(child);
  expect(() => reparentPreservingWorld(node, child)).toThrow(/beneath/);
  parent.scale.set(0, 1, 1);
  expect(() => reparentPreservingWorld(node, parent)).toThrow(/singular/);
  parent.scale.set(2, 1, 1);
  node.rotation.setFromAxisAngle(new Vector3(0, 0, 1), 0.5);
  const before = resolveWorldTransform(node).clone();
  expect(() => reparentPreservingWorld(node, parent)).toThrow(
    /explicit matrix/,
  );
  expect(node.parent).toBe(null);
  expect(resolveWorldTransform(node).equals(before)).toBe(true);
  node.transform.matrixAutoUpdate = false;
  reparentPreservingWorld(node, parent);
  expect(resolveWorldTransform(node).equalsApprox(before)).toBe(true);
  expect(node.transform.matrixAutoUpdate).toBe(false);
});

it("converts points using fresh ancestor transforms and respects caller-owned outputs", () => {
  const root = new Group(),
    node = new Group();
  root.add(node);
  root.position.set(1, 2, 3);
  node.scale.set(4, 5, 6);
  const local = new Vector3(2, 3, 4),
    world = new Vector3();
  expect(localToWorld(node, local, world)).toBe(world);
  expect(world.toArray()).toEqual([9, 17, 27]);
  expect(worldToLocal(node, world, new Vector3()).equalsApprox(local)).toBe(
    true,
  );
  root.position.set(2, 2, 3);
  expect(worldToLocal(node, world).x).toBe(1.75);
  expect(localToWorld(node, world).x).toBe(9);
  node.transform.matrixAutoUpdate = false;
  const zero = new Matrix4();
  zero.elements.fill(0);
  node.transform.setLocalMatrix(zero);
  expect(() => worldToLocal(node, local, world)).toThrow(/singular/);
  expect(world.x).toBe(9);
});

it("matches r187 Object3D.attach and localToWorld under translated and rotated parents", () => {
  const old = new Group(),
    parent = new Group(),
    child = new Group();
  old.position.set(1, 2, 3);
  old.rotation.setFromAxisAngle(new Vector3(0, 1, 0), 0.8);
  old.scale.set(2, 2, 2);
  parent.position.set(-4, 0, 7);
  parent.rotation.setFromAxisAngle(new Vector3(1, 0, 0), -0.3);
  child.position.set(4, -1, 3);
  child.rotation.setFromAxisAngle(new Vector3(0, 0, 1), 0.2);
  old.add(child);
  reparentPreservingWorld(child, parent);
  // Generated with the same hierarchy in three@0.187.0.
  expect(
    child.position.equalsApprox(
      new Vector3(14.877790220174461, 1.6426811241328427, -5.310341501217128),
      1e-12,
    ),
  ).toBe(true);
  expect(
    localToWorld(child, new Vector3(3, 2, 1)).equalsApprox(
      new Vector3(15.855759141481238, 5.112282296135334, -0.8134688089445783),
      1e-12,
    ),
  ).toBe(true);
});

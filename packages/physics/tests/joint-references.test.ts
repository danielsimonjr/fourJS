import { Group } from "@fourjs/scene";
import { expect, it } from "vitest";
import { JointBodyReferences, RigidBody, FixedJoint } from "../src/index.js";

function fixture(reverse: boolean) {
  const root = new Group();
  const a = new Group({ id: "a" }),
    b = new Group({ id: "b" });
  const bodyA = a.addComponent(new RigidBody({ type: "dynamic" }));
  const bodyB = b.addComponent(new RigidBody({ type: "dynamic" }));
  root.add(reverse ? b : a);
  root.add(reverse ? a : b);
  return { root, bodyA, bodyB };
}
it("relocates joint endpoints by scene node ID across different creation orders", () => {
  const source = fixture(false),
    dest = fixture(true);
  const writer = new JointBodyReferences(source.root);
  const saved = writer.encode(new FixedJoint(source));
  expect(saved).toEqual({ bodyA: "a", bodyB: "b" });
  const reader = new JointBodyReferences(dest.root);
  const joint = new FixedJoint(reader.resolve(saved));
  expect(joint.bodyA).toBe(dest.bodyA);
  expect(joint.bodyB).toBe(dest.bodyB);
  expect(() => writer.encode(joint)).toThrow();
  for (const invalid of [
    null,
    {},
    { bodyA: "a", bodyB: "a" },
    { bodyA: "a", bodyB: "detached" },
  ])
    expect(() => reader.resolve(invalid)).toThrow();
});

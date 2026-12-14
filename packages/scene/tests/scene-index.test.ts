import { it, expect } from "vitest";
import { SceneIndex, Scene, Group, Node, NodeSpace } from "../src/index.js";
it("indexes all §46 keys in traversal order for a stable query batch", () => {
  const scene = new Scene(),
    a = new Group(),
    b = new Group();
  a.name = b.name = "shared";
  a.tags.add("tracked");
  b.tags.add("tracked");
  b.addComponent(new NodeSpace());
  scene.add(a, b);
  const index = new SceneIndex(scene);
  expect(index.findById(b.id)).toBe(b);
  expect(index.findByName("shared")).toBe(a);
  expect(index.findByType(Group)).toBe(a);
  expect(index.findByType(Node)).toBe(scene);
  expect(index.findByTag("tracked")).toBe(a);
  expect(index.findByComponent(NodeSpace)).toBe(b);
  scene.remove(a);
  expect(index.findByTag("tracked")).toBe(a);
  const next = new SceneIndex(scene);
  expect(next.findById(a.id)).toBeNull();
  expect(next.findByTag("tracked")).toBe(b);
  expect(next.findByName("missing")).toBeNull();
  expect(next.findByTag("absent")).toBeNull();
  expect(new SceneIndex(a).findByType(Scene)).toBeNull();
  expect(new SceneIndex(a).findByComponent(NodeSpace)).toBeNull();
});

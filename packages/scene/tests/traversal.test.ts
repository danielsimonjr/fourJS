import { expect, it } from "vitest";
import { Group, walkAncestors, walkSubtree } from "../src/index.js";

it("walks the hierarchy lazily and prunes invisible branches", () => {
  const root = new Group(),
    a = new Group(),
    b = new Group(),
    leaf = new Group();
  root.add(a, b);
  a.add(leaf);
  expect([...walkSubtree(root)]).toEqual([root, a, leaf, b]);
  const visible = walkSubtree(root, true);
  expect(visible.next().value).toBe(root);
  a.visible = false;
  expect([...visible]).toEqual([b]);
  root.visible = false;
  expect([...walkSubtree(root, true)]).toEqual([]);
  expect([...walkAncestors(leaf)]).toEqual([a, root]);
  expect([...walkAncestors(root)]).toEqual([]);
});

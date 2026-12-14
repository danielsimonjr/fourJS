import { it, expect } from "vitest";
import { Group, QueryableScene } from "../src/index.js";

it("uses registered names, local visibility and live tags in insertion order", () => {
  class ShortName extends Group {}
  const root = new QueryableScene();
  root.queryTypes.set("Mesh", ShortName);
  const hidden = new Group(),
    a = new ShortName(),
    b = new ShortName();
  root.add(hidden, b);
  hidden.add(a);
  hidden.visible = false;
  a.layers = 0;
  for (const node of [a, b, hidden]) node.tags.add("dynamic");
  a.tags.add("part-2");
  const query = "Mesh.dynamic[visible=true]";
  expect(root.query(query)).toBe(a);
  expect(root.queryAll(query)).toEqual([a, b]);
  expect(root.queryAll(".dynamic.part-2")).toEqual([a]);
  expect(root.query("[visible=false]")).toBe(hidden);
  expect(root.query("Node")).toBe(root);
  expect(root.query("Scene")).toBe(root);
  expect(root.query("ShortName")).toBeNull();
  a.visible = false;
  expect(root.query(query)).toBe(b);
  b.tags.delete("dynamic");
  expect(root.queryAll(query)).toEqual([]);
  root.remove(hidden);
  expect(root.query(".dynamic")).toBeNull();
});
it("rejects unsupported syntax and arbitrary attribute access", () => {
  const scene = new QueryableScene();
  for (const selector of [
    "",
    "  ",
    "A B",
    "A.",
    ".",
    "[id=abc]",
    "[constructor=true]",
    "[visible=1]",
    "Node[visible=true]extra",
    "A".repeat(1025),
  ]) {
    expect(() => scene.query(selector)).toThrow(RangeError);
    expect(() => scene.queryAll(selector)).toThrow(RangeError);
  }
  expect(scene.query("constructor")).toBeNull();
});

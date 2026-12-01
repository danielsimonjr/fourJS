import { expect, it } from "vitest";
import { Bone, Group, getGroupRenderOrder } from "../src/index.js";

it("resolves the nearest active scope, including zero, after a subtree moves", () => {
  const parent = new Group(),
    nested = new Group(),
    bone = new Bone(),
    leaf = new Bone();
  parent.groupRenderOrder = -3.5;
  parent.add(bone.add(nested.add(leaf)));
  expect(getGroupRenderOrder(leaf)).toBe(0);
  nested.groupRenderOrder = undefined;
  expect(getGroupRenderOrder(leaf)).toBe(-3.5);
  bone.parent = null;
  expect(getGroupRenderOrder(leaf)).toBe(0);
  expect(getGroupRenderOrder(null)).toBe(0);
});

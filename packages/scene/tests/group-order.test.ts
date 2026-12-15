import { expect, it } from "vitest";
import { BundleGroup, Bone, Group, getGroupRenderOrder } from "../src/index.js";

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

it("rotates static bundle keys on edits and never resurrects a disabled recording", () => {
  const group = new BundleGroup(),
    first = group.renderBundleKey;
  group.static = true;
  group.needsUpdate = false;
  expect(group.renderBundleKey).toBe(first);
  group.needsUpdate = true;
  const second = group.renderBundleKey;
  expect(second).not.toBe(first);
  group.static = false;
  group.needsUpdate = true;
  expect(group.version).toBe(2);
  expect(group.renderBundleKey).toBeNull();
  group.static = true;
  expect(group.renderBundleKey).not.toBe(second);
});

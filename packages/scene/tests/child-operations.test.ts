import { Group as ThreeGroup } from "three";
import { expect, it } from "vitest";
import {
  Group,
  appendNodeChild,
  clearNodeChildren,
  layersMatch,
  ALL_LAYERS,
  NO_LAYERS,
} from "../src/index.js";

it("moves an existing sibling to the end with r187 event order", () => {
  const parent = new Group(),
    a = new Group(),
    b = new Group();
  const reference = new ThreeGroup(),
    A = new ThreeGroup(),
    B = new ThreeGroup();
  const events: string[] = [],
    expected: string[] = [];
  parent.add(a, b);
  reference.add(A, B);
  for (const type of ["added", "removed"] as const) {
    a.on(type, () => events.push(type));
    A.addEventListener(type, () => expected.push(type));
  }
  for (const type of ["childadded", "childremoved"] as const) {
    parent.on(type, () => events.push(type));
    reference.addEventListener(type, () => expected.push(type));
  }
  expect(appendNodeChild(parent, a)).toBe(parent);
  reference.add(A);
  expect(parent.children.indexOf(a)).toBe(reference.children.indexOf(A));
  clearNodeChildren(parent);
  reference.clear();
  expect(parent.children).toHaveLength(reference.children.length);
  expect(events).toEqual(expected);
});

it("preserves new children and listener-directed reparenting during removal", () => {
  const parent = new Group(),
    a = new Group(),
    b = new Group(),
    other = new Group();
  appendNodeChild(parent, a);
  a.on("removed", () => {
    other.add(a);
    parent.add(b);
  });
  appendNodeChild(parent, a);
  expect(a.parent).toBe(other);
  const replacement = new Group();
  b.on("removed", () => parent.add(replacement));
  clearNodeChildren(parent);
  expect(parent.children).toEqual([replacement]);
});

it("matches r187 layer membership through bit 31 independently of parent masks", () => {
  const parent = new Group(),
    child = new Group();
  const reference = new ThreeGroup(),
    leaf = new ThreeGroup();
  parent.add(child);
  reference.add(leaf);
  reference.layers.disableAll();
  parent.layers = NO_LAYERS;
  for (const channel of [0, 9, 31]) {
    const bit = (1 << channel) >>> 0;
    child.layers = bit;
    leaf.layers.set(channel);
    expect(child.layers).toBe(leaf.layers.mask >>> 0);
    child.layers = (child.layers | 4) >>> 0;
    leaf.layers.enable(2);
    child.layers = (child.layers ^ 16) >>> 0;
    leaf.layers.toggle(4);
    child.layers = (child.layers & ~4) >>> 0;
    leaf.layers.disable(2);
    expect(layersMatch(child.layers, bit)).toBe(leaf.layers.isEnabled(channel));
    expect(layersMatch(child.layers, parent.layers)).toBe(
      leaf.layers.test(reference.layers),
    );
    expect(child.layers).toBe(leaf.layers.mask >>> 0);
  }
  reference.layers.enableAll();
  expect(ALL_LAYERS).toBe(reference.layers.mask >>> 0);
});

import { expect, it } from "vitest";
import {
  Group,
  appendNodeChild,
  clearNodeChildren,
  layersMatch,
  ALL_LAYERS,
  NO_LAYERS,
} from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it("moves an existing sibling to the end with r187 event order", () => {
  const r187 = recording.inOrder("moves an existing sibling to the end event");

  const parent = new Group(),
    a = new Group(),
    b = new Group();
  const events: string[] = [];
  parent.add(a, b);
  for (const type of ["added", "removed"] as const) {
    a.on(type, () => events.push(type));
  }
  for (const type of ["childadded", "childremoved"] as const) {
    parent.on(type, () => events.push(type));
  }
  expect(appendNodeChild(parent, a)).toBe(parent);
  expect(parent.children.indexOf(a)).toBe(1);
  clearNodeChildren(parent);
  expect(parent.children).toHaveLength(0);
  expect(events).toEqual(r187("expected"));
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
  const r187 = recording.inOrder("layer membership through bit 31");

  const parent = new Group(),
    child = new Group();
  parent.add(child);
  parent.layers = NO_LAYERS;
  for (const channel of [0, 9, 31]) {
    const bit = (1 << channel) >>> 0;
    child.layers = bit;
    expect(child.layers).toBe(r187("mask") >>> 0);
    child.layers = (child.layers | 4) >>> 0;
    child.layers = (child.layers ^ 16) >>> 0;
    child.layers = (child.layers & ~4) >>> 0;
    expect(layersMatch(child.layers, bit)).toBe(r187("isEnabled"));
    expect(layersMatch(child.layers, parent.layers)).toBe(r187("test"));
    expect(child.layers).toBe(r187("leaf.mask") >>> 0);
  }
  expect(ALL_LAYERS).toBe(0xffffffff);
});

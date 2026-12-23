import { expect, it } from "vitest";
import {
  Group,
  resetLayers,
  defineLayer,
  layerMask,
  layersMatch,
  layerMaskNames,
} from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it("matches r187 layer membership through the unsigned high bit", () => {
  const r187 = recording.inOrder("layer membership through the unsigned high");

  resetLayers();
  try {
    const names = ["default"];
    for (let i = 1; i < 32; i++) {
      names.push("channel-" + i);
      expect(defineLayer(names[i])).toBe(i);
    }
    const selected = [0, 5, 16, 31];
    const mask = layerMask(...selected.map((i) => names[i]));
    expect(mask).toBe(r187("mask") >>> 0);
    expect(layerMaskNames(mask)).toEqual(selected.map((i) => names[i]));
    for (const [i, name] of names.entries()) {
      expect(layersMatch(mask, layerMask(name))).toBe(r187("test"));
    }
  } finally {
    resetLayers();
  }
});

it("preserves Object3D traversal order when moving an existing subtree", () => {
  const r187 = recording.inOrder("preserves Object3D traversal order when");

  const exercise = (Type) => {
    const [a, b, c, d, e] = ["a", "b", "c", "d", "e"].map((name) =>
      Object.assign(new Type(), { name }),
    );
    const orders = [];
    function read() {
      const names = [];
      a.traverse((node) => names.push([node.name, node.parent?.name]));
      orders.push(names);
    }
    a.add(b, c);
    b.add(d);
    d.add(e);
    read();
    c.add(d);
    read();
    a.remove(c);
    read();
    return orders;
  };
  expect(exercise(Group)).toEqual(r187("exercise"));
});

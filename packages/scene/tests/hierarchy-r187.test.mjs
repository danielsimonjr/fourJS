import { expect, it } from "vitest";
import * as three from "three";
import {
  Group,
  resetLayers,
  defineLayer,
  layerMask,
  layersMatch,
  layerMaskNames,
} from "../src/index.js";

it("matches r187 layer membership through the unsigned high bit", () => {
  resetLayers();
  try {
    const names = ["default"];
    for (let i = 1; i < 32; i++) {
      names.push("channel-" + i);
      expect(defineLayer(names[i])).toBe(i);
    }
    const ref = new three.Layers();
    ref.disableAll();
    const selected = [0, 5, 16, 31];
    for (const i of selected) ref.enable(i);
    const mask = layerMask(...selected.map((i) => names[i]));
    expect(mask).toBe(ref.mask >>> 0);
    expect(layerMaskNames(mask)).toEqual(selected.map((i) => names[i]));
    for (const [i, name] of names.entries()) {
      const other = new three.Layers();
      other.set(i);
      expect(layersMatch(mask, layerMask(name))).toBe(ref.test(other));
    }
  } finally {
    resetLayers();
  }
});

it("preserves Object3D traversal order when moving an existing subtree", () => {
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
  expect(exercise(Group)).toEqual(exercise(three.Object3D));
});

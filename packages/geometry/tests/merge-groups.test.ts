import * as ref from "three";
import { mergeGroups as reference } from "three/addons/utils/BufferGeometryUtils.js";
import { expect, it } from "vitest";
import { BufferGeometry, mergeGroups } from "../src/index.js";

it.each([true, false])(
  "matches r187 material ordering, overlap and Infinity with indexing %s",
  (indexed) => {
    const positions = new Float32Array(36);
    const indices = indexed
      ? new Uint16Array([8, 9, 10, 7, 1, 2, 0, 2, 4, 5, 1, 3])
      : undefined;
    const mesh = new BufferGeometry({ positions, indices });
    const oracle = new ref.BufferGeometry().setAttribute(
      "position",
      new ref.BufferAttribute(positions, 3),
    );
    if (indices) oracle.setIndex(new ref.BufferAttribute(indices, 1));
    for (const [start, count, material] of [
      [9, Infinity, 1],
      [0, 3, 2],
      [3, 3, 1],
      [3, 3, 2],
    ]) {
      mesh.addGroup(start, count, material);
      oracle.addGroup(start, count, material);
    }
    reference(oracle);
    expect(mergeGroups(mesh)).toBe(mesh);
    expect(mesh.groups).toEqual(oracle.groups);
    expect(Array.from(mesh.indices!)).toEqual(
      Array.from(oracle.getIndex()!.array),
    );
    expect(mesh.positions).toBe(positions);
  },
);

it("retains visible grouped primitives for a clipped draw and safely ignores ungrouped geometry", () => {
  const mesh = new BufferGeometry({ positions: new Float32Array(18) });
  expect(mergeGroups(mesh).indices).toBeUndefined();
  mesh.addGroup(0, 6, 1);
  mesh.addGroup(0, 3, 0);
  mesh.setDrawRange(3, 3);
  mergeGroups(mesh);
  expect(mesh.indices).toEqual(new Uint16Array([3, 4, 5]));
  expect(mesh.drawRange).toEqual({ start: 0, count: Infinity });
  expect(mesh.groups).toEqual([
    { start: 0, count: 0, materialIndex: 0 },
    { start: 0, count: 3, materialIndex: 1 },
  ]);
});

it("retains large vertex IDs on unindexed meshes", () => {
  const mesh = new BufferGeometry({ positions: new Float32Array(65538 * 3) });
  mesh.addGroup(65535, 3);
  mergeGroups(mesh);
  expect(mesh.indices).toEqual(new Uint32Array([65535, 65536, 65537]));
});

import { it, expect } from "vitest";
import { BufferGeometry, mergeVertices, splitMeshEdges } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it.each([false, true])(
  "retains material groups, draw range and absolute morph keys while welding (indexed=%s)",
  (indexed) => {
    const positions = Float32Array.of(
      0,
      0,
      0,
      1,
      0,
      0,
      0,
      1,
      0,
      0,
      0,
      0,
      0,
      1,
      0,
      -1,
      0,
      0,
    );
    const poses = positions.map((x, i) => (i % 3 === 2 ? x + 0.5 : x));
    const index = indexed ? Uint16Array.of(3, 1, 4, 0, 2, 5) : undefined;
    const mesh = new BufferGeometry({
      positions,
      positions1: poses,
      indices: index,
    });
    for (const [start, count, material] of [
      [3, 3, 7],
      [0, 6, 2],
    ]) {
      mesh.addGroup(start, count, material);
    }
    mesh.setDrawRange(3, 3);
    mesh.drawRange.instanceCount = 2;
    const native = mergeVertices(mesh);
    const r187 = reference(`welded, indexed ${indexed}`);
    expect(native.positions).toEqual(r187.position);
    expect(native.positions1).toEqual(r187.pose);
    expect([...native.indices]).toEqual(r187.index);
    expect(native.groups).toEqual(r187.groups);
    expect(native.drawRange).toEqual({ ...r187.drawRange, instanceCount: 2 });
    const split = splitMeshEdges(mesh);
    expect(split.groups).toEqual(native.groups);
    expect(split.drawRange).toEqual(native.drawRange);
    native.groups[0].materialIndex = 99;
    native.setDrawRange(0, 0);
    expect(mesh.groups[0].materialIndex).toBe(7);
    expect(mesh.drawRange.start).toBe(3);
  },
);

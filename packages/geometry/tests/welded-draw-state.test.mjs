import { it, expect } from "vitest";
import * as three from "three";
import { mergeVertices as referenceWeld } from "three/addons/utils/BufferGeometryUtils.js";
import { BufferGeometry, mergeVertices, splitMeshEdges } from "../src/index.js";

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
    const ref = new three.BufferGeometry();
    ref.setAttribute("position", new three.BufferAttribute(positions, 3));
    ref.morphAttributes.position = [new three.BufferAttribute(poses, 3)];
    if (index) ref.setIndex(new three.BufferAttribute(index, 1));
    for (const [start, count, material] of [
      [3, 3, 7],
      [0, 6, 2],
    ]) {
      mesh.addGroup(start, count, material);
      ref.addGroup(start, count, material);
    }
    mesh.setDrawRange(3, 3);
    ref.setDrawRange(3, 3);
    mesh.drawRange.instanceCount = 2;
    const native = mergeVertices(mesh),
      r187 = referenceWeld(ref);
    expect(native.positions).toEqual(r187.getAttribute("position").array);
    expect(native.positions1).toEqual(r187.morphAttributes.position[0].array);
    expect([...native.indices]).toEqual([...r187.index.array]);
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

import { describe, expect, it } from "vitest";
import { Box3, Vector3 } from "three";
import { Octree } from "three/addons/math/Octree.js";
import { OctreeHelper } from "three/addons/helpers/OctreeHelper.js";
import { StaticTriangleIndex } from "@fourjs/input";
import { StaticTriangleIndexHelper } from "../src/index.js";

function indexWithTriangles(count: number): StaticTriangleIndex {
  const positions = new Float32Array(count * 9);
  for (let i = 0; i < count; i++)
    positions.set([i, 0, -1, i + 0.5, 1, -1, i, 0, 1], 9 * i);
  return new StaticTriangleIndex({ positions });
}
function branch(xMin: number, xMax: number): Octree {
  return new Octree(
    new Box3(new Vector3(xMin, 0, -1), new Vector3(xMax, 1, 1)),
  );
}

describe("StaticTriangleIndexHelper", () => {
  it("matches r187's 12 wire edges at each native hierarchy node", () => {
    const index = indexWithTriangles(9),
      helper = new StaticTriangleIndexHelper(index);
    const root = new Octree(),
      bounds = branch(0, 8.5);
    bounds.subTrees.push(branch(0, 3.5), branch(4, 8.5));
    root.subTrees.push(bounds);
    const reference = new OctreeHelper(root);
    const { positions, indices, mode } = helper.geometry;
    expect(index.nodeCount).toBe(3);
    expect(mode).toBe("lines");
    const expanded = Array.from(indices!).flatMap((i) =>
      Array.from(positions.subarray(i * 3, i * 3 + 3)),
    );
    expect(expanded).toEqual(
      Array.from(reference.geometry.getAttribute("position").array),
    );
    expect(helper.material.color).toEqual([1, 1, 0, 1]);
    expect(indices).toBeInstanceOf(Uint16Array);
    const traversal: unknown[] = [];
    index.forEachBounds((box, depth, leaf) => {
      traversal.push([depth, leaf, box.min.x, box.max.x]);
      box.min.set(99, 99, 99);
    });
    expect(traversal).toEqual([
      [0, false, 0, 8.5],
      [1, true, 0, 3.5],
      [1, true, 4, 8.5],
    ]);
    const first = helper.geometry;
    helper.update();
    expect(first.disposed).toBe(true);
    expect(helper.geometry.positions[0]).toBe(0);
    helper.dispose();
    reference.dispose();
  });
  it("replaces the index while retaining its scene transform and color; empty indices emit no lines", () => {
    const index = indexWithTriangles(1),
      helper = new StaticTriangleIndexHelper(index, [0, 1, 1, 1]);
    helper.transform.position.set(3, 4, 5);
    expect(helper.geometry.indices?.length).toBe(24);
    const original = helper.geometry;
    const empty = indexWithTriangles(0);
    helper.update(empty);
    expect(empty.nodeCount).toBe(0);
    expect(helper.index).toBe(empty);
    expect(helper.geometry.positions).toHaveLength(0);
    expect(helper.transform.position.x).toBe(3);
    expect(helper.material.color).toEqual([0, 1, 1, 1]);
    expect(original.disposed).toBe(true);
    helper.dispose();
    expect(helper.geometry.disposed).toBe(true);
    expect(helper.material.disposed).toBe(true);
  });
  it("keeps box corners addressable past the 16-bit vertex limit", () => {
    const helper = new StaticTriangleIndexHelper(indexWithTriangles(32769));
    const { indices, vertexCount } = helper.geometry;
    expect(indices).toBeInstanceOf(Uint32Array);
    expect(indices?.length).toBe(helper.index.nodeCount * 24);
    expect(indices?.at(-20)).toBeGreaterThan(65535);
    expect(vertexCount).toBe(helper.index.nodeCount * 8);
    helper.dispose();
  });
});

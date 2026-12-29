import { Vector3 } from "@fourjs/math";
import { describe, expect, it } from "vitest";
import { StaticTriangleIndex } from "../src/static-triangle-index.js";
import {
  triangleParameter,
  TrianglePickSurface,
  type PickableTriangles,
  type TrianglePickSide,
} from "../src/triangle-data.js";

// Rotate the same mesh and rays through all three possible dominant axes.
function rotate(x: number, y: number, z: number, axis: number) {
  return axis === 0
    ? new Vector3(z, x, y)
    : axis === 1
      ? new Vector3(y, z, x)
      : new Vector3(x, y, z);
}

function layers(axis: number, indexed: boolean): PickableTriangles {
  const positions: number[] = [];
  // Unsorted, sloped faces with repeated depths, both windings and shared edges.
  for (let i = 0; i < 45; i++) {
    const depth = (i * 17) % 31;
    const vertices = [
      [-1, -1, depth],
      [1, -1, depth + 0.5],
      [0, 1, depth - 0.5],
    ];
    if (i % 2 === 0) vertices.reverse();
    for (let j = 0; j < 3; j++) {
      const [x, y, z] = vertices[(i + j) % 3];
      positions.push(...rotate(x, y, z, axis).toArray());
    }
  }
  return {
    positions: Float32Array.from(positions),
    indices: indexed
      ? Uint32Array.from({ length: 135 }, (_, i) => 134 - i)
      : undefined,
  };
}

function compare(
  mesh: PickableTriangles,
  index: StaticTriangleIndex,
  origin: Vector3,
  direction: Vector3,
  side: TrianglePickSide,
  start = 0,
  end = 135,
) {
  let best = Infinity;
  const expected = new TrianglePickSurface();
  for (let i = start; i + 2 < end; i += 3) {
    const t = triangleParameter(
      mesh,
      i,
      origin,
      direction,
      expected,
      best,
      side,
    );
    if (t >= 0 && t < best) best = t;
  }
  const hit = new TrianglePickSurface();
  expect(index.intersectRay(origin, direction, hit, side, start, end)).toBe(
    best === Infinity ? -1 : best,
  );
  expect(hit).toEqual(expected);
}

describe("static triangle ray parity", () => {
  it("retains a shared vertex when two slab parameters coincide", () => {
    const mesh = { positions: new Float32Array([0, 0, 0, 0, 2, 0, 0, 0, 2]) };
    const origin = new Vector3(-49, -3, 0),
      direction = new Vector3(49, 3, 0);
    expect(triangleParameter(mesh, 0, origin, direction)).toBe(1);
    expect(new StaticTriangleIndex(mesh).intersectRay(origin, direction)).toBe(
      1,
    );
  });

  it.each([false, true])(
    "matches direct face traversal across axes and directions (indexed %s)",
    (indexed) => {
      for (let axis = 0; axis < 3; axis++) {
        const mesh = layers(axis, indexed);
        const index = new StaticTriangleIndex(mesh);
        for (const sign of [-1, 1]) {
          const origin = rotate(0, 0, sign < 0 ? 33 : -3, axis);
          for (const side of ["front", "back", "double"] as const) {
            const direction = rotate(0, 0, sign * 2, axis);
            compare(mesh, index, origin, direction, side);
            compare(mesh, index, origin, direction, side, 9, 62);
            compare(mesh, index, origin, direction, side, 2, 88);
            compare(
              mesh,
              index,
              origin,
              rotate(0.03, -0.02, sign * 2, axis),
              side,
            );
          }
          const inside = rotate(0, 0, 14, axis);
          compare(
            mesh,
            index,
            inside,
            rotate(-0.01, 0.04, sign, axis),
            "double",
          );
          compare(
            mesh,
            index,
            inside,
            rotate(0.01, -0.04, sign, axis),
            "double",
          );
          compare(
            mesh,
            index,
            rotate(2, 2, 0, axis),
            rotate(0, 0, sign, axis),
            "double",
          );
        }
      }
    },
  );

  it("exposes the entire hierarchy in depth-first order", () => {
    const mesh = layers(2, false);
    const index = new StaticTriangleIndex(mesh);
    const depths: number[] = [];
    let leaves = 0;
    index.forEachBounds((box, depth, leaf) => {
      expect(box.isEmpty()).toBe(false);
      depths.push(depth);
      if (leaf) leaves++;
    });
    expect(depths.length).toBe(index.nodeCount);
    expect(depths.slice(0, 4)).toEqual([0, 1, 2, 3]);
    expect(leaves * 2 - 1).toBe(index.nodeCount);
    const empty = new StaticTriangleIndex({ positions: new Float32Array() });
    const never = () => {
      throw new Error("Visited an empty node");
    };
    empty.forEachBounds(never);
    empty.forEachCandidate({ intersectsBox: () => true }, never);
  });

  it("does not test faces for invalid and stationary rays", () => {
    const index = new StaticTriangleIndex(layers(2, true));
    const inside = new Vector3(0, 0, 2);
    const hit = new TrianglePickSurface();
    for (const invalid of [
      new Vector3(NaN, 0, 0),
      new Vector3(0, Infinity, 0),
      new Vector3(0, 0, -Infinity),
    ]) {
      expect(index.intersectRay(inside, invalid, hit)).toBe(-1);
      expect(index.intersectRay(invalid, inside, hit)).toBe(-1);
    }
    expect(index.intersectRay(inside, new Vector3(), hit)).toBe(-1);
    expect(index.lastTriangleTests).toBe(0);
    expect(hit.faceIndex).toBe(-1);
  });
});

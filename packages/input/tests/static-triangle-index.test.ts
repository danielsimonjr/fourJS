import { Vector3 } from "@fourjs/math";
import { Group, OrthographicCamera } from "@fourjs/scene";
import { describe, expect, it } from "vitest";
import {
  StaticTriangleIndex,
  pick,
  type Pickable,
  type PickableTriangles,
} from "../src/index.js";

function mesh(indexed: boolean): PickableTriangles {
  const values: number[] = [];
  for (let y = -4; y <= 4; y++)
    for (let x = -4; x <= 4; x++)
      for (const z of [-0.5, 0, 0.5])
        values.push(
          x - 0.45,
          y - 0.45,
          z,
          x + 0.45,
          y - 0.45,
          z,
          x,
          y + 0.45,
          z,
        );
  const positions = new Float32Array(values);
  if (!indexed) return { positions };
  const indices = Uint32Array.from(
    { length: positions.length / 3 },
    (_, i) => positions.length / 3 - 1 - i,
  );
  return { positions, indices };
}

describe("StaticTriangleIndex", () => {
  it.each([false, true])(
    "agrees with live triangle picking on transformed layered geometry (indexed %s)",
    (indexed) => {
      const triangles = mesh(indexed);
      const index = new StaticTriangleIndex(triangles);
      const node = new Group();
      node.hitTestMode = "geometry";
      node.transform.scale.set(1.5, 0.75, 0.35);
      node.transform.rotation.setFromAxisAngle(new Vector3(0, 1, 0), 0.33);
      node.transform.position.set(0.2, -0.15, -5);
      const candidate: Pickable = {
        node,
        boundsMin: new Vector3(-5, -5, -0.5),
        boundsMax: new Vector3(5, 5, 0.5),
        triangles,
      };
      const accelerated = {
        ...candidate,
        triangles: undefined,
        triangleIndex: index,
      };
      const camera = new OrthographicCamera({
        left: -8,
        right: 8,
        bottom: -6,
        top: 6,
        near: 0.1,
        far: 30,
      });
      let hits = 0,
        misses = 0;
      for (let y = -6; y <= 6; y++)
        for (let x = -12; x <= 12; x++) {
          const slow = pick(camera, x / 14, y / 11, [candidate]);
          const fast = pick(camera, x / 14, y / 11, [accelerated]);
          expect(fast.length).toBe(slow.length);
          if (slow.length) {
            hits++;
            expect(fast[0].distance).toBe(slow[0].distance);
            expect(fast[0].point.equals(slow[0].point)).toBe(true);
            expect(index.lastTriangleTests).toBeLessThan(70);
          } else misses++;
        }
      expect(hits).toBeGreaterThan(20);
      expect(misses).toBeGreaterThan(20);
      const origin = new Vector3(0, 0, 3),
        dir = new Vector3(0, 0, -2);
      expect(index.intersectRay(origin, dir)).toBe(1.25);
      triangles.positions.fill(200);
      triangles.indices?.fill(0);
      expect(index.intersectRay(origin, dir)).toBe(1.25);
      expect(index.intersectRay(new Vector3(100, 0, 3), dir)).toBe(-1);
      expect(index.lastTriangleTests).toBe(0);
    },
  );
  it("handles an empty hierarchy and rejects malformed input before construction", () => {
    const empty = new StaticTriangleIndex({ positions: new Float32Array() });
    expect(empty.intersectRay(new Vector3(), new Vector3(1, 0, 0))).toBe(-1);
    for (const source of [
      { positions: new Float32Array(1) },
      { positions: new Float32Array(3) },
      { positions: new Float32Array(9).fill(NaN) },
      { positions: new Float32Array(3), indices: new Uint16Array([0, 1, 2]) },
    ])
      expect(() => new StaticTriangleIndex(source)).toThrow(
        /valid vertex indices/,
      );
  });
});

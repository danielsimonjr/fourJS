import { expect, it } from "vitest";
import { Vector3 } from "@fourjs/math";
import { boxGeometry, BufferGeometry, buildMeshlets } from "../src/index.js";
it("packs complete source faces and exact culling bounds for material subranges", () => {
  const g = boxGeometry(),
    set = buildMeshlets(g, {
      firstTriangle: 1,
      triangleCount: 9,
      maxTriangles: 4,
    });
  expect(set.clusters.map((c) => c.count)).toEqual([12, 12, 3]);
  expect([...set.sourceTriangles].sort((a, b) => a - b)).toEqual([
    1, 2, 3, 4, 5, 6, 7, 8, 9,
  ]);
  for (const cluster of set.clusters)
    for (let i = cluster.start; i < cluster.start + cluster.count; i++) {
      const v = set.indices[i];
      expect(v).toBe(
        g.indices![3 * set.sourceTriangles[Math.floor(i / 3)] + (i % 3)],
      );
      expect(
        cluster.bounds.containsPoint(
          new Vector3().fromArray(g.positions, 3 * v),
        ),
      ).toBe(true);
    }
});
it("separates distant interleaved faces and supports nonindexed and empty selections", () => {
  const positions = Float32Array.from(
    [0, 100, 1, 101].flatMap((x) => [x, 0, 0, x + 1, 0, 0, x, 1, 0]),
  );
  const g = new BufferGeometry({ positions }),
    set = buildMeshlets(g, { maxTriangles: 2 });
  expect([...set.sourceTriangles]).toEqual([0, 2, 1, 3]);
  expect(set.clusters[0].bounds.max.x).toBe(2);
  expect(set.clusters[1].bounds.min.x).toBe(100);
  expect(buildMeshlets(g, { triangleCount: 0 }).clusters).toHaveLength(0);
  expect(() => buildMeshlets(g, { firstTriangle: 5 })).toThrow();
  g.dispose();
  expect(() => buildMeshlets(g)).toThrow();
});

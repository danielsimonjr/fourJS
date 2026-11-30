import { expect, it } from "vitest";
import { PlaneGeometry } from "three";
import {
  buildMeshletLODs,
  BufferGeometry,
  buildMeshlets,
} from "../src/index.js";

it("retains source faces, coherent bounds and decreasing triangle counts across terrain LODs", async () => {
  const plane = new PlaneGeometry(8, 8, 10, 10);
  const positions = new Float32Array(plane.attributes.position.array);
  const geometry = new BufferGeometry({
    positions,
    indices: new Uint16Array(plane.index!.array),
  });
  const { levels } = buildMeshletLODs(geometry, { maxTriangles: 16 });
  const addon: string = "three/addons/utils/MeshletGeometryUtils.js";
  const reference = await import(addon);
  await reference.ready;
  const oracle = reference.createMeshlets(plane);
  const first = oracle.indexArray.subarray(0, oracle.lodTriangleEnds[0] * 3);
  let triangles = 0;
  for (let i = 0; i < first.length; i += 3)
    if (
      first[i] !== first[i + 1] &&
      first[i + 1] !== first[i + 2] &&
      first[i] !== first[i + 2]
    )
      triangles++;
  expect(levels[0].indices.length).toBe(triangles * 3);
  expect(oracle.lodCount).toBeGreaterThan(1);
  expect(levels.length).toBeGreaterThan(1);
  for (const [i, level] of levels.entries()) {
    expect(new Set(level.sourceTriangles).size).toBe(level.indices.length / 3);
    expect(
      level.clusters.every(
        (c) => c.count <= 48 && c.sphere.radius > 0 && c.cone?.axis.z === 1,
      ),
    ).toBe(true);
    if (i) {
      expect(level.indices.length).toBeLessThan(levels[i - 1].indices.length);
      expect(level.error).toBeGreaterThanOrEqual(levels[i - 1].error);
      expect(level.error).toBeGreaterThan(0);
    }
  }
  const subset = buildMeshletLODs(geometry, {
    firstTriangle: 8,
    triangleCount: 2,
    ratios: [1],
  });
  expect([...subset.levels[0].sourceTriangles].sort((a, b) => a - b)).toEqual([
    8, 9,
  ]);
  expect(
    buildMeshletLODs(geometry, { triangleCount: 0 }).levels[0].indices,
  ).toHaveLength(0);
  for (const ratios of [[], [0.5], [1, 1], [1, 0], [1, NaN]])
    expect(() => buildMeshletLODs(geometry, { ratios })).toThrow();
  geometry.dispose();
  expect(() => buildMeshletLODs(geometry)).toThrow();
});
it("keeps opposite-facing and completely degenerate clusters without a backface cone", () => {
  for (const indices of [
    [0, 1, 2, 0, 2, 1],
    [0, 0, 0],
  ]) {
    const g = new BufferGeometry({
      positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
      indices: new Uint16Array(indices),
    });
    expect(buildMeshlets(g).clusters[0].cone).toBeNull();
  }
});

import { expect, it } from "vitest";
import {
  BufferGeometry,
  exportPly,
  GeometryWorkLimitError,
  mergeGroups,
  splitGeometryByMaterial,
} from "../src/index.js";

it.each([true, false])(
  "matches r187 material ordering, overlap and Infinity with indexing %s",
  (indexed) => {
    const positions = new Float32Array(36);
    const indices = indexed
      ? new Uint16Array([8, 9, 10, 7, 1, 2, 0, 2, 4, 5, 1, 3])
      : undefined;
    const mesh = new BufferGeometry({ positions, indices });
    for (const [start, count, material] of [
      [9, Infinity, 1],
      [0, 3, 2],
      [3, 3, 1],
      [3, 3, 2],
    ])
      mesh.addGroup(start, count, material);
    expect(mergeGroups(mesh)).toBe(mesh);
    // three r187 mergeGroups
    expect(mesh.groups).toEqual([
      { start: 0, count: 6, materialIndex: 1 },
      { start: 6, count: 6, materialIndex: 2 },
    ]);
    expect(Array.from(mesh.indices!)).toEqual(
      indexed
        ? [7, 1, 2, 5, 1, 3, 8, 9, 10, 7, 1, 2]
        : [3, 4, 5, 9, 10, 11, 0, 1, 2, 3, 4, 5],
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

it("extracts overlapping material intervals without changing the source, omitting incomplete primitives", () => {
  const src = new BufferGeometry({
    mode: "lines",
    positions: Float32Array.from({ length: 18 }, (_, i) => i),
  });
  src.addGroup(0, 4, 2);
  src.addGroup(2, 4, 1);
  src.addGroup(0, 1, 0);
  src.setDrawRange(0, 5);
  const out = splitGeometryByMaterial(src);
  expect(out.map((x) => x.materialIndex)).toEqual([1, 2]);
  expect(out[0].geometry.positions).toEqual(src.positions.slice(6, 12));
  expect(out[1].geometry.positions).toEqual(src.positions.slice(0, 12));
  expect(src.indices).toBeUndefined();
  src.drawRange.instanceCount = 3;
  expect(splitGeometryByMaterial(src)[0].geometry.drawRange.instanceCount).toBe(
    3,
  );
  src.dispose();
  expect(() => splitGeometryByMaterial(src)).toThrow(/disposed/);
});

it("refuses very many overlapping groups instead of allocating groups × indices", () => {
  const build = (groups: number) => {
    const mesh = new BufferGeometry({
      positions: new Float32Array(90_000),
      indices: Uint16Array.from({ length: 30_000 }, (_, i) => i),
    });
    for (let i = 0; i < groups; i++) mesh.addGroup(0, 30_000, i % 4);
    return mesh;
  };
  expect(() => mergeGroups(build(100_000))).toThrow(GeometryWorkLimitError);
  expect(() => splitGeometryByMaterial(build(100_000))).toThrow(RangeError);
  // Overlap stays legal below the limit.
  const merged = mergeGroups(build(8));
  expect(merged.indices).toHaveLength(240_000);
  expect(merged.groups).toHaveLength(4);
});

it("refuses to export very many overlapping groups", () => {
  const mesh = new BufferGeometry({
    positions: new Float32Array(90_000),
    indices: Uint16Array.from({ length: 30_000 }, (_, i) => i),
  });
  const groups = Array.from({ length: 100_000 }, () => ({
    start: 0,
    count: 30_000,
    materialIndex: 0,
  }));
  expect(() => exportPly([{ geometry: mesh, groups }])).toThrow(
    GeometryWorkLimitError,
  );
  expect(exportPly([{ geometry: mesh, groups: groups.slice(0, 2) }])).toContain(
    "element face 20000",
  );
});

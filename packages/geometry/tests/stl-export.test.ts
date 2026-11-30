import { expect, it } from "vitest";
import { Matrix4 } from "@fourjs/math";
import {
  BufferGeometry,
  exportAsciiStl,
  exportBinaryStl,
} from "../src/index.js";

it("emits a zero normal for degenerate facets and a valid empty header", () => {
  const mesh = new BufferGeometry({ positions: new Float32Array(9) });
  const stl = new DataView(exportBinaryStl([{ geometry: mesh }]));
  expect(stl.byteLength).toBe(134);
  expect(stl.getUint32(80, true)).toBe(1);
  expect([...new Uint8Array(stl.buffer, 84)]).toEqual(Array(50).fill(0));
  expect(exportBinaryStl([]).byteLength).toBe(84);
});
it("rejects line topology and coordinates outside the finite STL range", () => {
  const line = new BufferGeometry({
    mode: "lines",
    positions: new Float32Array(6),
  });
  expect(() => exportBinaryStl([{ geometry: line }])).toThrow(RangeError);
  const mesh = new BufferGeometry({ positions: new Float32Array(9) });
  const transform = new Matrix4();
  transform.elements[12] = 1e100;
  expect(() => exportBinaryStl([{ geometry: mesh, transform }])).toThrow(
    RangeError,
  );
});

it("writes named ASCII facets in winding order and normalizes transformed normals", () => {
  const geometry = new BufferGeometry({
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    indices: new Uint16Array([0, 2, 1]),
  });
  const transform = new Matrix4();
  transform.elements[12] = 2;
  expect(exportAsciiStl([{ geometry, transform }], "Test part")).toBe(
    "solid Test part\n  facet normal 0 0 -1\n    outer loop\n      vertex 2 0 0\n      vertex 2 1 0\n      vertex 3 0 0\n    endloop\n  endfacet\nendsolid Test part\n",
  );
  expect(exportAsciiStl([])).toBe("solid mesh\nendsolid mesh\n");
  expect(() => exportAsciiStl([], "a\nendsolid")).toThrow(RangeError);
});

it("preserves outward facet winding under reflection in both output formats", () => {
  const geometry = new BufferGeometry({
    positions: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0),
  });
  const transform = new Matrix4();
  transform.elements[0] = -1;
  const meshes = [{ geometry, transform }];
  expect(exportAsciiStl(meshes)).toContain("facet normal 0 0 1");
  const view = new DataView(exportBinaryStl(meshes));
  expect(view.getFloat32(92, true)).toBe(1);
  expect([view.getFloat32(112, true), view.getFloat32(120, true)]).toEqual([
    1, -1,
  ]);
});

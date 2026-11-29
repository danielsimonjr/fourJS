import { expect, it } from "vitest";
import { Matrix4 } from "@fourjs/math";
import { BufferGeometry, exportBinaryStl } from "../src/index.js";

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

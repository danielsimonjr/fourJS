import { expect, it } from "vitest";
import { Matrix4 } from "@fourjs/math";
import { BufferGeometry, exportBinaryStl } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

/** Reads facet corners, repeating each facet normal per corner as r187's loader does. */
function readFacets(buffer) {
  const view = new DataView(buffer);
  const position = [],
    normal = [];
  for (let face = 0; face < view.getUint32(80, true); face++) {
    const at = 84 + face * 50;
    const [n, ...corners] = [0, 1, 2, 3].map((row) =>
      [0, 4, 8].map((axis) => view.getFloat32(at + row * 12 + axis, true)),
    );
    for (const corner of corners) {
      position.push(...corner);
      normal.push(...n);
    }
  }
  return { position, normal };
}

it("writes the same indexed, transformed and degenerate facets as r187", () => {
  const positions = Float32Array.of(0, 0, 0, 2, 0, 0, 0, 1, 0, 0, 0, 3);
  const indices = Uint16Array.of(0, 1, 2, 1, 3, 2, 0, 0, 1);
  const geometry = new BufferGeometry({ positions, indices });
  const transform = new Matrix4();
  transform.elements[12] = 5;
  const actual = exportBinaryStl([{ geometry, transform }]);
  const native = readFacets(actual);
  const ref = reference("indexed, transformed and degenerate facets");
  for (const key of ["position", "normal"]) {
    const expected = ref[key];
    const values = native[key];
    expect(values.length).toBe(27);
    expected.forEach((n, i) => expect(values[i]).toBeCloseTo(n, 6));
  }
});

import { it, expect } from "vitest";
import * as three from "three";
import { BufferGeometry, computeTangents } from "../src/index.js";

it.each([false, true])(
  "matches r187 tangents for overlapping and omitted material groups with an authored stream (%s)",
  (authored) => {
    const positions = new Float32Array(
      [
        [0, 0, 0],
        [1, 0, 0],
        [0, 1, 0],
        [-1, 0, 0],
        [0, -1, 0],
        [2, 1, 0],
      ].flat(),
    );
    const normals = Float32Array.from(positions, (_, i) =>
      i % 3 === 2 ? 1 : 0,
    );
    const uvs = Float32Array.of(0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1);
    const indices = Uint16Array.of(0, 1, 2, 0, 2, 5, 0, 3, 4);
    const tangents = authored
      ? Float32Array.from({ length: 24 }, (_, i) => (i % 4 === 3 ? -1 : 0.5))
      : undefined;
    const geo = new BufferGeometry({
        positions,
        normals,
        uvs,
        indices,
        tangents,
      }),
      ref = new three.BufferGeometry();
    ref.setIndex(new three.BufferAttribute(indices, 1));
    for (const [name, data, width] of [
      ["position", positions, 3],
      ["normal", normals, 3],
      ["uv", uvs, 2],
    ])
      ref.setAttribute(name, new three.BufferAttribute(data, width));
    if (tangents)
      ref.setAttribute(
        "tangent",
        new three.BufferAttribute(tangents.slice(), 4),
      );
    geo.setDrawRange(0, 0);
    ref.setDrawRange(0, 0);
    // Two faces influence shared vertices; the omitted face is the only one referencing vertex five.
    for (const [start, count] of [
      [6, 3],
      [0, 3],
      [6, 3],
    ]) {
      geo.addGroup(start, count);
      ref.addGroup(start, count);
    }
    ref.computeTangents();
    const result = computeTangents(geo);
    expect(result).toEqual(ref.getAttribute("tangent").array);
    expect([...result.slice(20)]).toEqual(
      authored ? [0.5, 0.5, 0.5, -1] : [0, 0, 0, 0],
    );
    if (tangents) expect(result).not.toBe(tangents);
  },
);

it("leaves partial or out-of-range triangles untouched and rejects fractional offsets", () => {
  const g = new BufferGeometry({
    positions: new Float32Array(9),
    normals: new Float32Array(9),
    uvs: new Float32Array(6),
  });
  g.addGroup(1, Infinity);
  expect(computeTangents(g)).toEqual(new Float32Array(12));
  g.addGroup(0.5, 3);
  expect(() => computeTangents(g)).toThrow(RangeError);
});

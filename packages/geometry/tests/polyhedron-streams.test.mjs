import { expect, it } from "vitest";
import * as T from "three";
import {
  tetrahedronGeometry,
  octahedronGeometry,
  icosahedronGeometry,
  dodecahedronGeometry,
  polyhedronGeometry,
} from "../src/index.js";

const vertices = [1, 0, 0, 0, 1, 0, 0, 0, 1, -1, 0, 0];
const indices = [0, 1, 2, 2, 1, 3];

for (const [name, build, reference] of [
  ["tetrahedron", tetrahedronGeometry, T.TetrahedronGeometry],
  ["octahedron", octahedronGeometry, T.OctahedronGeometry],
  ["icosahedron", icosahedronGeometry, T.IcosahedronGeometry],
  ["dodecahedron", dodecahedronGeometry, T.DodecahedronGeometry],
  [
    "custom",
    (options) => polyhedronGeometry({ ...options, vertices, indices }),
    T.PolyhedronGeometry,
  ],
]) {
  it("matches every r187 " + name + " face, normal and seam coordinate", () => {
    for (const detail of [0, 1, 2]) {
      const radius = 1.25;
      const actual = build({ radius, detail });
      const ref =
        reference === T.PolyhedronGeometry
          ? new reference(vertices, indices, radius, detail)
          : new reference(radius, detail);
      expect(actual.indices).toBeUndefined();
      expect(ref.index).toBeNull();
      for (const [stream, attribute] of [
        [actual.positions, "position"],
        [actual.normals, "normal"],
        [actual.uvs, "uv"],
      ]) {
        const expected = ref.attributes[attribute].array;
        expect(stream.length).toBe(expected.length);
        const maxError = stream.reduce(
          (max, value, i) => Math.max(max, Math.abs(value - expected[i])),
          0,
        );
        expect(maxError, attribute + " detail " + detail).toBeLessThan(1e-6);
      }
      actual.dispose();
      ref.dispose();
    }
  });
}

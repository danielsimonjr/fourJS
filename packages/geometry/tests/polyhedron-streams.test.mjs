import { expect, it } from "vitest";
import {
  tetrahedronGeometry,
  octahedronGeometry,
  icosahedronGeometry,
  dodecahedronGeometry,
  polyhedronGeometry,
} from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

const vertices = [1, 0, 0, 0, 1, 0, 0, 0, 1, -1, 0, 0];
const indices = [0, 1, 2, 2, 1, 3];

for (const [name, build] of [
  ["tetrahedron", tetrahedronGeometry],
  ["octahedron", octahedronGeometry],
  ["icosahedron", icosahedronGeometry],
  ["dodecahedron", dodecahedronGeometry],
  [
    "custom",
    (options) => polyhedronGeometry({ ...options, vertices, indices }),
  ],
]) {
  it("matches every r187 " + name + " face, normal and seam coordinate", () => {
    for (const detail of [0, 1, 2]) {
      const radius = 1.25;
      const actual = build({ radius, detail });
      const ref = reference(`${name} detail ${detail}`);
      expect(actual.indices).toBeUndefined();
      for (const [stream, attribute] of [
        [actual.positions, "position"],
        [actual.normals, "normal"],
        [actual.uvs, "uv"],
      ]) {
        const expected = ref[attribute];
        expect(stream.length).toBe(expected.length);
        const maxError = stream.reduce(
          (max, value, i) => Math.max(max, Math.abs(value - expected[i])),
          0,
        );
        expect(maxError, attribute + " detail " + detail).toBeLessThan(1e-6);
      }
      actual.dispose();
    }
  });
}

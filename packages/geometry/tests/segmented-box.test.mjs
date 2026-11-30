import { BoxGeometry } from "three";
import { expect, it } from "vitest";
import { segmentedBoxGeometry } from "../src/index.js";

// Material and winding matter. Normalize only the starting corner of each triangle.
function triangles(group, indices, positions, normals, uvs) {
  const result = [];
  for (let i = group.start; i < group.start + group.count; i += 3) {
    const corners = [];
    for (const vertex of indices.slice(i, i + 3)) {
      corners.push(
        [
          ...positions.slice(vertex * 3, vertex * 3 + 3),
          ...normals.slice(vertex * 3, vertex * 3 + 3),
          ...uvs.slice(vertex * 2, vertex * 2 + 2),
        ]
          .map((x) => x.toFixed(5).replace("-0.00000", "0.00000"))
          .join(","),
      );
    }
    const first = corners.indexOf(
      [...corners].sort((a, b) => a.localeCompare(b))[0],
    );
    result.push(
      [...corners.slice(first), ...corners.slice(0, first)].join("|"),
    );
  }
  return result.sort((a, b) => a.localeCompare(b));
}

it.each([
  [2, 3, 4],
  [1, 2, 1],
  [1, 1, 1],
])(
  "matches oriented r187 box triangles by material at %i × %i × %i",
  (x, y, z) => {
    const native = segmentedBoxGeometry({
      width: 3,
      height: 5,
      depth: 7,
      widthSegments: x,
      heightSegments: y,
      depthSegments: z,
    });
    const reference = new BoxGeometry(3, 5, 7, x, y, z);
    for (const group of reference.groups) {
      const actual = native.groups[group.materialIndex];
      expect(actual.materialIndex).toBe(group.materialIndex);
      expect(
        triangles(
          actual,
          native.indices,
          native.positions,
          native.normals,
          native.uvs,
        ),
      ).toEqual(
        triangles(
          group,
          reference.index.array,
          reference.attributes.position.array,
          reference.attributes.normal.array,
          reference.attributes.uv.array,
        ),
      );
    }
  },
);
it("uses wide indices when the full box crosses the 16-bit address space", () => {
  const box = segmentedBoxGeometry({
    widthSegments: 130,
    heightSegments: 130,
    depthSegments: 130,
  });
  expect(box.indices).toBeInstanceOf(Uint32Array);
  expect(box.indices.at(-1)).toBeGreaterThan(65535);
  expect(() => segmentedBoxGeometry({ depthSegments: 1.5 })).toThrow(
    RangeError,
  );
});

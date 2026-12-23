import { expect, it } from "vitest";
import { planeGeometry } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it.each([
  [1, 3],
  [4, 1],
  [3, 2],
])("matches a %i by %i r187 plane grid", (columns, rows) => {
  const mesh = planeGeometry({
    width: 4,
    height: 3,
    widthSegments: columns,
    heightSegments: rows,
  });
  const ref = reference(`plane grid ${columns} by ${rows}`);
  expect(Array.from(mesh.positions, (x) => x + 0)).toEqual(
    Array.from(ref.position, (x) => x + 0),
  );
  expect(mesh.normals).toEqual(ref.normal);
  expect(mesh.uvs).toEqual(ref.uv);
  const oriented = (indices) => {
    const faces = [];
    for (let i = 0; i < indices.length; i += 3) {
      const tri = Array.from(indices.slice(i, i + 3));
      const j = tri.indexOf(Math.min(...tri));
      faces.push([...tri.slice(j), ...tri.slice(0, j)]);
    }
    return faces;
  };
  expect(oriented(mesh.indices)).toEqual(oriented(ref.index));
  mesh.dispose();
});

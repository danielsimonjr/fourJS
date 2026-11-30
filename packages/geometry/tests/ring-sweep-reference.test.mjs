import { expect, it } from "vitest";
import { RingGeometry } from "three";
import { ringGeometry } from "../src/index.js";

it.each([-1.5, 0, 7.5])("matches the signed r187 ring sweep %s", (sweep) => {
  const mesh = ringGeometry({
    innerRadius: 0.25,
    outerRadius: 1.25,
    thetaSegments: 8,
    phiSegments: 3,
    thetaStart: 0.5,
    thetaLength: sweep,
  });
  const ref = new RingGeometry(0.25, 1.25, 8, 3, 0.5, sweep);
  expect(mesh.positions).toEqual(ref.attributes.position.array);
  expect(mesh.normals).toEqual(ref.attributes.normal.array);
  expect(mesh.uvs).toEqual(ref.attributes.uv.array);
  // Compare oriented triangle area as the native grid can cyclically permute its corners.
  const areas = (positions, indices) =>
    Array.from({ length: indices.length / 3 }, (_, face) => {
      const [a, b, c] = Array.from(
        indices.slice(face * 3, face * 3 + 3),
        (i) => i * 3,
      );
      return (
        (positions[b] - positions[a]) * (positions[c + 1] - positions[a + 1]) -
        (positions[c] - positions[a]) * (positions[b + 1] - positions[a + 1])
      );
    });
  const actual = areas(mesh.positions, mesh.indices),
    expected = areas(ref.attributes.position.array, ref.index.array);
  for (let i = 0; i < actual.length; i++)
    expect(actual[i]).toBeCloseTo(expected[i], 6);
  mesh.dispose();
  ref.dispose();
});

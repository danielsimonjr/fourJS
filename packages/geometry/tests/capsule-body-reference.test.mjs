import { expect, it } from "vitest";
import { capsuleGeometry } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it.each([1, 3, 8])(
  "matches r187 capsule positions and normals with %i body segments",
  (heightSegments) => {
    const native = capsuleGeometry({
      radius: 0.75,
      height: 2,
      capSegments: 4,
      radialSegments: 7,
      heightSegments,
    });
    const ref = reference(`${heightSegments} body segments`);
    for (const [values, expected] of [
      [native.positions, ref.positions],
      [native.normals, ref.normals],
    ]) {
      expect(values.length).toBe(expected.length);
      for (let i = 0; i < expected.length; i += 3) {
        expect(values[i]).toBeCloseTo(-expected[i], 6);
        expect(values[i + 1]).toBeCloseTo(expected[i + 1], 6);
        expect(values[i + 2]).toBeCloseTo(expected[i + 2], 6);
      }
    }
    native.dispose();
  },
);

it.each([0, -2, 0.25, 14])(
  "matches r187 arc-length UVs, poles and collapsed cylinder rows at height %s",
  (height) => {
    const actual = capsuleGeometry({
      radius: 1.3,
      height,
      capSegments: 5,
      heightSegments: 4,
      radialSegments: 9,
      uvLayout: "arc-length",
    });
    const ref = reference(`height ${height}`);
    try {
      expect(actual.uvs).toEqual(ref.uvs);
      const pos = ref.positions;
      for (let i = 0; i < pos.length; i += 3) {
        expect(actual.positions[i]).toBeCloseTo(-pos[i], 6);
        expect(actual.positions[i + 1]).toBeCloseTo(pos[i + 1], 6);
        expect(actual.positions[i + 2]).toBeCloseTo(pos[i + 2], 6);
      }
    } finally {
      actual.dispose();
    }
  },
);

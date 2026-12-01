import { expect, it } from "vitest";
import { CapsuleGeometry } from "three";
import { capsuleGeometry } from "../src/index.js";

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
    const ref = new CapsuleGeometry(0.75, 2, 4, 7, heightSegments);
    for (const [values, attribute] of [
      [native.positions, ref.attributes.position],
      [native.normals, ref.attributes.normal],
    ]) {
      expect(values.length).toBe(attribute.count * 3);
      for (let i = 0; i < attribute.count; i++) {
        expect(values[3 * i]).toBeCloseTo(-attribute.getX(i), 6);
        expect(values[3 * i + 1]).toBeCloseTo(attribute.getY(i), 6);
        expect(values[3 * i + 2]).toBeCloseTo(attribute.getZ(i), 6);
      }
    }
    native.dispose();
    ref.dispose();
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
    const ref = new CapsuleGeometry(1.3, height, 5, 9, 4);
    try {
      expect(actual.uvs).toEqual(ref.attributes.uv.array);
      const pos = ref.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        expect(actual.positions[3 * i]).toBeCloseTo(-pos.getX(i), 6);
        expect(actual.positions[3 * i + 1]).toBeCloseTo(pos.getY(i), 6);
        expect(actual.positions[3 * i + 2]).toBeCloseTo(pos.getZ(i), 6);
      }
    } finally {
      actual.dispose();
      ref.dispose();
    }
  },
);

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

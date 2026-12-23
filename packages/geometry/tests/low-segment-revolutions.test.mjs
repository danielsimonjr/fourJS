import { expect, it } from "vitest";
import { Vector2 } from "@fourjs/math";
import { coneGeometry, cylinderGeometry, latheGeometry } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it.each([1, 2])(
  "matches single and double panel partial revolutions (%i segments)",
  (segments) => {
    const start = 0.42,
      sweep = 1.74,
      rows = 2;
    const opts = {
      radialSegments: segments,
      heightSegments: rows,
      height: 3,
      thetaStart: start,
      thetaLength: sweep,
      capped: false,
    };
    const points = [
      new Vector2(0.5, -1.5),
      new Vector2(1.7, 0),
      new Vector2(0.8, 1.5),
    ];
    for (const [lathe, actual, ref] of [
      [
        false,
        coneGeometry({ ...opts, radius: 2 }),
        reference(`cone ${segments}`),
      ],
      [
        false,
        cylinderGeometry({ ...opts, radiusTop: 1, radiusBottom: 2 }),
        reference(`cylinder ${segments}`),
      ],
      [
        true,
        latheGeometry({ points, segments, phiStart: start, phiLength: sweep }),
        reference(`lathe ${segments}`),
      ],
    ]) {
      try {
        expect(actual.drawCount).toBe(ref.drawCount);
        for (let y = 0; y <= rows; y++)
          for (let x = 0; x <= segments; x++) {
            const i = y * (segments + 1) + x,
              j = lathe ? x * (rows + 1) + y : (rows - y) * (segments + 1) + x;
            for (const [a, b] of [
              [actual.positions, ref.positions],
              [actual.normals, ref.normals],
            ]) {
              expect(a[3 * i]).toBeCloseTo(b[3 * j + 2], 6);
              expect(a[3 * i + 1]).toBeCloseTo(b[3 * j + 1], 6);
              expect(a[3 * i + 2]).toBeCloseTo(b[3 * j], 6);
            }
            expect(actual.uvs[i * 2]).toBeCloseTo(ref.uvs[2 * j], 6);
            expect(actual.uvs[i * 2 + 1]).toBeCloseTo(ref.uvs[2 * j + 1], 6);
          }
      } finally {
        actual.dispose();
      }
    }
  },
);

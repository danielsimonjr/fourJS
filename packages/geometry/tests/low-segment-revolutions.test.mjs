import { expect, it } from "vitest";
import { ConeGeometry, CylinderGeometry, LatheGeometry, Vector2 } from "three";
import { coneGeometry, cylinderGeometry, latheGeometry } from "../src/index.js";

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
        new ConeGeometry(2, 3, segments, rows, true, start, sweep),
      ],
      [
        false,
        cylinderGeometry({ ...opts, radiusTop: 1, radiusBottom: 2 }),
        new CylinderGeometry(1, 2, 3, segments, rows, true, start, sweep),
      ],
      [
        true,
        latheGeometry({ points, segments, phiStart: start, phiLength: sweep }),
        new LatheGeometry(points, segments, start, sweep),
      ],
    ]) {
      try {
        expect(actual.drawCount).toBe(ref.index.count);
        for (let y = 0; y <= rows; y++)
          for (let x = 0; x <= segments; x++) {
            const i = y * (segments + 1) + x,
              j = lathe ? x * (rows + 1) + y : (rows - y) * (segments + 1) + x;
            for (const [a, b] of [
              [actual.positions, ref.attributes.position],
              [actual.normals, ref.attributes.normal],
            ]) {
              expect(a[3 * i]).toBeCloseTo(b.getZ(j), 6);
              expect(a[3 * i + 1]).toBeCloseTo(b.getY(j), 6);
              expect(a[3 * i + 2]).toBeCloseTo(b.getX(j), 6);
            }
            expect(actual.uvs[i * 2]).toBeCloseTo(ref.attributes.uv.getX(j), 6);
            expect(actual.uvs[i * 2 + 1]).toBeCloseTo(
              ref.attributes.uv.getY(j),
              6,
            );
          }
      } finally {
        actual.dispose();
        ref.dispose();
      }
    }
  },
);

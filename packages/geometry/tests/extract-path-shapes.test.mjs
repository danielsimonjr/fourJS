import { expect, it } from "vitest";
import { Path, extractPathShapes, shapeGeometry } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

function ring(path, points) {
  path.moveTo(...points[0]);
  for (const p of points.slice(1)) path.lineTo(...p);
  path.lineTo(...points[0]);
}

function area(positions, indices) {
  let total = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const a = 3 * indices[i],
      b = 3 * indices[i + 1],
      c = 3 * indices[i + 2];
    const cross =
      (positions[b] - positions[a]) * (positions[c + 1] - positions[a + 1]) -
      (positions[c] - positions[a]) * (positions[b + 1] - positions[a + 1]);
    total += cross / 2;
  }
  return total;
}

it.each(["nonzero", "even-odd"])(
  "matches r187 nested shapes, holes, curved contours and sampled mesh area for %s",
  (rule) => {
    const native = new Path({ fillRule: rule });
    ring(native, [
      [15, 1],
      [17, 1],
      [17, 3],
      [15, 3],
    ]);
    ring(native, [
      [3, 3],
      [5, 3],
      [5, 5],
      [3, 5],
    ]);
    ring(native, [
      [2, 2],
      [2, 7],
      [7, 7],
      [7, 2],
    ]);
    ring(native, [
      [7.5, 7.5],
      [8, 7.5],
      [8, 8],
      [7.5, 8],
    ]);
    native.moveTo(0, 0);
    native.lineTo(10, 0);
    native.quadraticCurveTo(12, 5, 10, 10);
    native.cubicCurveTo(7, 12, 3, 12, 0, 10);
    native.lineTo(0, 0);
    native.moveTo(22, 0);
    native.ellipse(20, 0, 2, 1, 0, 0, Math.PI);
    native.lineTo(22, 0);
    for (const divisions of [2, 5, 12, 19]) {
      const groups = extractPathShapes(native, divisions);
      const ref = reference(`${rule} ${divisions}`);
      expect(groups.length).toBe(ref.shapes.length);
      const check = (actual, points) => {
        expect(actual.length).toBe(points.length);
        points.forEach(([x, y], i) => {
          expect(actual[i].x).toBeCloseTo(x, 11);
          expect(actual[i].y).toBeCloseTo(y, 11);
        });
      };
      ref.shapes.forEach(({ outline, holes }, i) => {
        check(groups[i].outline, outline);
        expect(groups[i].holes.length).toBe(holes.length);
        holes.forEach((h, j) => check(groups[i].holes[j], h));
      });
      const a = shapeGeometry(groups);
      expect(area(a.positions, a.indices)).toBeCloseTo(ref.area, 5);
    }
  },
);
it("ignores empty paths and rejects invalid sampling resolutions", () => {
  expect(extractPathShapes(new Path())).toEqual([]);
  for (const n of [0, NaN, 0.5, 65537])
    expect(() => extractPathShapes(new Path(), n)).toThrow(RangeError);
});

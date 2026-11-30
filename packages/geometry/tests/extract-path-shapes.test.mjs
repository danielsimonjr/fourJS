import { ShapePath, ShapeGeometry } from "three";
import { expect, it } from "vitest";
import { Path, extractPathShapes, shapeGeometry } from "../src/index.js";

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
    const native = new Path({ fillRule: rule }),
      oracle = new ShapePath();
    oracle.userData.style = {
      fillRule: rule === "even-odd" ? "evenodd" : rule,
    };
    for (const p of [native, oracle]) {
      ring(p, [
        [15, 1],
        [17, 1],
        [17, 3],
        [15, 3],
      ]);
      ring(p, [
        [3, 3],
        [5, 3],
        [5, 5],
        [3, 5],
      ]);
      ring(p, [
        [2, 2],
        [2, 7],
        [7, 7],
        [7, 2],
      ]);
      ring(p, [
        [7.5, 7.5],
        [8, 7.5],
        [8, 8],
        [7.5, 8],
      ]);
      p.moveTo(0, 0);
      p.lineTo(10, 0);
      p.quadraticCurveTo(12, 5, 10, 10);
      if (p === native) p.cubicCurveTo(7, 12, 3, 12, 0, 10);
      else p.bezierCurveTo(7, 12, 3, 12, 0, 10);
      p.lineTo(0, 0);
      p.moveTo(22, 0);
      if (p === native) p.ellipse(20, 0, 2, 1, 0, 0, Math.PI);
      else p.currentPath.absellipse(20, 0, 2, 1, 0, Math.PI, false, 0);
      p.lineTo(22, 0);
    }
    const ref = oracle.toShapes();
    for (const divisions of [2, 5, 12, 19]) {
      const groups = extractPathShapes(native, divisions);
      expect(groups.length).toBe(ref.length);
      const check = (actual, points) => {
        if (points[0].equals(points.at(-1))) points.pop();
        expect(actual.length).toBe(points.length);
        points.forEach((p, i) => {
          expect(actual[i].x).toBeCloseTo(p.x, 11);
          expect(actual[i].y).toBeCloseTo(p.y, 11);
        });
      };
      ref.forEach((shape, i) => {
        const { shape: outline, holes } = shape.extractPoints(divisions);
        check(groups[i].outline, outline);
        expect(groups[i].holes.length).toBe(holes.length);
        holes.forEach((h, j) => check(groups[i].holes[j], h));
      });
      const a = shapeGeometry(groups),
        b = new ShapeGeometry(ref, divisions);
      expect(area(a.positions, a.indices)).toBeCloseTo(
        area(b.attributes.position.array, b.index.array),
        5,
      );
    }
  },
);
it("ignores empty paths and rejects invalid sampling resolutions", () => {
  expect(extractPathShapes(new Path())).toEqual([]);
  for (const n of [0, NaN, 0.5, 65537])
    expect(() => extractPathShapes(new Path(), n)).toThrow(RangeError);
});

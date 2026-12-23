import { expect, it } from "vitest";
import {
  Path,
  samplePathContours,
  serializeThreePath,
  serializeThreeShape,
} from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

function compare(actual, expected) {
  // Evaluating a rotated ellipse by rotating its translated position can leave duplicate seam samples a few ulps apart.
  const unique = (points) =>
    points.filter(
      (p, i) =>
        !i || Math.hypot(p.x - points[i - 1].x, p.y - points[i - 1].y) > 1e-12,
    );
  const a = unique(actual),
    b = unique(expected);
  expect(a.length).toBe(b.length);
  a.forEach((p, i) => {
    expect(p.x).toBeCloseTo(b[i].x, 12);
    expect(p.y).toBeCloseTo(b[i].y, 12);
  });
}
it("restores editable line, quadratic, cubic and clockwise ellipse curves in r187", () => {
  const path = new Path()
    .moveTo(2, 1)
    .lineTo(4, 1)
    .quadraticCurveTo(6, 4, 8, 1)
    .cubicCurveTo(9, 0, 9, 3, 11, 2)
    .ellipse(12, 5, 2, 1, 0.4, 3, -1, true)
    .close();
  // What r187 holds after it loads the serialized path.
  const restored = reference("restored path");
  const written = serializeThreePath(path);
  expect(written.curves.map((c) => c.type)).toEqual([
    "LineCurve",
    "QuadraticBezierCurve",
    "CubicBezierCurve",
    "LineCurve",
    "EllipseCurve",
    "LineCurve",
  ]);
  for (const d of [4, 13])
    compare(samplePathContours(path, d)[0], restored.points[d]);
  // r187 continues the path from this point.
  expect(written.currentPoint).toEqual([2, 1]);
  expect(written).toEqual(restored.json);
});
it("writes explicit holes consumable by the r187 shape triangulator and native round-trip JSON conventions", () => {
  const native = new Path()
    .moveTo(0, 0)
    .lineTo(8, 0)
    .lineTo(8, 6)
    .lineTo(0, 6)
    .lineTo(0, 0)
    .close();
  const hole = new Path()
    .moveTo(2, 1)
    .lineTo(2, 4)
    .lineTo(5, 4)
    .lineTo(5, 1)
    .close();
  const json = serializeThreeShape("shape-identity", native, [hole]);
  // What r187 holds after it loads the serialized shape.
  const loaded = reference("restored shape");
  expect(json.uuid).toBe("shape-identity");
  expect(json).toEqual(loaded.json);
  compare(samplePathContours(native)[0], loaded.shape);
  compare(samplePathContours(hole)[0], loaded.hole);
  // r187 triangulates the same 39 square units from the loaded contours.
  const area = (points) =>
    points.reduce((sum, p, i) => {
      const q = points[(i + 1) % points.length];
      return sum + (p.x * q.y - q.x * p.y) / 2;
    }, 0);
  expect(
    Math.abs(area(samplePathContours(native)[0])) -
      Math.abs(area(samplePathContours(hole)[0])),
  ).toBe(39);
});
it("preserves moves without inventing connecting curves and handles empty or standalone arc records", () => {
  expect(serializeThreePath(new Path())).toEqual(reference("empty path"));
  const p = new Path()
    .moveTo(1, 2)
    .lineTo(3, 2)
    .moveTo(8, 9)
    .lineTo(12, 13)
    .moveTo(7, 4);
  expect(serializeThreePath(p)).toEqual(reference("moves"));
  const circle = new Path().arc(0, 0, 1, 0, 2 * Math.PI);
  expect(serializeThreePath(circle).curves).toHaveLength(1);
  expect(serializeThreeShape("empty", new Path()).holes).toEqual([]);
});

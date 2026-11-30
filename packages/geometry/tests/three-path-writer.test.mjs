import { Path as ReferencePath, Shape, ShapeGeometry } from "three";
import { expect, it } from "vitest";
import {
  Path,
  samplePathContours,
  serializeThreePath,
  serializeThreeShape,
} from "../src/index.js";

function reload(path) {
  return new ReferencePath().fromJSON(
    JSON.parse(JSON.stringify(serializeThreePath(path))),
  );
}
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
  const restored = reload(path);
  expect(restored.curves.map((c) => c.type)).toEqual([
    "LineCurve",
    "QuadraticBezierCurve",
    "CubicBezierCurve",
    "LineCurve",
    "EllipseCurve",
    "LineCurve",
  ]);
  for (const d of [4, 13])
    compare(restored.getPoints(d), samplePathContours(path, d)[0]);
  expect(restored.currentPoint.toArray()).toEqual([2, 1]);
  expect(restored.toJSON()).toEqual(serializeThreePath(path));
  restored.lineTo(6, -4);
  expect(restored.curves.at(-1).v1.toArray()).toEqual([2, 1]);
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
  const loaded = new Shape().fromJSON(JSON.parse(JSON.stringify(json)));
  expect(loaded.uuid).toBe("shape-identity");
  expect(loaded.toJSON()).toEqual(json);
  const { shape, holes } = loaded.extractPoints(8);
  compare(shape, samplePathContours(native)[0]);
  compare(holes[0], samplePathContours(hole)[0]);
  const geometry = new ShapeGeometry(loaded),
    pos = geometry.attributes.position,
    idx = geometry.index;
  let area = 0;
  for (let i = 0; i < idx.count; i += 3) {
    const a = idx.getX(i),
      b = idx.getX(i + 1),
      c = idx.getX(i + 2);
    area +=
      ((pos.getX(b) - pos.getX(a)) * (pos.getY(c) - pos.getY(a)) -
        (pos.getX(c) - pos.getX(a)) * (pos.getY(b) - pos.getY(a))) /
      2;
  }
  expect(area).toBe(39);
});
it("preserves moves without inventing connecting curves and handles empty or standalone arc records", () => {
  expect(reload(new Path()).toJSON()).toEqual(new ReferencePath().toJSON());
  const p = new Path()
    .moveTo(1, 2)
    .lineTo(3, 2)
    .moveTo(8, 9)
    .lineTo(12, 13)
    .moveTo(7, 4);
  const ref = new ReferencePath()
    .moveTo(1, 2)
    .lineTo(3, 2)
    .moveTo(8, 9)
    .lineTo(12, 13)
    .moveTo(7, 4);
  expect(serializeThreePath(p)).toEqual(ref.toJSON());
  const circle = new Path().arc(0, 0, 1, 0, 2 * Math.PI);
  expect(reload(circle).curves).toHaveLength(1);
  expect(serializeThreeShape("empty", new Path()).holes).toEqual([]);
});

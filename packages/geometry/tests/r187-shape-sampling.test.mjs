import { it, expect } from "vitest";
import * as T from "three";
import {
  Path,
  samplePathContours,
  appendPathSpline,
  appendRelativePathEllipse,
} from "../src/index.js";

function compare(actual, expected) {
  const unique = (points) =>
    points.filter(
      (p, i) =>
        i === 0 ||
        Math.hypot(p.x - points[i - 1].x, p.y - points[i - 1].y) > 1e-11,
    );
  const a = unique(actual),
    b = unique(expected);
  expect(a).toHaveLength(b.length);
  for (const [i, p] of a.entries()) {
    expect(p.x).toBeCloseTo(b[i].x, 10);
    expect(p.y).toBeCloseTo(b[i].y, 10);
  }
}

it("retains absolute arc centers and relative ellipse offsets across path copies", () => {
  const source = new T.Path();
  source.setFromPoints([
    new T.Vector2(1, 2),
    new T.Vector2(3, 4),
    new T.Vector2(5, 1),
  ]);
  source.absarc(8, 1, 3, Math.PI, Math.PI * 1.5);
  source.ellipse(2, 3, 1.2, 0.75, 0.3, 2, true, 0.6);
  const path = new Path()
    .moveTo(1, 2)
    .lineTo(3, 4)
    .lineTo(5, 1)
    .arc(8, 1, 3, Math.PI, Math.PI * 1.5);
  appendRelativePathEllipse(path, {
    x: 2,
    y: 3,
    radiusX: 1.2,
    radiusY: 0.75,
    startAngle: 0.3,
    endAngle: 2,
    clockwise: true,
    rotation: 0.6,
  });
  const copy = new T.Path();
  copy.copy(source);
  const native = path.clone();
  source.lineTo(10, 3);
  path.lineTo(4, 6);
  compare(samplePathContours(native, 8)[0], copy.getPoints(8));
});

it("preserves independent sampled hole paths and the enclosing shape", () => {
  const source = new T.Shape();
  source.moveTo(0, 0);
  source.lineTo(0, 8);
  source.lineTo(8, 8);
  source.lineTo(8, 0);
  source.lineTo(0, 0);
  const hole = new T.Path();
  hole.absarc(4, 4, 1, 0, 2 * Math.PI);
  source.holes.push(hole);
  const ref = new T.Shape();
  ref.copy(source);
  const shape = new Path()
    .moveTo(0, 0)
    .lineTo(0, 8)
    .lineTo(8, 8)
    .lineTo(8, 0)
    .close();
  const nativeHole = new Path().arc(4, 4, 1, 0, 2 * Math.PI);
  hole.lineTo(5, 6);
  const native = samplePathContours(nativeHole, 7)[0];
  compare(native, ref.getPointsHoles(7)[0]);
  const extracted = ref.extractPoints(7);
  compare(native, extracted.holes[0]);
  compare(samplePathContours(shape, 7)[0], extracted.shape);
});

it("joins quadratic, cubic and Catmull-Rom sections at their shared endpoints", () => {
  const ref = new T.ShapePath();
  ref.moveTo(0, 0);
  ref.quadraticCurveTo(1, 3, 2, 1);
  ref.bezierCurveTo(3, 5, 5, 4, 6, 3);
  ref.splineThru([new T.Vector2(7, 4), new T.Vector2(9, 1)]);
  const native = new Path()
    .moveTo(0, 0)
    .quadraticCurveTo(1, 3, 2, 1)
    .cubicCurveTo(3, 5, 5, 4, 6, 3);
  appendPathSpline(native, [
    { x: 7, y: 4 },
    { x: 9, y: 1 },
  ]);
  // Two cubic spans of the converted spline, each sampled with six divisions.
  const [q, cubic, spline] = ref.currentPath.curves;
  compare(samplePathContours(native, 6)[0], [
    ...q.getPoints(6),
    ...cubic.getPoints(6),
    ...spline.getPoints(12),
  ]);
});

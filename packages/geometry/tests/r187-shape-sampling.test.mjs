import { it, expect } from "vitest";
import {
  Path,
  samplePathContours,
  appendPathSpline,
  appendRelativePathEllipse,
} from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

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
  const native = path.clone();
  path.lineTo(4, 6);
  compare(samplePathContours(native, 8)[0], reference("copied path"));
});

it("preserves independent sampled hole paths and the enclosing shape", () => {
  const shape = new Path()
    .moveTo(0, 0)
    .lineTo(0, 8)
    .lineTo(8, 8)
    .lineTo(8, 0)
    .close();
  const nativeHole = new Path().arc(4, 4, 1, 0, 2 * Math.PI);
  const native = samplePathContours(nativeHole, 7)[0];
  compare(native, reference("sampled hole"));
  const extracted = reference("extracted shape");
  compare(native, extracted.hole);
  compare(samplePathContours(shape, 7)[0], extracted.shape);
});

it("joins quadratic, cubic and Catmull-Rom sections at their shared endpoints", () => {
  const native = new Path()
    .moveTo(0, 0)
    .quadraticCurveTo(1, 3, 2, 1)
    .cubicCurveTo(3, 5, 5, 4, 6, 3);
  appendPathSpline(native, [
    { x: 7, y: 4 },
    { x: 9, y: 1 },
  ]);
  // Two cubic spans of the converted spline, each sampled with six divisions.
  compare(samplePathContours(native, 6)[0], reference("joined curves"));
});

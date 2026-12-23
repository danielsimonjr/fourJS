import { expect, it } from "vitest";
import { Vector2 } from "@fourjs/math";
import {
  Path,
  appendPathSpline,
  samplePathContours,
  sampleSpacedPathPoints,
  type Point2D,
} from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

function matches(actual: readonly Point2D[], expected: readonly Point2D[]) {
  expect(actual).toHaveLength(expected.length);
  for (const [i, p] of actual.entries()) {
    expect(p.x).toBeCloseTo(expected[i].x, 10);
    expect(p.y).toBeCloseTo(expected[i].y, 10);
  }
}

it("samples joined and disconnected lines, quadratic and cubic curves and a rotated ellipse like r187", () => {
  const path = new Path()
    .moveTo(0, 0)
    .lineTo(1, 1)
    .lineTo(1, 1)
    .quadraticCurveTo(1, 3, 4, 6)
    .cubicCurveTo(2, -5, 3, 9, 2, 5)
    .ellipse(2, 5, 3, 1, 0.7, 0.25, 4);
  path.close().lineTo(1, 2).moveTo(8, 8);
  const [curve, line, ...rest] = samplePathContours(path, 7);
  matches(curve, reference("joined curves"));
  matches(line, [
    { x: 0, y: 0 },
    { x: 1, y: 2 },
  ]);
  expect(rest).toEqual([]);
});

it("preserves the r187 spline, including repeated knots, inside editable Bézier commands", () => {
  const knots = [
    new Vector2(2, -3),
    new Vector2(2, -3),
    new Vector2(-4, 0),
    new Vector2(5, 2),
  ];
  const path = appendPathSpline(new Path(), knots);
  const [points] = samplePathContours(path, 12);
  // r187 Path.splineThru from the origin, and the same knots in a SplineCurve.
  matches(points, reference("spline through knots"));
  matches(points, reference("spline points"));
  const continued = appendPathSpline(new Path().moveTo(6, 3).lineTo(-1, 2), [
    new Vector2(3, 4),
  ]);
  expect(samplePathContours(continued)[0].at(-1)).toEqual({ x: 3, y: 4 });
});

it("assigns nested rings to the same shapes as the r187 nonzero and evenodd rules", () => {
  for (const fillRule of ["nonzero", "even-odd"] as const) {
    const path = new Path({ fillRule });
    for (const radius of [3, 1, 5])
      path
        .moveTo(-radius, -radius)
        .lineTo(radius, -radius)
        .lineTo(radius, radius)
        .lineTo(-radius, radius)
        .lineTo(-radius, -radius)
        .close();
    const native = path
      .fillRings()
      .map((r) => r.holes.length)
      .sort((a, b) => a - b);
    // Hole counts of three r187 ShapePath.toShapes
    expect(native).toEqual(fillRule === "even-odd" ? [0, 1] : [0]);
  }
});

it("rejects invalid subdivision counts and knots before modifying the path", () => {
  const path = new Path();
  for (const count of [0, 1.5, 65537])
    expect(() => samplePathContours(path, count)).toThrow(RangeError);
  expect(() => appendPathSpline(path, [])).toThrow(RangeError);
  expect(() => appendPathSpline(path, [{ x: 1, y: NaN }])).toThrow(RangeError);
  expect(() => appendPathSpline(path, [{ x: Infinity, y: 1 }])).toThrow(
    RangeError,
  );
  expect(samplePathContours(path)).toEqual([]);
});

it("attaches a hole across two nested contours with no fill-state change", () => {
  const path = new Path();
  for (const [radius, direction] of [
    [4, 1],
    [2, -1],
    [5, 1],
    [1, -1],
  ]) {
    const x = radius * direction;
    path
      .moveTo(-x, -radius)
      .lineTo(x, -radius)
      .lineTo(x, radius)
      .lineTo(-x, radius)
      .lineTo(-x, -radius);
  }
  const regions = path.fillRings();
  expect(regions).toHaveLength(1);
  // The only hole of three r187 ShapePath.toShapes
  matches(regions[0].holes[0], [
    { x: 1, y: -1 },
    { x: -1, y: -1 },
    { x: -1, y: 1 },
    { x: 1, y: 1 },
  ]);
});

it("samples r187 cumulative arc length across unequal curves and the closing edge", () => {
  const p = new Path()
    .moveTo(0, 0)
    .lineTo(2, 0)
    .quadraticCurveTo(5, 10, 10, 0)
    .cubicCurveTo(12, 1, 14, 3, 14, 5);
  for (const closed of [false, true]) {
    if (closed) p.close();
    const actual = sampleSpacedPathPoints(p, 25, {
      tolerance: 1e-6,
      autoClose: closed,
    });
    const expected = reference<Point2D[]>(`spaced closed=${closed}`);
    expect(actual.length).toBe(expected.length);
    for (const [i, v] of actual.entries()) {
      expect(Math.hypot(v.x - expected[i].x, v.y - expected[i].y)).toBeLessThan(
        0.0002,
      );
    }
    if (closed) expect(actual.at(-1)).toBe(actual[0]);
  }
});
it("handles discontinuous paths, default divisions and invalid distance-sampling input", () => {
  const path = new Path().moveTo(0, 0).lineTo(1, 0).moveTo(10, 0).lineTo(13, 0);
  expect(sampleSpacedPathPoints(path, 4).map((p) => p.x)).toEqual([
    0, 10, 11, 12, 13,
  ]);
  expect(sampleSpacedPathPoints(path)).toHaveLength(41);
  expect(() => sampleSpacedPathPoints(path, -1)).toThrow(RangeError);
  expect(() => sampleSpacedPathPoints(new Path())).toThrow(RangeError);
});

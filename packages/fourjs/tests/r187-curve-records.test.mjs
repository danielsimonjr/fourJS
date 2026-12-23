import { it, expect } from "vitest";
import { Path } from "@fourjs/geometry";
import { Vector3 } from "@fourjs/math";
import {
  ParametricTrajectory,
  ArcLengthPath,
  CubicBezierTrajectory,
} from "@fourjs/motion";
import { curvePath } from "../src/three-tube.js";
import { sampleCurve } from "../src/three-shape.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

// Reference points are component arrays.
function compare(actual, ref, precision = 8) {
  for (const [i, value] of ref.entries())
    expect(actual[["x", "y", "z"][i]]).toBeCloseTo(value, precision);
}
const FRACTIONS = [0, 0.18, 0.25, 0.7, 0.97, 1];
it("rebuilds parameter distances and tangents after an authored curve changes", () => {
  let height = 1;
  const section = new ParametricTrajectory({
    duration: 1,
    position: (t, out) => out.set(t, t * t * height, 2 * t),
  });
  const native = new ArcLengthPath([section], 32);
  for (height of [1, 4]) {
    // An r187 Curve with 32 arc length divisions.
    const { lengths, regular, spaced, parameters, tangents } = reference(
      `edited curve with height ${height}`,
    );
    native.updateArcLengths();
    expect(lengths).toHaveLength(33);
    expect(native.length).toBeCloseTo(lengths.at(-1), 10);
    lengths.forEach((d, i) =>
      expect(native.locateDistance(d).time).toBeCloseTo(i / 32, 10),
    );
    for (let i = 0; i <= 12; i++) {
      const u = i / 12;
      compare(section.samplePosition(u), regular[i]);
      compare(native.getPointAt(u), spaced[i]);
      expect(native.locateDistance(native.length * u).time).toBeCloseTo(
        parameters[i],
        10,
      );
      if (i > 0 && i < 12)
        compare(section.sampleVelocity(u).normalize(), tangents[i]);
    }
  }
});

it("decodes independent 3D line, Bézier and Catmull-Rom copies to native distance samplers", () => {
  // Each document comes from toJSON on a copied r187 curve.
  for (const type of [
    "LineCurve3",
    "QuadraticBezierCurve3",
    "CubicBezierCurve3",
    "CatmullRomCurve3",
  ]) {
    const { document, length, points, tangents } = reference(type);
    const native = curvePath(document);
    expect(native.length).toBeCloseTo(length, 8);
    for (const [i, t] of FRACTIONS.entries()) {
      compare(native.getPointAt(t), points[i]);
      compare(native.getTangentAt(t), tangents[i], 4);
    }
  }
  const { document, points, spaced, tangents, spacedTangents } = reference(
    "LineCurve3 parameters",
  );
  const native = curvePath(document);
  for (const [i, u] of [0, 0.3, 1].entries()) {
    compare(native.getPointAt(u), points[i]);
    compare(native.getPointAt(u), spaced[i]);
    compare(native.getTangentAt(u), tangents[i]);
    compare(native.getTangentAt(u), spacedTangents[i]);
  }
});

it("samples r187 editable 2D shape records before triangulation", () => {
  const line = reference("LineCurve");
  const native = new Path().moveTo(-2, 3).lineTo(1, -2);
  for (const [i, u] of [0, 0.35, 1].entries()) {
    compare(native.pointAt(u), line.points[i]);
    compare(native.pointAt(u), line.spaced[i]);
    compare(native.tangentAt(u), line.tangents[i]);
    compare(native.tangentAt(u), line.spacedTangents[i]);
  }
  const div = 7;
  // Sample counts follow three r187 Path.getPoints: a spline has `div` samples
  // for each control point, and an ellipse has twice as many as a Bézier.
  for (const [type, count] of [
    ["QuadraticBezierCurve", div],
    ["CubicBezierCurve", div],
    ["SplineCurve", 4 * div],
    ["EllipseCurve", 2 * div],
  ]) {
    const { document, points } = reference(type);
    const samples = sampleCurve(document, div);
    expect(samples.length).toBeGreaterThan(div);
    samples.forEach((p, i) => compare(p, points[i]));
  }
});

it("rebuilds a composite sampler on section changes and distinguishes parameter and distance samples", () => {
  const { document, points } = reference("composite");
  const straight = curvePath(document.curves[0]),
    curved = CubicBezierTrajectory.fromQuadratic({
      p0: new Vector3().fromArray(document.curves[1].v0),
      p1: new Vector3().fromArray(document.curves[1].v1),
      p2: new Vector3().fromArray(document.curves[1].v2),
      duration: 1,
    });
  expect(points).toHaveLength(8);
  compare(straight.getPointAt(0), points[0]);
  compare(straight.getPointAt(1), points[1]);
  for (let i = 0; i <= 6; i++)
    compare(curved.samplePosition(i / 6), points[i + 1]);
  // Move the end of the line to x = 0 and measure again.
  const middle = () =>
    curvePath(document, "extrusion").getPointAt(0.5).toArray();
  const before = middle();
  document.curves[0].v1[0] = 0;
  expect(middle()).not.toEqual(before);
  const sampler = curvePath(document, "extrusion");
  reference("composite after the edit").forEach((p, i) =>
    compare(sampler.getPointAt(i / 10), p),
  );
});

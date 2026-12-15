import * as T from "three";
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

function compare(actual, ref, precision = 8) {
  for (const axis of ref.isVector3 ? ["x", "y", "z"] : ["x", "y"])
    expect(actual[axis]).toBeCloseTo(ref[axis], precision);
}
function check3D(json, reference) {
  const native = curvePath(json);
  expect(native.length).toBeCloseTo(reference.getLength(), 8);
  for (const t of [0, 0.18, 0.25, 0.7, 0.97, 1]) {
    compare(native.getPointAt(t), reference.getPointAt(t));
    compare(native.getTangentAt(t), reference.getTangentAt(t), 4);
  }
}

it("rebuilds parameter distances and tangents after an authored curve changes", () => {
  let height = 1;
  const source = new T.Curve();
  source.arcLengthDivisions = 32;
  const copy = new T.Curve();
  copy.copy(source);
  const ref = new T.Curve();
  ref.fromJSON(copy.toJSON());
  const clone = ref.clone();
  source.arcLengthDivisions = 8;
  ref.getPoint = (t) => new T.Vector3(t, t * t * height, 2 * t);
  const section = new ParametricTrajectory({
    duration: 1,
    position: (t, out) => out.set(t, t * t * height, 2 * t),
  });
  const native = new ArcLengthPath([section], 32);
  for (height of [1, 4]) {
    ref.updateArcLengths();
    native.updateArcLengths();
    const lengths = ref.getLengths();
    expect(lengths).toHaveLength(clone.arcLengthDivisions + 1);
    expect(native.length).toBeCloseTo(lengths.at(-1), 10);
    lengths.forEach((d, i) =>
      expect(native.locateDistance(d).time).toBeCloseTo(i / 32, 10),
    );
    const regular = ref.getPoints(12),
      spaced = ref.getSpacedPoints(12);
    for (let i = 0; i <= 12; i++) {
      const u = i / 12;
      compare(section.samplePosition(u), regular[i]);
      compare(native.getPointAt(u), spaced[i]);
      expect(native.locateDistance(native.length * u).time).toBeCloseTo(
        ref.getUtoTmapping(u),
        10,
      );
      if (i > 0 && i < 12)
        compare(section.sampleVelocity(u).normalize(), ref.getTangent(u));
    }
  }
});

it("decodes independent 3D line, Bézier and Catmull-Rom copies to native distance samplers", () => {
  const a = new T.Vector3(-2, 3, 0.25),
    b = new T.Vector3(1, -2, 0.5),
    c = new T.Vector3(3, 4, 2),
    d = new T.Vector3(5, 1, 1);
  const line = new T.LineCurve3(),
    q = new T.QuadraticBezierCurve3(),
    cubic = new T.CubicBezierCurve3(),
    s = new T.CatmullRomCurve3();
  line.copy(new T.LineCurve3(a, b));
  q.copy(new T.QuadraticBezierCurve3(a, b, c));
  cubic.copy(new T.CubicBezierCurve3(a, b, c, d));
  s.copy(new T.CatmullRomCurve3([a, b, c, d], false, "chordal"));
  const lineDoc = line.toJSON(),
    qDoc = q.toJSON(),
    cubicDoc = cubic.toJSON(),
    sDoc = s.toJSON();
  line.v1.setScalar(5);
  q.v0.setScalar(5);
  cubic.v0.setScalar(5);
  s.points[0].setScalar(5);
  const straight = new T.LineCurve3(),
    quadratic = new T.QuadraticBezierCurve3(),
    bezier = new T.CubicBezierCurve3(),
    spline = new T.CatmullRomCurve3();
  straight.fromJSON(lineDoc);
  quadratic.fromJSON(qDoc);
  bezier.fromJSON(cubicDoc);
  spline.fromJSON(sDoc);
  for (const [doc, ref] of [
    [lineDoc, straight],
    [qDoc, quadratic],
    [cubicDoc, bezier],
    [sDoc, spline],
  ])
    check3D(doc, ref);
  const native = curvePath(lineDoc);
  for (const u of [0, 0.3, 1]) {
    compare(native.getPointAt(u), straight.getPoint(u));
    compare(native.getPointAt(u), straight.getPointAt(u));
    compare(native.getTangentAt(u), straight.getTangent(u));
    compare(native.getTangentAt(u), straight.getTangentAt(u));
  }
});

it("samples r187 editable 2D shape records before triangulation", () => {
  const a = new T.Vector2(-2, 3),
    b = new T.Vector2(1, -2),
    c = new T.Vector2(3, 4),
    d = new T.Vector2(5, 1);
  const line = new T.LineCurve(),
    q = new T.QuadraticBezierCurve(),
    cubic = new T.CubicBezierCurve(),
    s = new T.SplineCurve(),
    e = new T.EllipseCurve();
  line.copy(new T.LineCurve(a, b));
  q.copy(new T.QuadraticBezierCurve(a, b, c));
  cubic.copy(new T.CubicBezierCurve(a, b, c, d));
  s.copy(new T.SplineCurve([a, b, c, d]));
  e.copy(new T.EllipseCurve(1, 2, 3, 2, 0.1, 1.6, true, 0.6));
  const lineDoc = line.toJSON(),
    qDoc = q.toJSON(),
    cubicDoc = cubic.toJSON(),
    sDoc = s.toJSON(),
    eDoc = e.toJSON();
  const straight = new T.LineCurve(),
    quadratic = new T.QuadraticBezierCurve(),
    bezier = new T.CubicBezierCurve(),
    spline = new T.SplineCurve(),
    ellipse = new T.EllipseCurve();
  straight.fromJSON(lineDoc);
  quadratic.fromJSON(qDoc);
  bezier.fromJSON(cubicDoc);
  spline.fromJSON(sDoc);
  ellipse.fromJSON(eDoc);
  const native = new Path().moveTo(a.x, a.y).lineTo(b.x, b.y);
  for (const u of [0, 0.35, 1]) {
    compare(native.pointAt(u), straight.getPoint(u));
    compare(native.pointAt(u), straight.getPointAt(u));
    compare(native.tangentAt(u), straight.getTangent(u));
    compare(native.tangentAt(u), straight.getTangentAt(u));
  }
  const div = 7;
  sampleCurve(qDoc, div).forEach((p, i) =>
    compare(p, quadratic.getPoint(i / div)),
  );
  sampleCurve(cubicDoc, div).forEach((p, i) =>
    compare(p, bezier.getPoint(i / div)),
  );
  sampleCurve(sDoc, div).forEach((p, i) =>
    compare(p, spline.getPoint(i / (4 * div))),
  );
  sampleCurve(eDoc, div).forEach((p, i) =>
    compare(p, ellipse.getPoint(i / (2 * div))),
  );
});

it("rebuilds a composite sampler on section changes and distinguishes parameter and distance samples", () => {
  const a = new T.Vector3(-2, 3, 0.25),
    b = new T.Vector3(1, -2, 0.5),
    c = new T.Vector3(3, 4, 2),
    d = new T.Vector3(5, 1, 1);
  const original = new T.CurvePath();
  original.add(new T.LineCurve3(a, b));
  original.add(new T.QuadraticBezierCurve3(b, c, d));
  const source = new T.CurvePath();
  source.copy(original);
  original.curves[0].v1.setScalar(77);
  const doc = source.toJSON();
  const ref = new T.CurvePath();
  ref.fromJSON(doc);
  const straight = curvePath(doc.curves[0]),
    curved = CubicBezierTrajectory.fromQuadratic({
      p0: new Vector3().fromArray(doc.curves[1].v0),
      p1: new Vector3().fromArray(doc.curves[1].v1),
      p2: new Vector3().fromArray(doc.curves[1].v2),
      duration: 1,
    });
  const points = ref.getPoints(6);
  expect(points).toHaveLength(8);
  compare(straight.getPointAt(0), points[0]);
  compare(straight.getPointAt(1), points[1]);
  for (let i = 0; i <= 6; i++)
    compare(curved.samplePosition(i / 6), points[i + 1]);
  const old = ref.getLength();
  ref.curves[0].v1.x = doc.curves[0].v1[0] = 0;
  ref.curves[0].updateArcLengths();
  ref.updateArcLengths();
  expect(ref.getLength()).not.toBe(old);
  const sampler = curvePath(doc, "extrusion");
  ref
    .getSpacedPoints(10)
    .forEach((p, i) => compare(sampler.getPointAt(i / 10), p));
});

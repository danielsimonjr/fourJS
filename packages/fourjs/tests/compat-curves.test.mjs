import { Vector3 as NativeVector3 } from "@fourjs/math";
import { expect, it } from "vitest";
import { recorded } from "../../../tools/reference/recorded.mjs";
import {
  ArcCurve,
  CatmullRomCurve3,
  CubicBezierCurve,
  CubicBezierCurve3,
  Curve,
  CurvePath,
  EllipseCurve,
  LineCurve,
  LineCurve3,
  QuadraticBezierCurve,
  QuadraticBezierCurve3,
  SplineCurve,
} from "../src/compat/curves.js";
import { Vector2, Vector3 } from "../src/compat/math.js";
import { TubeGeometry } from "../src/compat/geometry.js";
import { Shape, ExtrudeGeometry } from "../src/compat/shapes.js";

function curveFromJSON(record) {
  return new CurvePath().fromJSON({ curves: [record] }).curves[0];
}

const reference = (test) => recorded(new URL("../../" + test, import.meta.url));
const trajectories = reference("motion/tests/arc-length-path.test.ts");
const cardinal = reference("motion/tests/cardinal-path.test.ts");
const controls = [
  new Vector3(-2, 0, 1),
  new Vector3(0, 4, -2),
  new Vector3(1, 3, 1),
  new Vector3(5, 1, 3),
  new Vector3(8, 2, -1),
];

function matches(point, expected, digits = 10) {
  expect(point.x).toBeCloseTo(expected.x, digits);
  expect(point.y).toBeCloseTo(expected.y, digits);
  if ("z" in expected) expect(point.z).toBeCloseTo(expected.z, digits);
}

it("matches r187 parameter and cumulative distance sampling across Bézier sections", () => {
  const r = trajectories.inOrder("traverses quadratic and cubic Béziers");
  const [a, b, c, d, e] = controls;
  const q = new QuadraticBezierCurve3(a, b, c),
    cubic = new CubicBezierCurve3(c, d, b, e);
  const path = new CurvePath().add(q).add(cubic);
  expect(path.getLength()).toBeCloseTo(r("getLength"), 10);
  const out = new Vector3();
  for (let i = 0; i <= 32; i++) {
    const t = i / 32;
    matches(q.getPoint(t), r("getPoint"));
    matches(cubic.getPoint(t), r("c.getPoint"));
    expect(path.getPoint(t, out)).toBe(out);
    matches(out, r("reference.getPoint"));
  }
  const tube = new TubeGeometry(cubic, 8, 1, 4);
  expect(tube.getAttribute("position").count).toBe(45);
  tube.dispose();
});

it("supports custom curves, cached lengths, distance inversion and transported frames", () => {
  class Polynomial extends Curve {
    getPoint(t, out = new Vector3()) {
      return out.set(t * t, 1 - t, t * t * t);
    }
  }
  const r = trajectories.inOrder("Curve distance mapping for a nonuniform");
  const curve = new Polynomial();
  expect(curve.getLength()).toBeCloseTo(r("getLength"), 12);
  const lengths = curve.getLengths();
  expect(curve.getLengths()).toBe(lengths);
  expect(curve.getUtoTmapping(1, 0)).toBe(0);
  expect(curve.getUtoTmapping(0, lengths[120])).toBe(0.6);
  for (const u of [0, 0.05, 0.25, 0.5, 0.9, 1])
    matches(curve.getPointAt(u), r("getPointAt"));
  expect(curve.getPoints()).toHaveLength(6);
  expect(curve.getSpacedPoints(10)[5]).toEqual(curve.getPointAt(0.5));
  const out = new Vector3();
  expect(curve.getTangentAt(0.25, out)).toBe(out);
  expect(out.length()).toBeCloseTo(1, 12);
  for (const path of [curve, new EllipseCurve()]) {
    const frames = path.computeFrenetFrames(8, path !== curve);
    expect(frames.tangents).toHaveLength(9);
    for (const [i, t] of frames.tangents.entries()) {
      expect(t).toBeInstanceOf(Vector3);
      expect(t.dot(frames.normals[i])).toBeCloseTo(0, 10);
      expect(t.dot(frames.binormals[i])).toBeCloseTo(0, 10);
    }
  }
});

it("updates distances after live edits and closes both 2D and 3D paths just once", () => {
  const r = trajectories.inOrder("updates cumulative section lengths");
  const [a, b, c] = controls;
  const path = new CurvePath()
    .add(new LineCurve3(a, b))
    .add(new LineCurve3(b, c))
    .closePath()
    .closePath();
  expect(path.curves).toHaveLength(3);
  expect(path.curves[2].isLineCurve3).toBe(true);
  for (const length of path.getCurveLengths())
    expect(length).toBeCloseTo(r("getCurveLengths"), 10);
  for (const t of [0, 0.3, 0.6, 0.85, 1])
    matches(path.getPoint(t), r("getPoint"));
  const line = new LineCurve(new Vector2(), new Vector2(3, 4));
  const flat = new CurvePath().add(line);
  expect(flat.getLength()).toBeCloseTo(5, 12);
  line.v2.set(0, 2);
  flat.updateArcLengths();
  expect(flat.getLength()).toBeCloseTo(2, 12);
  expect(line.getTangentAt(0.3)).toEqual(new Vector2(0, 1));
  const out = new Vector2();
  expect(line.getPointAt(0.75, out)).toBe(out);
  expect(out.y).toBe(1.5);
  flat.autoClose = true;
  expect(flat.getPoints()).toEqual([line.v1, line.v2, line.v1]);
  expect(flat.getSpacedPoints()).toHaveLength(42);
  flat.closePath().closePath();
  expect(flat.curves[1].isLineCurve).toBe(true);
  expect(flat.getPoints()).toHaveLength(3);
  expect(flat.getSpacedPoints(4)).toEqual(
    [0, 1, 2, 1, 0, 0].map((y) => new Vector2(0, y)),
  );
  expect(new CurvePath().add(new LineCurve()).getPoint(0.5)).toEqual(
    new Vector2(),
  );
});

it("restores r187 editable planar sections with rotated ellipses and joined endpoints", () => {
  const { json, points } = reference(
    "geometry/tests/three-path-writer.test.mjs",
  )("restored path");
  const path = new CurvePath().fromJSON(json);
  expect(path.toJSON().curves).toEqual(json.curves);
  // Ignore rounding differences near the seam of a rotated ellipse.
  const unique = (values) =>
    values.filter(
      (p, i) =>
        !i || Math.hypot(p.x - values[i - 1].x, p.y - values[i - 1].y) > 1e-12,
    );
  for (const n of [4, 13]) {
    const actual = unique(path.getPoints(n)),
      expected = unique(points[n]);
    expect(actual).toHaveLength(expected.length);
    actual.forEach((v, i) => matches(v, expected[i]));
  }
});

it("distinguishes zero, full, clockwise and counterclockwise sweeps", () => {
  const arc = (end, clockwise = true) =>
    new ArcCurve(1, 2, 3, 0, end, clockwise);
  matches(arc(0).getPoint(1), new Vector2(4, 2));
  matches(arc(4 * Math.PI).getPoint(0.25), new Vector2(1, -1));
  matches(arc(-Math.PI, false).getPoint(0.5), new Vector2(1, 5));
  matches(arc(Math.PI).getPoint(0.5), new Vector2(1, -1));
  expect(arc(Number.EPSILON, false).getPoint(1).y).toBeGreaterThan(2);
});

it("retains r187 2D knot repetition and path spline sampling density", () => {
  const expected = reference("geometry/tests/path-points.test.ts")(
    "spline points",
  );
  const knots = [
    [0, 0],
    [2, -3],
    [2, -3],
    [-4, 0],
    [5, 2],
  ].map(([x, y]) => new Vector2(x, y));
  const curve = new SplineCurve(knots),
    samples = curve.getPoints(48);
  expect(samples).toHaveLength(expected.length);
  samples.forEach((v, i) => matches(v, expected[i]));
  const recordedSpline = reference("fourjs/tests/r187-curve-records.test.mjs")(
    "SplineCurve",
  );
  const path = new CurvePath().add(
    new SplineCurve().fromJSON(recordedSpline.document),
  );
  const outline = path.getPoints(7);
  expect(outline).toHaveLength(recordedSpline.points.length);
  outline.forEach((v, i) =>
    matches(v, new Vector2(...recordedSpline.points[i])),
  );
});

for (const mode of ["uniform", "centripetal", "chordal"]) {
  for (const closed of [false, true]) {
    it(`matches r187 ${mode} spatial splines, closed=${closed}`, () => {
      const points = [
        new Vector3(-2, 1, 4),
        new Vector3(0, 2, 6),
        new Vector3(0, 2, 6),
        new Vector3(5, -3, 0),
        new Vector3(7, 4, 2),
      ];
      const r = cardinal.inOrder(
        `matches r187 ${mode} positions and derivatives with closed=${closed}`,
      );
      const curve = new CatmullRomCurve3(
        points,
        closed,
        mode === "uniform" ? "catmullrom" : mode,
        0.83,
      );
      for (let i = 0; i <= 40; i++)
        matches(curve.getPoint(i / 40), r("getPoint"));
      points[0].x = 10;
      expect(curve.getPoint(0).x).toBe(10);
    });
  }
}

it("clones and serializes each curve without sharing control vectors or cached lengths", () => {
  const [a, b, c, d] = controls;
  const p = new Vector2(1, 2),
    q = new Vector2(-1, -3);
  const nested = new CurvePath().add(new CurvePath().add(new LineCurve(p, q)));
  expect(nested.getSpacedPoints(2)).toHaveLength(3);
  nested.autoClose = true;
  expect(nested.getPoints()).toEqual([p, q, p]);
  for (const curve of [
    new LineCurve(p, q),
    new LineCurve3(a, b),
    new QuadraticBezierCurve(p, q, p),
    new QuadraticBezierCurve3(a, b, c),
    new CubicBezierCurve(p, q, p, q),
    new CubicBezierCurve3(a, b, c, d),
    new ArcCurve(1, -1, 3, 1, 3, true),
    new EllipseCurve(1, 2, 3, 4, 0, 2, true, 3),
    new SplineCurve([p, q]),
    new CatmullRomCurve3([a, b, c], true, "chordal", 0.9),
    nested,
  ]) {
    curve.arcLengthDivisions = 8;
    const json = JSON.parse(JSON.stringify(curve));
    const lengths = curve.getLengths();
    for (const copy of [curve.clone(), curveFromJSON(json)]) {
      expect(copy.isCurve).toBe(true);
      expect(copy["is" + curve.type]).toBe(true);
      expect(copy.toJSON()).toEqual(json);
      expect(copy.getLengths()).not.toBe(lengths);
      matches(copy.getPoint(0.4), curve.getPoint(0.4));
      if (curve.points) expect(copy.points[0]).not.toBe(curve.points[0]);
      if (curve.v1) expect(copy.v1).not.toBe(curve.v1);
      if (curve.curves) expect(copy.curves[0]).not.toBe(curve.curves[0]);
    }
  }
  const defaults = curveFromJSON({
    type: "CatmullRomCurve3",
    points: [
      [0, 0, 0],
      [1, 1, 1],
    ],
  });
  expect(defaults.tension).toBe(0.5);
  matches(defaults.getPoint(0.5), new Vector3(0.5, 0.5, 0.5));
  expect(curveFromJSON({ type: "ArcCurve" })).toEqual(new ArcCurve());
});

it("rejects invalid and over-budget records without interpreting arbitrary class names", () => {
  const empty = new CurvePath().closePath();
  expect(empty.getLength()).toBe(0);
  expect(empty.getSpacedPoints()).toEqual([]);
  for (const curve of [empty, new SplineCurve(), new CatmullRomCurve3()]) {
    expect(() => curve.getPoint(0)).toThrow(RangeError);
  }
  const cycle = { type: "CurvePath", curves: [] };
  cycle.curves.push(cycle);
  for (const entry of [
    null,
    {},
    { type: "__proto__" },
    cycle,
    { type: "CurvePath", curves: [], arcLengthDivisions: 0 },
    {
      type: "CurvePath",
      curves: [{ type: "LineCurve", arcLengthDivisions: 1_000_000 }],
    },
    { type: "CatmullRomCurve3", points: [], curveType: "uniform" },
    { type: "SplineCurve", points: new Array(100_001) },
    { type: "SplineCurve" },
    { type: "LineCurve", v1: [1, 2, 3], v2: [1, 2] },
    { type: "LineCurve", v1: [NaN, 1], v2: [1, 2] },
  ])
    expect(() => curveFromJSON(entry)).toThrow();
  expect(() =>
    new CurvePath().add(new EllipseCurve()).getPoints(600_000),
  ).toThrow(RangeError);
  expect(() => new ArcCurve().getLengths(0.5)).toThrow(RangeError);
});

it("preserves the depth of native vectors from scene transforms", () => {
  const a = new NativeVector3(0, 1, 2),
    b = new NativeVector3(0, 1, 6);
  const line = new LineCurve3(a, b);
  expect(line.getLength()).toBeCloseTo(4, 12);
  expect(line.getPoint(0.5).z).toBe(4);
  expect(line.getTangent(0.25).z).toBe(1);
  const path = new CurvePath().add(line).closePath();
  expect(path.curves[1].isLineCurve3).toBe(true);
  expect(path.getLength()).toBeCloseTo(8, 12);
});

const [a, b, c, d] = controls;
for (const path of [
  new LineCurve3(a, b),
  new QuadraticBezierCurve3(a, b, c),
  new CubicBezierCurve3(a, b, c, d),
  new CatmullRomCurve3(controls),
  new CurvePath()
    .add(new LineCurve3(a, b))
    .add(new QuadraticBezierCurve3(b, c, d)),
]) {
  it(`sweeps a tube along an editable ${path.type}`, () => {
    const tube = new TubeGeometry(path, 8, 0.125, 4);
    const positions = tube.getAttribute("position");
    expect(positions.count).toBe(45);
    for (let i = 0; i <= 8; i++) {
      const center = new Vector3();
      for (let j = 0; j < 4; j++) {
        const k = 5 * i + j;
        center.add(
          new Vector3(positions.getX(k), positions.getY(k), positions.getZ(k)),
        );
      }
      matches(center.scale(0.25), path.getPointAt(i / 8), 5);
    }
    expect(tube.toJSON().path).toEqual(path.toJSON());
    tube.dispose();
  });
  it(`extrudes an authored shape along an editable ${path.type}`, () => {
    const shape = new Shape([
      new Vector2(),
      new Vector2(0.1, 0),
      new Vector2(0, 0.25),
    ]);
    const options = { steps: 6, extrudePath: path, bevelEnabled: false };
    const extruded = new ExtrudeGeometry(shape, options);
    expect(extruded.getAttribute("position").count).toBeGreaterThan(0);
    const json = extruded.toJSON();
    expect(json.options.extrudePath).toEqual(path.toJSON());
    expect(options.extrudePath).toBe(path);
    const restored = ExtrudeGeometry.fromJSON(json, { [shape.uuid]: shape });
    expect(restored.getAttribute("position").array).toEqual(
      extruded.getAttribute("position").array,
    );
    restored.dispose();
    extruded.dispose();
  });
}

it("uses one frame pass for custom curves and saves a plain mesh with no executable path", () => {
  let samples = 0;
  class Helix extends Curve {
    getPoint(t, out = new Vector3()) {
      return out.set(Math.cos(t), Math.sin(t), t);
    }
    getTangentAt(t, out = new Vector3()) {
      samples++;
      return out.set(-Math.sin(t), Math.cos(t), 1).normalize();
    }
  }
  const path = new Helix();
  const tube = new TubeGeometry(path, 6, 0.2, 5);
  expect(samples).toBe(7);
  expect(tube.tangents).toHaveLength(7);
  expect(tube.parameters.path).toBe(path);
  expect(tube.normals[0]).toBeInstanceOf(Vector3);
  for (const [i, t] of tube.tangents.entries()) {
    expect(t.dot(tube.normals[i])).toBeCloseTo(0, 12);
    expect(t.dot(tube.binormals[i])).toBeCloseTo(0, 12);
  }
  const clone = tube.clone();
  expect(clone.normals).toEqual(tube.normals);
  expect(clone.normals[1]).not.toBe(tube.normals[1]);
  const json = tube.toJSON();
  expect(json.type).toBe("BufferGeometry");
  expect(json.uuid).toBe(tube.uuid);
  expect(json.path).toBeUndefined();
  expect(json.data.attributes.position.array).toEqual([
    ...tube.getAttribute("position").array,
  ]);
  expect(samples).toBe(7);
  expect(() => new TubeGeometry(path, 1000, 1, 1000)).toThrow(/vertex limit/);
  path.arcLengthDivisions = 1_000_001;
  expect(() => new TubeGeometry(path, 3)).toThrow(/resolution/);
  expect(() => new TubeGeometry(new ArcCurve())).toThrow(RangeError);
  clone.dispose();
  tube.dispose();
});

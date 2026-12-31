import { expect, it } from "vitest";
import {
  CurvePath,
  EllipseCurve,
  LineCurve,
  Path,
  Shape,
  ShapePath,
  ShapeUtils,
  Vector2,
  ShapeGeometry,
  BufferGeometry,
  ObjectLoader,
} from "../src/compat/three.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const sample = recorded(
  new URL("../../geometry/tests/extract-path-shapes.test.mjs", import.meta.url),
);
const points = (pairs) => pairs.map((p) => new Vector2(...p));

it("restores long polylines and invalidates length tables on point edits", () => {
  const path = new Path().moveTo(0, 0);
  for (let i = 1; i <= 5001; i++) path.lineTo(i, 0);
  const copy = new Path().fromJSON(path.toJSON());
  expect(copy.getLength()).toBe(5001);
  const last = copy.curves.at(-1);
  expect(last.getLengths(2)).toEqual([0, 0.5, 1]);
  last.v2.x += 1;
  copy.updateArcLengths();
  expect(copy.getLength()).toBe(5002);
  expect(last.getLengths(2)).toEqual([0, 1, 2]);
});

it("can continue a restored path with edited knots and relative arcs", () => {
  const path = new Path()
    .moveTo(1, 2)
    .arc(2, 0, 1, 0, Math.PI)
    .absarc(0, 0, 1, Math.PI, 0, true)
    .ellipse(1, 2, 1, 3, 0, Math.PI / 2, false, Math.PI / 2)
    .splineThru(
      points([
        [4, 2],
        [5, 8],
      ]),
    );
  expect(path).toBeInstanceOf(CurvePath);
  expect(path.curves[0]).toBeInstanceOf(EllipseCurve);
  expect(path.curves[0].getPoint(0).toArray()).toEqual([4, 2]);
  expect(path.curves[1]).toBeInstanceOf(LineCurve);
  expect(path.curves[4].getPoint(1).x).toBeCloseTo(-1, 10);
  expect(path.currentPoint.toArray()).toEqual([5, 8]);
  const before = path.toJSON();
  const loaded = new Path().fromJSON(before);
  expect(loaded.getPoints(4)).toEqual(path.getPoints(4));
  expect(loaded.toJSON()).toEqual(before);
  const firstLine = loaded.curves[1];
  firstLine.v1[0] = 7;
  firstLine.v1[1] = 8;
  expect(firstLine.v1.toArray()).toEqual([7, 8]);
  firstLine.v1.y = 12;
  expect(firstLine.v1[1]).toBe(12);
  expect(before.curves[1].v1[1]).toBeCloseTo(2, 12);
  expect(loaded.lineTo(4, 5).curves.at(-1).v1.toArray()).toEqual([5, 8]);
  expect(() => loaded.splineThru([])).toThrow(/knot/);
  expect(
    new Path().moveTo(0, 0).lineTo(2, 0).absarc(0, 0, 2, 0, Math.PI).curves,
  ).toHaveLength(2);
});

it("copies holes and their curve controls independently, restoring IDs only on import", () => {
  const shape = new Shape(
    points([
      [0, 0],
      [9, 0],
      [9, 9],
      [0, 9],
    ]),
  ).closePath();
  shape.holes.push(
    new Path()
      .moveTo(1, 1)
      .quadraticCurveTo(1, 6, 4, 6)
      .bezierCurveTo(5, 6, 6, 3, 6, 1)
      .closePath(),
  );
  const copy = shape.clone();
  expect(copy.uuid).not.toBe(shape.uuid);
  expect(copy.currentPoint.toArray()).toEqual([0, 9]);
  expect(copy.getPointsHoles()).toEqual(shape.extractPoints().holes);
  copy.holes[0].curves[0].v1.y = 3;
  expect(shape.holes[0].curves[0].v1.y).toBe(6);
  const json = shape.toJSON();
  expect(new Shape().fromJSON(json).toJSON()).toEqual(json);
  const imported = new ObjectLoader().parseShapes([json])[shape.uuid];
  expect(imported.extractPoints(3)).toEqual(shape.extractPoints(3));
  const geo = new ShapeGeometry(imported);
  expect(geo).toBeInstanceOf(BufferGeometry);
  expect(geo.getAttribute("position").count).toBeGreaterThan(4);
  geo.dispose();
  expect(() => new Shape().fromJSON({ ...json, autoClose: "yes" })).toThrow(
    /boolean/,
  );
  expect(() =>
    new Shape().fromJSON({ ...json, curves: [{ type: "LineCurve3" }] }),
  ).toThrow(/Unsupported/);
  expect(() =>
    new Shape().fromJSON({
      ...json,
      curves: [{ type: "CurvePath", curves: [] }],
    }),
  ).toThrow(/Unsupported/);
  expect(() =>
    new Shape().fromJSON({ ...json, currentPoint: [0, Infinity] }),
  ).toThrow();
});

it("preserves winding and hole indices while trimming explicit closing points", () => {
  const loop = points([
    [0, 0],
    [4, 0],
    [4, 4],
    [0, 4],
    [0, 0],
  ]);
  const hole = points([
    [1, 1],
    [1, 2],
    [2, 2],
    [2, 1],
    [1, 1],
  ]);
  expect(ShapeUtils.area(loop)).toBe(16);
  expect(ShapeUtils.isClockWise(hole)).toBe(true);
  const faces = ShapeUtils.triangulateShape(loop, [hole]);
  expect([loop.length, hole.length]).toEqual([4, 4]);
  const all = [...loop, ...hole];
  expect(faces).toHaveLength(8);
  expect(
    faces.reduce(
      (area, indices) => area + ShapeUtils.area(indices.map((i) => all[i])),
      0,
    ),
  ).toBeCloseTo(15, 10);
  expect(ShapeUtils.triangulateShape([])).toEqual([]);
});

function ring(path, coords) {
  path.moveTo(...coords[0]);
  for (const point of coords.slice(1)) path.lineTo(...point);
  path.lineTo(...coords[0]);
}

it.each(["nonzero", "even-odd"])(
  "replays the r187 nested contour samples for %s",
  (rule) => {
    const path = new ShapePath();
    ring(path, [
      [15, 1],
      [17, 1],
      [17, 3],
      [15, 3],
    ]);
    ring(path, [
      [3, 3],
      [5, 3],
      [5, 5],
      [3, 5],
    ]);
    ring(path, [
      [2, 2],
      [2, 7],
      [7, 7],
      [7, 2],
    ]);
    ring(path, [
      [7.5, 7.5],
      [8, 7.5],
      [8, 8],
      [7.5, 8],
    ]);
    path
      .moveTo(0, 0)
      .lineTo(10, 0)
      .quadraticCurveTo(12, 5, 10, 10)
      .bezierCurveTo(7, 12, 3, 12, 0, 10)
      .lineTo(0, 0);
    path
      .moveTo(22, 0)
      .currentPath.absellipse(20, 0, 2, 1, 0, Math.PI)
      .lineTo(22, 0);
    path.userData.style = { fillRule: rule === "even-odd" ? "evenodd" : rule };
    const shapes = path.toShapes();
    expect(path.toShapes(rule).map((s) => s.holes.length)).toEqual(
      shapes.map((s) => s.holes.length),
    );
    for (const resolution of [2, 5, 12, 19]) {
      const reference = sample(rule + " " + resolution).shapes;
      expect(shapes).toHaveLength(reference.length);
      function check(path, expected) {
        const actual = path.getPoints(resolution);
        if (actual.at(-1).equals(actual[0])) actual.pop();
        expect(actual).toHaveLength(expected.length);
        expected.forEach(([x, y], i) => {
          expect(actual[i].x).toBeCloseTo(x, 10);
          expect(actual[i].y).toBeCloseTo(y, 10);
        });
      }
      shapes.forEach((shape, i) => {
        check(shape, reference[i].outline);
        expect(shape.holes).toHaveLength(reference[i].holes.length);
        shape.holes.forEach((hole, k) => check(hole, reference[i].holes[k]));
      });
    }
  },
);

it("splits crossing contours and continues curved paths", () => {
  const path = new ShapePath();
  expect(path.toShapes()).toEqual([]);
  expect(() => path.lineTo(1, 1)).toThrow(/moveTo/);
  ring(path, [
    [0, 0],
    [2, 2],
    [0, 2],
    [2, 0],
  ]);
  const regions = path.toShapes();
  expect(regions).toHaveLength(2);
  expect(
    regions.map((shape) => Math.abs(ShapeUtils.area(shape.getPoints()))),
  ).toEqual([1, 1]);
  expect(
    path.moveTo(1, 1).splineThru(
      points([
        [2, 2],
        [3, 4],
      ]),
    ),
  ).toBe(path);
  expect(path.currentPath.currentPoint.toArray()).toEqual([3, 4]);
});

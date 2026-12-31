import { expect, it } from "vitest";
import {
  Vector2,
  Vector3,
  Vector4,
  Curve,
  TubeGeometry,
} from "../src/compat/three.js";
import { NURBSCurve } from "../src/compat/addons/curves/NURBSCurve.js";
import { NURBSSurface } from "../src/compat/addons/curves/NURBSSurface.js";
import { NURBSVolume } from "../src/compat/addons/curves/NURBSVolume.js";
import * as N from "../src/compat/addons/curves/NURBSUtils.js";

const knots = [2, 2, 2, 6, 6, 6];
const quarter = [
  new Vector2(1, 0),
  new Vector4(1, 1, 0, Math.SQRT1_2),
  new Vector3(0, 1, 0),
];
const line = [-3, -3, 5, 5];
const near = (p, q) =>
  p.toArray().forEach((v, i) => expect(v).toBeCloseTo(q[i], 10));

it("evaluates a weighted quarter circle and transports a frame along it", () => {
  const curve = new NURBSCurve(2, knots, quarter);
  expect(curve).toBeInstanceOf(Curve);
  const target = new Vector3();
  expect(curve.getPoint(0.5, target)).toBe(target);
  near(target, [Math.SQRT1_2, Math.SQRT1_2, 0]);
  expect(curve.getTangent(0.5, target)).toBe(target);
  near(target, [-Math.SQRT1_2, Math.SQRT1_2, 0]);
  expect(curve.getLength()).toBeCloseTo(Math.PI / 2, 5);
  const tube = new TubeGeometry(curve, 8, 0.025, 6);
  expect(tube.attributes.position.count).toBe(9 * 7);
  tube.dispose();
  const clone = curve.clone();
  const edited = new NURBSCurve().fromJSON(
    JSON.parse(JSON.stringify(curve.toJSON())),
  );
  expect(edited.toJSON()).toEqual(curve.toJSON());
  curve.controlPoints[1].x = 3;
  expect(curve.getPoint(0.5).x).toBeGreaterThan(1);
  expect(clone.getPoint(0.5).x).toBeCloseTo(Math.SQRT1_2, 12);
  expect(edited.getPoint(0.5).x).toBeCloseTo(Math.SQRT1_2, 12);
});

it("uses the selected knot interval for both positions and tangents", () => {
  const points = [new Vector2(0, 0), new Vector2(4, 0), new Vector2(4, 3)];
  const curve = new NURBSCurve(1, [0, 0, 4, 5, 5], points, 2, 4);
  near(curve.getPoint(0.5), [4, 1.5, 0]);
  near(curve.getTangent(0.5), [0, 1, 0]);
  near(curve.getPoint(1), [4, 3, 0]);
  const data = curve.toJSON();
  expect(new NURBSCurve().fromJSON(data).toJSON()).toEqual(data);
  for (const invalid of [
    {},
    { ...data, endKnot: "1" },
    { ...data, controlPoints: [[0, 1]] },
  ])
    expect(() => curve.fromJSON(invalid)).toThrow();
  expect(curve.toJSON()).toEqual(data);
});

it("samples homogeneous and rational derivatives in knot coordinates", () => {
  const span = N.findSpan(2, 4, knots);
  expect(span).toBe(2);
  expect(N.calcBasisFunctions(span, 4, 2, knots)).toEqual([0.25, 0.5, 0.25]);
  expect(N.calcBasisFunctionDerivatives(span, 4, 2, 3, knots)).toEqual([
    [0.25, 0.5, 0.25],
    [-0.25, 0, 0.25],
    [0.125, -0.25, 0.125],
    [0, 0, 0],
  ]);
  const p = [new Vector4(0, 0, 0, 1), new Vector4(2, 4, 6, 2)];
  const weighted = N.calcBSplineDerivatives(1, line, p, 1, 2);
  near(weighted[0], [2, 4, 6, 1.5]);
  near(weighted[1], [0.5, 1, 1.5, 0.125]);
  near(weighted[2], [0, 0, 0, 0]);
  const rows = N.calcRationalCurveDerivatives(weighted);
  near(rows[0], [4 / 3, 8 / 3, 4]);
  near(rows[1], [2 / 9, 4 / 9, 2 / 3]);
  near(rows[2], [-1 / 27, -2 / 27, -1 / 9]);
  expect(N.calcNURBSDerivatives(1, line, p, 1, 2)).toEqual(rows);
  expect(N.calcRationalCurveDerivatives([])).toEqual([]);
  expect(N.calcKoverI(8, 3)).toBe(56);
  expect(N.calcKoverI(0, 0)).toBe(1);
});

it("samples editable surface and volume control nets on translated domains", () => {
  const axis = [0, 1];
  const net = axis.map((x) => axis.map((y) => new Vector2(x, y)));
  const target = new Vector3();
  const surface = new NURBSSurface(1, 1, line, line, net);
  expect(surface.getPoint(0.25, 0.75, target)).toBe(target);
  near(target, [0.25, 0.75, 0]);
  surface.controlPoints[1][1].w = 3;
  near(surface.getPoint(0.5, 0.5), [2 / 3, 2 / 3, 0]);
  near(N.calcSurfacePoint(1, 1, line, line, net, 1, 1), [0.5, 0.5, 0]);
  const grid = axis.map((x) =>
    axis.map((y) => axis.map((z) => new Vector4(x, y, z, 1))),
  );
  const volume = new NURBSVolume(1, 1, 1, line, line, line, grid);
  expect(volume.getPoint(0.25, 0.75, 0.125, target)).toBe(target);
  near(target, [0.25, 0.75, 0.125]);
  volume.controlPoints[1][1][1].z = 9;
  near(volume.getPoint(0.5, 0.5, 0.5), [0.5, 0.5, 1.5]);
  near(
    N.calcVolumePoint(1, 1, 1, line, line, line, grid, 1, 1, 1),
    [0.5, 0.5, 0.5],
  );
});

it("rejects malformed nets, zero denominators and unbounded derivative tables", () => {
  expect(() => N.findSpan(65, 1, line)).toThrow(/degree/);
  expect(() => N.calcBSplineDerivatives(1, line, [], 1, 65)).toThrow(/order/);
  expect(() => N.calcKoverI(1, 2)).toThrow(RangeError);
  expect(() => N.calcKoverI(4096, 2048)).toThrow(/overflow/);
  expect(() => new NURBSSurface(1, 1, line, line, [[], []])).toThrow(/count/);
  expect(() => new NURBSVolume(1, 1, 1, line, line, line, [])).toThrow(/count/);
  expect(() => new NURBSCurve(2, knots, quarter, 0, 1)).toThrow(/interval/);
  const origin = new Vector4(0, 0, 0, 0);
  const point = [0, 1];
  expect(() => new NURBSCurve(0, point, [origin]).getPoint(0)).toThrow(/zero/);
  expect(() =>
    N.calcSurfacePoint(0, 0, point, point, [[origin]], 0, 0),
  ).toThrow(/zero/);
  expect(() => new NURBSCurve(0, point, [{ x: NaN, y: 1 }])).toThrow(/finite/);
  expect(() => N.calcBSplinePoint(0, point, [{ x: NaN, y: 1 }], 0)).toThrow(
    /finite/,
  );
});

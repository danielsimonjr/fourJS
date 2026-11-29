import {
  Vector3,
  constructionCount,
  resetConstructionCount,
} from "@fourjs/math";
import * as three from "three";
import { describe, expect, it } from "vitest";
import {
  ArcLengthPath,
  computePathFrames,
  CatmullRomTrajectory,
  CubicBezierTrajectory,
  LinearTrajectory,
} from "../src/index.js";

const points = [
  new Vector3(-2, 0, 1),
  new Vector3(0, 4, -2),
  new Vector3(1, 3, 1),
  new Vector3(5, 1, 3),
  new Vector3(8, 2, -1),
];
const refPoints = points.map((p) => new three.Vector3(p.x, p.y, p.z));

function expectPoint(
  point: Vector3,
  expected: { x: number; y: number; z: number },
  digits = 10,
): void {
  expect(point.x).toBeCloseTo(expected.x, digits);
  expect(point.y).toBeCloseTo(expected.y, digits);
  expect(point.z).toBeCloseTo(expected.z, digits);
}

describe("native 3D trajectories against Three.js r187", () => {
  it("traverses quadratic and cubic Béziers by total length across different durations", () => {
    const quadratic = CubicBezierTrajectory.fromQuadratic({
      p0: points[0],
      p1: points[1],
      p2: points[2],
      duration: 5,
    });
    const cubic = new CubicBezierTrajectory({
      p0: points[2],
      p1: points[3],
      p2: points[1],
      p3: points[4],
      duration: 0.5,
    });
    const path = new ArcLengthPath([quadratic, cubic]);
    const q = new three.QuadraticBezierCurve3(
      refPoints[0],
      refPoints[1],
      refPoints[2],
    );
    const c = new three.CubicBezierCurve3(
      refPoints[2],
      refPoints[3],
      refPoints[1],
      refPoints[4],
    );
    const reference = new three.CurvePath<three.Vector3>();
    reference.add(q);
    reference.add(c);
    expect(path.length).toBeCloseTo(reference.getLength(), 10);
    for (let i = 0; i <= 32; i++) {
      const t = i / 32;
      expectPoint(quadratic.samplePosition(t * 5), q.getPoint(t));
      expectPoint(cubic.samplePosition(t * 0.5), c.getPoint(t));
      expectPoint(path.getPointAt(t), reference.getPoint(t));
      expectPoint(path.sampleDistance(t * path.length), reference.getPoint(t));
    }
    expectPoint(
      path.getTangentAt(0.2),
      q.getTangentAt((0.2 * reference.getLength()) / q.getLength()),
      6,
    );
  });

  for (const [alpha, curveType] of [
    [0, "catmullrom"],
    [0.5, "centripetal"],
    [1, "chordal"],
  ] as const) {
    for (const closed of [false, true]) {
      it(`matches ${curveType} spline shapes with closed=${String(closed)}`, () => {
        const curve = new CatmullRomTrajectory({
          points,
          duration: 2,
          alpha,
          closed,
        });
        const reference = new three.CatmullRomCurve3(
          refPoints,
          closed,
          curveType,
        );
        const knots = [0];
        const count = closed ? points.length : points.length - 1;
        for (let i = 0; i < count; i++)
          knots.push(
            knots[i] +
              points[i].distanceTo(points[(i + 1) % points.length]) ** alpha,
          );
        for (let i = 0; i < count; i++) {
          for (const u of [0, 0.125, 0.5, 0.875, 1]) {
            const time =
              (2 * (knots[i] + u * (knots[i + 1] - knots[i]))) / knots[count];
            expectPoint(
              curve.samplePosition(time),
              reference.getPoint((i + u) / count),
            );
          }
        }
        if (closed)
          expectPoint(curve.sampleVelocity(0), curve.sampleVelocity(2));
        const path = new ArcLengthPath([curve], 4096);
        reference.arcLengthDivisions = 4096;
        for (const fraction of [0, 0.1, 0.4, 0.7, 1])
          expectPoint(
            path.getPointAt(fraction),
            reference.getPointAt(fraction),
            4,
          );
      });
    }
  }
});

describe("distance table boundaries", () => {
  const line = (from: Vector3, to: Vector3) =>
    new LinearTrajectory({ from, to, duration: 1 });
  it("handles joints, stationary sections, output reuse, and endpoints", () => {
    const a = new Vector3(),
      b = new Vector3(2, 0, 0),
      c = new Vector3(2, 2, 0);
    const path = new ArcLengthPath([line(a, b), line(b, b), line(b, c)], 4);
    const out = new Vector3();
    resetConstructionCount();
    expect(path.getPointAt(-1, out)).toBe(out);
    expectPoint(out, a);
    expectPoint(path.getPointAt(0.5, out), b);
    expectPoint(path.getTangentAt(0.5, out), { x: 1, y: 0, z: 0 });
    expectPoint(path.getTangentAt(0.75, out), { x: 0, y: 1, z: 0 });
    expectPoint(path.sampleDistance(Infinity, out), c);
    expect(constructionCount()).toBe(0);
    const still = new ArcLengthPath([line(b, b)]);
    expect(still.length).toBe(0);
    expectPoint(still.getPointAt(1), b);
    expect(still.getTangentAt(0.5).length()).toBe(0);
  });

  it("rebuilds after a control edit and retains the previous length if sampling fails", () => {
    const curve = CubicBezierTrajectory.fromQuadratic({
      p0: points[0],
      p1: points[1],
      p2: points[2],
      duration: 1,
    });
    const path = new ArcLengthPath([curve]);
    const old = path.length;
    curve.p1.y += 10;
    path.updateArcLengths();
    const updated = path.length;
    expect(updated).toBeGreaterThan(old);
    curve.p1.x = Infinity;
    expect(() => path.updateArcLengths()).toThrow(/finite/);
    expect(path.length).toBe(updated);
  });

  it("rejects invalid path and sampling inputs", () => {
    const a = line(points[0], points[1]);
    expect(() => new ArcLengthPath([])).toThrow(RangeError);
    expect(() => new ArcLengthPath([a], 1.5)).toThrow(RangeError);
    expect(
      () =>
        new ArcLengthPath([
          {
            duration: Infinity,
            samplePosition: a.samplePosition.bind(a),
            sampleVelocity: a.sampleVelocity.bind(a),
            sampleAcceleration: a.sampleAcceleration.bind(a),
          },
        ]),
    ).toThrow(RangeError);
    expect(() => new ArcLengthPath([a]).getPointAt(NaN)).toThrow(RangeError);
    expect(
      () =>
        new CatmullRomTrajectory({
          points: points.slice(0, 2),
          closed: true,
          duration: 1,
        }),
    ).toThrow(/three points/);
  });
});

describe("transported curve frames", () => {
  it("matches r187 transport on open and closed spatial curves", () => {
    for (const closed of [false, true]) {
      const curve = new three.CatmullRomCurve3(refPoints, closed);
      const frames = computePathFrames(
        {
          getTangentAt(t, out = new Vector3()) {
            const v = curve.getTangentAt(t);
            return out.set(v.x, v.y, v.z);
          },
        },
        40,
        closed,
      );
      const ref = curve.computeFrenetFrames(40, closed);
      for (let i = 0; i <= 40; i++)
        for (const key of ["tangents", "normals", "binormals"] as const)
          expectPoint(frames[key][i], ref[key][i], 8);
    }
  });
  it("supports native distance paths and axis-aligned tangents", () => {
    for (const to of [
      new Vector3(1, 1, 1),
      new Vector3(1, 0, 1),
      new Vector3(0, 1, 1),
    ]) {
      const section = new LinearTrajectory({
        from: new Vector3(),
        to,
        duration: 2,
      });
      const frames = computePathFrames(new ArcLengthPath([section]), 3);
      expect(frames.normals[0].dot(frames.tangents[0])).toBeCloseTo(0);
      expect(frames.binormals[0].length()).toBeCloseTo(1);
    }
    const still = new ArcLengthPath([
      new LinearTrajectory({ from: points[0], to: points[0], duration: 1 }),
    ]);
    expect(() => computePathFrames(still, 1)).toThrow(RangeError);
    expect(() => computePathFrames(still, 0)).toThrow(RangeError);
  });
});

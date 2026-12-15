import {
  Vector3,
  constructionCount,
  resetConstructionCount,
} from "@fourjs/math";
import * as three from "three";
import { NURBSCurve } from "three/addons/curves/NURBSCurve.js";
import { NURBSSurface } from "three/addons/curves/NURBSSurface.js";
import {
  calcBSplineDerivatives,
  calcBSplinePoint,
  calcRationalCurveDerivatives,
  calcNURBSDerivatives,
} from "three/addons/curves/NURBSUtils.js";
import { NURBSVolume } from "three/addons/curves/NURBSVolume.js";
import { describe, expect, it } from "vitest";
import {
  ArcLengthPath,
  computePathFrames,
  CatmullRomTrajectory,
  CubicBezierTrajectory,
  LinearTrajectory,
  rationalCurveDerivatives,
  NurbsTrajectory,
  NurbsLattice,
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

describe("rational B-spline trajectories", () => {
  const options = {
    degree: 2,
    knots: [0, 0, 0, 1, 1, 1],
    duration: 2,
    points: [
      { x: 1, y: 0, z: 0 },
      { x: 1, y: 1, z: 0, w: Math.SQRT1_2 },
      { x: 0, y: 1, z: 0 },
    ],
  };
  it("traverses an exact quarter circle and differentiates rational position in seconds", () => {
    const curve = new NurbsTrajectory(options);
    const out = new Vector3();
    const mid = curve.samplePosition(1, out);
    expect(mid).toBe(out);
    expectPoint(mid, { x: Math.SQRT1_2, y: Math.SQRT1_2, z: 0 });
    const velocity = curve.sampleVelocity(1),
      accel = curve.sampleAcceleration(1);
    const h = 1e-4,
      before = curve.samplePosition(1 - h),
      after = curve.samplePosition(1 + h);
    for (const axis of ["x", "y", "z"] as const) {
      expect(velocity[axis]).toBeCloseTo(
        (after[axis] - before[axis]) / (2 * h),
        7,
      );
      expect(accel[axis]).toBeCloseTo(
        (after[axis] + before[axis] - 2 * mid[axis]) / (h * h),
        6,
      );
    }
    expect(new ArcLengthPath([curve], 500).length).toBeCloseTo(Math.PI / 2, 5);
    expectPoint(curve.samplePosition(2), options.points[2]);
    expect(curve.samplePosition(-0.1).y).toBeLessThan(0);
  });
  it("chooses the right derivative at repeated knots and handles nonclamped knots", () => {
    const curve = new NurbsTrajectory({
      ...options,
      degree: 1,
      knots: [-1, 0, 0.5, 1, 2],
    });
    expectPoint(curve.samplePosition(1), options.points[1]);
    expect(curve.sampleVelocity(1).x).toBeLessThan(0);
    const broken = new NurbsTrajectory({
      ...options,
      knots: [0, 0, 0, 0.5, 0.5, 0.5, 1, 1, 1],
      points: [...options.points, ...options.points],
    });
    expectPoint(broken.samplePosition(1), options.points[0]);
  });
  it("round-trips planar and zero-weight controls independently of callers", () => {
    const points = [
      { x: 1, y: 2 },
      { x: 3, y: 8, w: 0 },
      { x: 6, y: 2, w: 0.5 },
      { x: 10, y: -4 },
    ];
    const knots = [0, 0, 0, 1, 2, 2, 2];
    const curve = new NurbsTrajectory({
      points,
      knots,
      degree: 2,
      knotRange: [3, 4],
      duration: 4,
    });
    const copy = curve.clone();
    const data = curve.toJSON();
    const restored = new NurbsTrajectory(
      JSON.parse(JSON.stringify(curve)) as typeof data,
    );
    points[1].x = -200;
    knots[3] = -4;
    expect(data.points[1]).toEqual({ x: 3, y: 8, z: 0, w: 0 });
    expect(data.knotRange).toEqual([3, 4]);
    expect(copy.toJSON()).toEqual(data);
    expect(copy.toJSON().points[1]).not.toBe(data.points[1]);
    for (let i = 0; i <= 4; i++) {
      expectPoint(restored.samplePosition(i), curve.samplePosition(i));
      expectPoint(copy.sampleVelocity(i), curve.sampleVelocity(i));
    }
  });
  it("traverses a selected knot range over the trajectory duration", () => {
    const knots = [0, 0, 0, 2, 3, 7, 7, 7];
    const weighted = refPoints.map(
      (p, i) => new three.Vector4(p.x, p.y, p.z, 1 + i / 2),
    );
    const reference = new NURBSCurve(2, knots, weighted, 3, 5);
    const options = { degree: 2, points: weighted, knots, duration: 10 };
    const curve = new NurbsTrajectory({ ...options, knotRange: [3, 5] });
    for (let i = 0; i <= 50; i++) {
      const t = i / 50;
      expectPoint(curve.samplePosition(10 * t), reference.getPoint(t));
      const derivatives = calcNURBSDerivatives(
        2,
        knots,
        weighted,
        2 + 5 * t,
        2,
      );
      expectPoint(
        curve.sampleVelocity(10 * t),
        derivatives[1].multiplyScalar(0.5),
      );
      expectPoint(
        curve.sampleAcceleration(10 * t),
        derivatives[2].multiplyScalar(0.25),
      );
    }
    for (const knotRange of [
      [-1, 3],
      [3, 8],
      [0, 1],
      [5, 3],
      [1.5, 4],
      [1, 3.5],
    ] as const)
      expect(() => new NurbsTrajectory({ ...options, knotRange })).toThrow(
        RangeError,
      );
  });
  it("matches upstream rational cubic positions and tangent directions across nonuniform spans", () => {
    const knots = [0, 0, 0, 0, 0.15, 0.7, 1, 1, 1, 1];
    const weighted = [...refPoints, new three.Vector3(4, -1, 3)].map(
      (p, i) => new three.Vector4(p.x, p.y, p.z, (i + 1) / 3),
    );
    const reference = new NURBSCurve(3, knots, weighted);
    const native = new NurbsTrajectory({
      degree: 3,
      points: weighted,
      knots,
      duration: 3,
    });
    for (let i = 0; i <= 128; i++) {
      const fraction = i / 128;
      expectPoint(
        native.samplePosition(3 * fraction),
        reference.getPoint(fraction),
      );
      const weightedDerivatives = calcBSplineDerivatives(
        3,
        knots,
        weighted,
        fraction,
        3,
      );
      const target = native.sampleHomogeneous(3 * fraction);
      for (let order = 0; order <= 3; order++) {
        const expected =
          order === 0
            ? calcBSplinePoint(3, knots, weighted, fraction)
            : weightedDerivatives[order].divideScalar(3 ** order);
        expect(native.sampleHomogeneous(3 * fraction, order, target)).toBe(
          target,
        );
        for (const axis of ["x", "y", "z", "w"] as const)
          expect(target[axis]).toBeCloseTo(expected[axis], 8);
      }
      const derivatives = calcNURBSDerivatives(3, knots, weighted, fraction, 3);
      for (let order = 1; order <= 3; order++) {
        expectPoint(
          native.sampleDerivative(3 * fraction, order),
          derivatives[order].divideScalar(3 ** order),
          8,
        );
      }
      const velocity = native.sampleVelocity(3 * fraction);
      velocity.normalize();
      expectPoint(velocity, reference.getTangent(fraction));
    }
  });
  it("projects arbitrary homogeneous derivatives without modifying the input", () => {
    const derivatives = Array.from(
      { length: 7 },
      (_, i) => new three.Vector4(i + 1, 2 - i, i * i, 0.25 + i),
    );
    const original = derivatives.map((point) => point.toArray());
    const expected = calcRationalCurveDerivatives(derivatives);
    rationalCurveDerivatives(derivatives).forEach((point, i) =>
      expectPoint(point, expected[i], 6),
    );
    expect(derivatives.map((point) => point.toArray())).toEqual(original);
    expect(rationalCurveDerivatives([])).toEqual([]);
    expect(() =>
      rationalCurveDerivatives([new three.Vector4(1, 1, 1, 0)]),
    ).toThrow(RangeError);
  });
  it("rejects invalid configuration and rational poles", () => {
    for (const override of [
      { degree: 3 },
      { knots: [1, 0] },
      { duration: 0 },
      { points: options.points.map((p) => ({ ...p, x: NaN })) },
    ])
      expect(() => new NurbsTrajectory({ ...options, ...override })).toThrow(
        RangeError,
      );
    const pole = new NurbsTrajectory({
      ...options,
      points: options.points.map((p) => ({ ...p, w: 0 })),
    });
    expect(pole.sampleHomogeneous(0).w).toBe(0);
    expect(() => pole.sampleHomogeneous(0, -1)).toThrow(RangeError);
    expect(() => pole.samplePosition(0)).toThrow(RangeError);
  });
});

describe("rational tensor-product lattices", () => {
  const u = { degree: 2, knots: [0, 0, 0, 0.25, 1, 1, 1] },
    v = { degree: 1, knots: [0, 0, 0.6, 1, 1] },
    w = { degree: 1, knots: [0, 0, 1, 1] };
  const grid = Array.from({ length: 4 }, (_, i) =>
    Array.from({ length: 3 }, (_, j) =>
      Array.from(
        { length: 2 },
        (_, k) =>
          new three.Vector4(
            i * j + k,
            i + k * k,
            j - i * k,
            1 + (i + j + k) / 4,
          ),
      ),
    ),
  );
  it("matches upstream nonuniform surfaces and volumes at faces and interior points", () => {
    const sheet = grid.map((row) => row.map((column) => column[0]));
    const surface = new NurbsLattice([u, v], sheet.flat()),
      volume = new NurbsLattice([u, v, w], grid.flat(2));
    const refSheet = new NURBSSurface(2, 1, u.knots, v.knots, sheet),
      refVolume = new NURBSVolume(2, 1, 1, u.knots, v.knots, w.knots, grid);
    const expected = new three.Vector3(),
      out = new Vector3();
    for (const a of [0, 0.1, 0.25, 0.85, 1])
      for (const b of [0, 0.3, 0.6, 1]) {
        refSheet.getPoint(a, b, expected);
        expect(surface.getPoint([a, b], out)).toBe(out);
        expectPoint(out, expected);
        for (const c of [0, 0.55, 1]) {
          refVolume.getPoint(a, b, c, expected);
          expectPoint(volume.getPoint([a, b, c]), expected);
        }
      }
  });
  it("validates lattice dimensions, cardinality and rational poles", () => {
    const plane = new NurbsLattice(
      [w, w],
      Array(4).fill({ x: 1, y: 2, z: 3, w: 0 }),
    );
    expect(() => plane.getPoint([0, 1, 0])).toThrow(RangeError);
    expect(() => plane.getPoint([0, 1])).toThrow(RangeError);
    expect(() => new NurbsLattice([w, w], [])).toThrow(RangeError);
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

it("differentiates rational trajectories beyond the polynomial degree in seconds", () => {
  // The weighted degree-one curve has x(t) = 2t / (2 + t).
  const curve = new NurbsTrajectory({
    degree: 1,
    knots: [0, 0, 1, 1],
    duration: 2,
    points: [
      { x: 0, y: 0, z: 0 },
      { x: 1, y: 0, z: 0, w: 2 },
    ],
  });
  const out = new Vector3();
  for (const t of [0, 0.25, 1.5, 2]) {
    let factorial = 1;
    for (let n = 1; n <= 9; n++) {
      factorial *= n;
      expect(curve.sampleDerivative(t, n, out)).toBe(out);
      expect(out.x).toBeCloseTo(
        ((-1) ** (n + 1) * 4 * factorial) / (2 + t) ** (n + 1),
        10,
      );
    }
    expect(curve.sampleDerivative(t, 0).x).toBeCloseTo((2 * t) / (2 + t), 12);
  }
  for (const order of [-1, 1.5, Infinity])
    expect(() => curve.sampleDerivative(0, order)).toThrow(RangeError);
});

it("updates cumulative section lengths and closes a composed curve like r187", () => {
  const first = new LinearTrajectory({
    from: points[0],
    to: points[1],
    duration: 3,
  });
  const path = new ArcLengthPath([first]).add(
    new LinearTrajectory({ from: points[1], to: points[2], duration: 7 }),
  );
  const ref = new three.CurvePath<three.Vector3>();
  ref.add(new three.LineCurve3(refPoints[0], refPoints[1]));
  ref.add(new three.LineCurve3(refPoints[1], refPoints[2]));
  ref.closePath();
  path.closePath().closePath();
  const lengths = path.getCurveLengths();
  expect(lengths).toHaveLength(3);
  lengths.forEach((v, i) =>
    expect(v).toBeCloseTo(ref.getCurveLengths()[i], 10),
  );
  for (const t of [0, 0.3, 0.6, 0.85, 1])
    expectPoint(path.getPointAt(t), ref.getPoint(t));
  expect(path.locateDistance(lengths[0])).toEqual({ sectionIndex: 0, time: 3 });
  expect(
    path.locateDistance(lengths[0] + (lengths[1] - lengths[0]) * 0.5).time,
  ).toBeCloseTo(3.5, 10);
  expect(path.locateDistance(Infinity)).toEqual({ sectionIndex: 2, time: 1 });
  const broken = {
    duration: 0,
    samplePosition: () => points[0],
    sampleVelocity: () => points[0],
    sampleAcceleration: () => points[0],
  };
  expect(() => path.add(broken)).toThrow(RangeError);
  expect(path.getCurveLengths()).toEqual(lengths);
});

it("matches r187 Curve distance mapping for a nonuniform parametric section", () => {
  class Reference extends three.Curve<three.Vector3> {
    constructor() {
      super();
    }
    override getPoint(t: number, out = new three.Vector3()) {
      return out.set(t * t, 1 - t, t * t * t);
    }
  }
  const ref = new Reference();
  const section = new CubicBezierTrajectory({
    p0: new Vector3(0, 1, 0),
    p1: new Vector3(0, 2 / 3, 0),
    p2: new Vector3(1 / 3, 1 / 3, 0),
    p3: new Vector3(1, 0, 1),
    duration: 2,
  });
  const path = new ArcLengthPath([section]);
  expect(path.length).toBeCloseTo(ref.getLength(), 12);
  for (const u of [0, 0.05, 0.25, 0.5, 0.9, 1]) {
    expectPoint(path.getPointAt(u), ref.getPointAt(u));
  }
});

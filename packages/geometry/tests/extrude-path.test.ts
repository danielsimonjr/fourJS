import { expect, it } from "vitest";
import * as T from "three";
import { extrudeGeometry, projectedExtrusionGeometry } from "../src/index.js";

const outline = [
    [-2, -1],
    [1, -1],
    [2, 0.15],
    [0.8, 1.4],
    [-2, 1.1],
  ],
  hole = [
    [-1, -0.35],
    [-1, 0.45],
    [-0.25, 0.45],
    [-0.25, -0.35],
  ];
const points = (ring: number[][]) => ring.map(([x, y]) => ({ x, y }));
const path = new T.CubicBezierCurve3(
  new T.Vector3(2, 1, -4),
  new T.Vector3(4, -2, 0),
  new T.Vector3(6, 5, 3),
  new T.Vector3(10, 5, 9),
);
const loop = new T.CatmullRomCurve3(
  [
    new T.Vector3(0, 0, 0),
    new T.Vector3(5, 1, 2),
    new T.Vector3(3, 8, -3),
    new T.Vector3(-2, 6, 7),
    new T.Vector3(-5, -2, 1),
  ],
  true,
);
const key = (n: number) => Math.round(n * 1e4);
it.each([path, loop])(
  "sweeps asymmetric outer and hole contours at r187 arc-length frames with oriented caps and faceted walls ($type)",
  (path) => {
    const refShape = new T.Shape(outline.map(([x, y]) => new T.Vector2(x, y)));
    refShape.holes.push(new T.Path(hole.map(([x, y]) => new T.Vector2(x, y))));
    const config = {
      steps: 9,
      extrudePath: path,
      depth: 500,
      bevelEnabled: true,
      bevelSize: 20,
    };
    const actual = extrudeGeometry({
      ...config,
      shape: points(outline),
      holes: [points(hole)],
    });
    const expected = new T.ExtrudeGeometry(refShape, config);
    try {
      expect(actual.groups).toEqual(expected.groups);
      const a = actual.positions,
        b = expected.attributes.position.array;
      const group = actual.groups[1];
      function entries(
        p: ArrayLike<number>,
        n: ArrayLike<number>,
        uv: ArrayLike<number>,
      ) {
        const triangles = [];
        for (let i = group.start; i < group.start + group.count; i += 3) {
          const corners = [];
          for (let j = i; j < i + 3; j++)
            corners.push(
              [
                p[3 * j],
                p[3 * j + 1],
                p[3 * j + 2],
                n[3 * j],
                n[3 * j + 1],
                n[3 * j + 2],
                uv[2 * j],
                uv[2 * j + 1],
              ]
                .map(key)
                .join(","),
            );
          triangles.push(corners.sort().join("|"));
        }
        return triangles.sort();
      }
      expect(entries(a, actual.normals!, actual.uvs!)).toEqual(
        entries(
          b,
          expected.attributes.normal.array,
          expected.attributes.uv.array,
        ),
      );
      const cap = actual.groups[0];
      for (const stream of [a, b]) {
        let area = 0;
        for (let i = 0; i < cap.count; i += 3) {
          const v = [i, i + 1, i + 2].map((k) =>
              new T.Vector3().fromArray(stream, 3 * k),
            ),
            tri = new T.Triangle(v[0], v[1], v[2]);
          const end = i < cap.count / 2 ? 0 : 1,
            tangent = path.getTangentAt(end);
          expect(tri.getNormal(new T.Vector3()).dot(tangent)).toBeCloseTo(
            end ? 1 : -1,
            5,
          );
          area += tri.getArea();
          const frames = path.computeFrenetFrames(config.steps, path === loop),
            holeCenter = path
              .getPointAt(end)
              .addScaledVector(frames.normals[end * config.steps], -0.625)
              .addScaledVector(frames.binormals[end * config.steps], 0.05);
          expect(tri.containsPoint(holeCenter)).toBe(false);
        }
        const shapeArea = (ring: number[][]) =>
          Math.abs(
            T.ShapeUtils.area(ring.map(([x, y]) => new T.Vector2(x, y))),
          );
        expect(area).toBeCloseTo(2 * (shapeArea(outline) - shapeArea(hole)), 4);
      }
    } finally {
      actual.dispose();
      expected.dispose();
    }
  },
);

it("supports open sweeps and rejects invalid path samples and subdivision counts", () => {
  const shape = points(outline),
    g = extrudeGeometry({ shape, extrudePath: path, capped: false });
  expect(g.groups).toEqual([
    { start: 0, count: 6 * shape.length, materialIndex: 1 },
  ]);
  g.dispose();
  expect(() =>
    extrudeGeometry({ shape, extrudePath: path, steps: 0 }),
  ).toThrow();
  expect(() =>
    extrudeGeometry({
      shape,
      extrudePath: {
        getPointAt: () => ({ x: Infinity, y: 0, z: 0 }),
        getTangentAt: () => ({ x: 1, y: 0, z: 0 }),
      },
    }),
  ).toThrow("finite");
  expect(() =>
    extrudeGeometry({
      shape,
      extrudePath: {
        getPointAt: () => ({ x: 0, y: 0, z: 0 }),
        getTangentAt: () => ({ x: 0, y: 0, z: 0 }),
      },
    }),
  ).toThrow("tangent");
});

it("shares the straight projected UV surface with ObjectLoader while keeping native axial centering", () => {
  const rings = [points(outline), points(hole)],
    native = extrudeGeometry({ shape: rings[0], holes: [rings[1]], depth: 3 });
  const projected = projectedExtrusionGeometry(rings, 3, { steps: 2 });
  try {
    expect(native.computeBounds().min.z).toBe(-1.5);
    expect(projected.computeBounds().min.z).toBe(0);
    expect(projected.computeBounds().max.z).toBe(3);
    const { start, count } = projected.groups[0];
    for (let i = start; i < start + count; i++)
      expect([...projected.uvs!.slice(i * 2, i * 2 + 2)]).toEqual([
        ...projected.positions.slice(i * 3, i * 3 + 2),
      ]);
  } finally {
    native.dispose();
    projected.dispose();
  }
});

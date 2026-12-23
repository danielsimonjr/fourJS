import { expect, it } from "vitest";
import { Triangle, Vector3 } from "@fourjs/math";
import { extrudeGeometry, projectedExtrusionGeometry } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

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
interface Sweep {
  curve: { points: number[][]; tangents: number[][] };
  /** Center of the hole on the first and last section. */
  holeCenters: number[][];
  groups: { start: number; count: number; materialIndex: number }[];
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
}
/** An r187 curve recorded at the ten arc-length fractions of a nine-step sweep. */
function sampledCurve(type: string, closed: boolean) {
  const { points, tangents } = reference<Sweep>(type).curve;
  const at = (rows: number[][]) => (fraction: number) => {
    const row = Math.round(fraction * 9);
    if (Math.abs(row - fraction * 9) > 1e-9)
      throw new RangeError(`No recorded curve sample at ${fraction}.`);
    return new Vector3().fromArray(rows[row]);
  };
  return { type, closed, getPointAt: at(points), getTangentAt: at(tangents) };
}
const path = sampledCurve("CubicBezierCurve3", false);
const loop = sampledCurve("CatmullRomCurve3", true);
const key = (n: number) => Math.round(n * 1e4);
it.each([path, loop])(
  "sweeps asymmetric outer and hole contours at r187 arc-length frames with oriented caps and faceted walls ($type)",
  (path) => {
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
    const expected = reference<Sweep>(path.type);
    try {
      expect(actual.groups).toEqual(expected.groups);
      const a = actual.positions,
        b = expected.positions;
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
        entries(b, expected.normals, expected.uvs),
      );
      const cap = actual.groups[0];
      for (const stream of [a, b]) {
        let area = 0;
        for (let i = 0; i < cap.count; i += 3) {
          const v = [i, i + 1, i + 2].map((k) =>
              new Vector3().fromArray(stream, 3 * k),
            ),
            tri = new Triangle(v[0], v[1], v[2]);
          const end = i < cap.count / 2 ? 0 : 1,
            tangent = path.getTangentAt(end);
          expect(tri.getNormal(new Vector3()).dot(tangent)).toBeCloseTo(
            end ? 1 : -1,
            5,
          );
          area += tri.getArea();
          const holeCenter = new Vector3().fromArray(expected.holeCenters[end]);
          expect(tri.containsPoint(holeCenter)).toBe(false);
        }
        // three r187 ShapeUtils.area of the outline and of the hole
        expect(area).toBeCloseTo(2 * (7.855 - 0.6), 4);
      }
    } finally {
      actual.dispose();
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

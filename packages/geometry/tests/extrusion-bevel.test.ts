import * as T from "three";
import { describe, expect, it } from "vitest";
import { extrudeGeometry } from "../src/index.js";

const rect = (cx: number, cy: number, rx: number, ry: number) => [
  { x: cx - rx, y: cy - ry },
  { x: cx + rx, y: cy - ry },
  { x: cx + rx, y: cy + ry },
  { x: cx - rx, y: cy + ry },
];
function path(shape: T.Path, points: readonly { x: number; y: number }[]) {
  shape.moveTo(points[0].x, points[0].y);
  for (const p of points.slice(1)) shape.lineTo(p.x, p.y);
  shape.closePath();
}
function geometryMeasures(
  array: ArrayLike<number>,
  indices: ArrayLike<number> | undefined,
  offset: number,
) {
  const vertices = new Set<string>(),
    levels = new Map<string, number>();
  const read = (i: number) =>
    new T.Vector3().fromArray(array, 3 * (indices?.[i] ?? i));
  let volume = 0;
  for (let i = 0; i < (indices?.length ?? array.length / 3); i += 3) {
    const a = read(i),
      b = read(i + 1),
      c = read(i + 2);
    for (const p of [a, b, c]) {
      p.z += offset;
      vertices.add(
        p
          .toArray()
          .map((x) => Math.round(x * 1e5))
          .join(","),
      );
    }
    volume += a.dot(b.clone().cross(c)) / 6;
    if (a.z === b.z && b.z === c.z) {
      const k = a.z.toFixed(5);
      levels.set(k, (levels.get(k) ?? 0) + new T.Triangle(a, b, c).getArea());
    }
  }
  return { vertices, levels, volume };
}
describe("extrusion bevel profiles", () => {
  it.each([1, 4])(
    "matches r187 cap openings and progressive ring positions (%i segments)",
    (bevelSegments) => {
      const shape = rect(0, 0, 4, 3),
        holes = [rect(-1.5, 0.3, 0.65, 0.9), rect(1.6, -0.5, 0.75, 0.65)];
      const config = {
        depth: 1.2,
        steps: 3,
        bevelEnabled: true,
        bevelSize: 0.24,
        bevelOffset: 0.06,
        bevelThickness: 0.31,
        bevelSegments,
      };
      const out = extrudeGeometry({
        ...config,
        shape: [...shape].reverse(),
        holes,
      });
      const referenceShape = new T.Shape();
      path(referenceShape, shape);
      referenceShape.holes = holes.map((r) => {
        const h = new T.Path();
        path(h, r);
        return h;
      });
      const reference = new T.ExtrudeGeometry(referenceShape, config);
      const a = geometryMeasures(out.positions, out.indices, 0);
      const b = geometryMeasures(
        reference.getAttribute("position").array,
        undefined,
        -0.6,
      );
      expect(a.vertices).toEqual(b.vertices);
      expect(a.volume).toBeCloseTo(b.volume, 4);
      expect(a.levels.size).toBe(2);
      for (const [k, area] of a.levels)
        expect(area).toBeCloseTo(b.levels.get(k)!, 4);
      // No cap or bevel triangle covers either through-hole at its center.
      for (const [x, y] of [
        [-1.5, 0.3],
        [1.6, -0.5],
      ]) {
        const ray = new T.Ray(new T.Vector3(x, y, 3), new T.Vector3(0, 0, -1)),
          hit = new T.Vector3();
        for (let i = 0; i < out.indices!.length; i += 3) {
          const v = (j: number) =>
            new T.Vector3().fromArray(out.positions, 3 * out.indices![i + j]);
          expect(
            ray.intersectTriangle(v(0), v(1), v(2), false, hit),
          ).toBeNull();
        }
      }
      for (let i = 0; i < out.indices!.length; i += 3) {
        const id = out.indices!,
          p = (j: number) =>
            new T.Vector3().fromArray(out.positions, 3 * id[i + j]);
        const n = new T.Triangle(p(0), p(1), p(2)).getNormal(new T.Vector3());
        for (let j = 0; j < 3; j++) {
          const authored = new T.Vector3().fromArray(
            out.normals!,
            3 * id[i + j],
          );
          expect(n.dot(authored)).toBeGreaterThan(0.99999);
        }
      }
      expect(
        [...out.uvs!].every((n) => Number.isFinite(n) && n >= 0 && n <= 1),
      ).toBe(true);
    },
  );
  it("keeps fourJS flat defaults, supports uncapped walls, and offsets concave corners", () => {
    const shape = [
      { x: -2, y: -2 },
      { x: 2, y: -2 },
      { x: 2, y: -1 },
      { x: 0, y: -1 },
      { x: 0, y: 2 },
      { x: -2, y: 2 },
    ];
    const base = extrudeGeometry({ shape });
    expect(
      extrudeGeometry({ shape, bevelEnabled: false, bevelSize: 2, steps: 1 })
        .positions,
    ).toEqual(base.positions);
    const rounded = extrudeGeometry({
      shape,
      bevelEnabled: true,
      steps: 2,
      capped: false,
    });
    expect(rounded.computeBounds().min.z).toBeCloseTo(-0.7);
    expect(
      geometryMeasures(rounded.positions, rounded.indices, 0).levels.size,
    ).toBe(0);
    const zero = extrudeGeometry({
      shape,
      bevelEnabled: true,
      bevelSegments: 0,
      bevelOffset: 0.02,
      bevelSize: 0.03,
    });
    expect(zero.computeBounds().min.x).toBeCloseTo(-2.05);
    expect(zero.computeBounds().min.z).toBeCloseTo(-0.5);
  });
  it("rejects collapsed edges, hole overlaps, zero-length segments and invalid parameters", () => {
    const shape = rect(0, 0, 2, 2);
    const base = { shape, bevelEnabled: true };
    expect(() =>
      extrudeGeometry({
        ...base,
        holes: [rect(0, 0, 0.2, 0.2)],
        bevelSize: 0.4,
      }),
    ).toThrow(/collapses/);
    expect(() =>
      extrudeGeometry({
        ...base,
        holes: [rect(1.4, 0, 0.35, 0.5)],
        bevelOffset: -0.2,
      }),
    ).toThrow();
    expect(() =>
      extrudeGeometry({ ...base, shape: [shape[0], shape[0], shape[1]] }),
    ).toThrow(/at least 3 points/);
    expect(() =>
      extrudeGeometry({
        ...base,
        shape: [shape[0], shape[1], shape[0], ...shape.slice(2)],
      }),
    ).toThrow(/reverse/);
    for (const options of [
      { steps: 0 },
      { bevelSegments: -1 },
      { bevelSegments: 1.2 },
      { bevelThickness: -1 },
      { bevelSize: Infinity },
      { bevelOffset: NaN },
    ])
      expect(() => extrudeGeometry({ ...base, ...options })).toThrow(
        RangeError,
      );
  });
});

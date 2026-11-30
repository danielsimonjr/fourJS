import { expect, it } from "vitest";
import * as T from "three";
import {
  extrudeGeometry,
  mergeGeometries,
  liveGeometryCount,
  geometryMemoryBytes,
} from "../src/index.js";

const ring = (x, y, w, h) => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + h },
  { x, y: y + h },
];
const shapes = [
  {
    outline: ring(-3, -1, 3, 2),
    holes: [ring(-2.8, -0.8, 0.6, 0.9), ring(-1.8, -0.5, 0.7, 0.4)],
  },
  {
    outline: [
      { x: 2, y: -1 },
      { x: 5, y: 0 },
      { x: 3, y: 2 },
    ],
  },
];
const threeShapes = shapes.map(({ outline, holes = [] }) => {
  const asPoints = (r) => r.map(({ x, y }) => new T.Vector2(x, y));
  const s = new T.Shape(asPoints(outline));
  s.holes = holes.map((r) => new T.Path(asPoints(r)));
  return s;
});
function metrics(p, index, g, dz) {
  const corners = new Set();
  let area = 0,
    volume = 0;
  const read = (i) =>
    new T.Vector3()
      .fromArray(p, 3 * (index?.[i] ?? i))
      .add(new T.Vector3(0, 0, dz));
  for (let i = g.start; i < g.start + g.count; i += 3) {
    const a = read(i),
      b = read(i + 1),
      c = read(i + 2);
    area += new T.Triangle(a, b, c).getArea();
    volume += a.dot(b.clone().cross(c)) / 6;
    for (const v of [a, b, c])
      corners.add(
        v
          .toArray()
          .map((k) => Math.round(k * 1e4))
          .join(","),
      );
  }
  return { corners, area, volume };
}
it.each([false, true])(
  "matches the per-shape r187 cap and wall surfaces for disconnected profiles (swept=%s)",
  (swept) => {
    const path = swept
      ? new T.CubicBezierCurve3(
          new T.Vector3(),
          new T.Vector3(0, 1, 3),
          new T.Vector3(2, 1, 6),
          new T.Vector3(4, 5, 8),
        )
      : undefined;
    const config = {
      steps: 4,
      depth: 3,
      extrudePath: path,
      bevelEnabled: false,
    };
    const a = extrudeGeometry({ shapes, ...config }),
      b = new T.ExtrudeGeometry(threeShapes, config);
    try {
      expect(a.groups.map((g) => [g.count, g.materialIndex])).toEqual(
        b.groups.map((g) => [g.count, g.materialIndex]),
      );
      expect(a.drawCount).toBe(b.attributes.position.count);
      for (let i = 0; i < a.groups.length; i++) {
        const ours = metrics(
            a.positions,
            a.indices,
            a.groups[i],
            swept ? 0 : 1.5,
          ),
          ref = metrics(b.attributes.position.array, undefined, b.groups[i], 0);
        expect(ours.corners).toEqual(ref.corners);
        expect(ours.area).toBeCloseTo(ref.area, 4);
        expect(ours.volume).toBeCloseTo(ref.volume, 4);
      }
    } finally {
      a.dispose();
      b.dispose();
    }
  },
);
it("handles empty, singleton, and open collections; releases temporary meshes after partial failure", () => {
  const live = liveGeometryCount(),
    bytes = geometryMemoryBytes(),
    empty = extrudeGeometry({ shapes: [] });
  expect(empty.groups).toEqual([]);
  expect(empty.drawCount).toBe(0);
  empty.dispose();
  const one = extrudeGeometry({ shapes: shapes.slice(0, 1), capped: false }),
    open = extrudeGeometry({ shapes, capped: false });
  expect(one.groups).toHaveLength(1);
  expect(open.groups.map((g) => g.materialIndex)).toEqual([1, 1]);
  expect(liveGeometryCount()).toBe(live + 2);
  open.dispose();
  one.dispose();
  expect(() =>
    extrudeGeometry({ shapes: [...shapes, { outline: [] }] }),
  ).toThrow();
  expect(liveGeometryCount()).toBe(live);
  expect(geometryMemoryBytes()).toBe(bytes);
});
it("clips preserved material intervals to their source, including unbounded counts", () => {
  const a = extrudeGeometry({ shape: shapes[0].outline }),
    b = a.clone();
  a.clearGroups();
  a.addGroup(3, Infinity, 8);
  a.addGroup(a.drawCount + 1, 5, 4);
  const joined = mergeGeometries([a, b], "preserve");
  try {
    expect(joined.groups.slice(0, 2)).toEqual([
      { start: 3, count: a.drawCount - 3, materialIndex: 8 },
      { start: a.drawCount, count: 0, materialIndex: 4 },
    ]);
    expect(joined.groups[2].start).toBe(a.drawCount + b.groups[0].start);
  } finally {
    joined.dispose();
    a.dispose();
    b.dispose();
  }
});

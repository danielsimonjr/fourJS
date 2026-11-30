import { expect, it } from "vitest";
import {
  ConvexHull,
  convexGeometry,
  fractureConvexHull,
  splitConvexHull,
  measureConvexHull,
} from "../src/index.js";
const box = (offset = 0) =>
  new ConvexHull(
    [-1, 1].flatMap((x) =>
      [-1, 1].flatMap((y) => [-1, 1].map((z) => ({ x: x + offset, y, z }))),
    ),
  );
it("cuts a translated cube into closed solids with the expected volumes and centroids", () => {
  const o = 1e6,
    h = box(o),
    cut = splitConvexHull(h, {
      normal: { x: 2, y: 0, z: 0 },
      constant: -2 * (o + 0.5),
    });
  const a = measureConvexHull(cut.positive!),
    b = measureConvexHull(cut.negative!);
  expect(a.volume).toBeCloseTo(2);
  expect(b.volume).toBeCloseTo(6);
  expect(a.centroid.x).toBeCloseTo(o + 0.75);
  expect(b.centroid.x).toBeCloseTo(o - 0.25);
  for (const piece of [cut.negative!, cut.positive!])
    expect(piece.containsPoint({ x: o + 0.5, y: 0, z: 0 })).toBe(true);
  expect(measureConvexHull(h).volume).toBeCloseTo(8);
});
it("handles oblique cuts through existing vertices and repeated cuts", () => {
  const h = box(),
    cut = splitConvexHull(h, { normal: { x: 1, y: 1, z: 1 }, constant: -1 });
  expect(measureConvexHull(cut.positive!).volume).toBeCloseTo(4 / 3);
  const half = splitConvexHull(cut.positive!, {
    normal: { x: 1, y: -1, z: 0 },
    constant: 0,
  });
  expect(measureConvexHull(half.positive!).volume).toBeCloseTo(2 / 3);
  expect(measureConvexHull(half.negative!).volume).toBeCloseTo(2 / 3);
});
it("preserves the uncut hull for tangencies, misses and user-defined sliver limits", () => {
  const h = box(),
    normal = { x: 1, y: 0, z: 0 };
  for (const d of [-1, 0, 1, 2]) {
    const result = splitConvexHull(h, { normal, constant: d }, d === 0 ? 2 : 0);
    expect([result.positive, result.negative]).toContain(h);
    expect([result.positive, result.negative]).toContain(null);
  }
  expect(splitConvexHull(h, { normal, constant: -0.99 }, 0.02).negative).toBe(
    h,
  );
  expect(() => splitConvexHull(h, { normal, constant: NaN })).toThrow();
  expect(() =>
    splitConvexHull(h, { normal: { x: 0, y: 0, z: 0 }, constant: 0 }),
  ).toThrow();
  expect(() => splitConvexHull(h, { normal, constant: 0 }, -1)).toThrow();
});

it("preserves an irregular solid's mass and produces watertight shared edges", () => {
  const vertices = [
    [-2, -1, -2],
    [1, -2, -1],
    [2, 1, -1],
    [0, 2, -1],
    [-1, 0, 2],
    [1, 1, 2],
    [0, -2, 1],
    [-2, 2, 0],
  ].map(([x, y, z]) => ({ x, y, z }));
  const h = new ConvexHull(vertices),
    m = measureConvexHull(h);
  for (const normal of [
    { x: 3, y: -2, z: 1 },
    { x: -1, y: 2, z: -3 },
    { x: 0.75, y: 0, z: 1 },
  ]) {
    const pieces = splitConvexHull(h, { normal, constant: 0.14 });
    const parts = [pieces.positive!, pieces.negative!].map((piece) => {
      const ids = new Map<object, number>(),
        edges = new Set<string>();
      const id = (p: object) => {
        if (!ids.has(p)) ids.set(p, ids.size);
        return ids.get(p)!;
      };
      for (const { a, b, c } of piece.faces)
        for (const [u, v] of [
          [a, b],
          [b, c],
          [c, a],
        ]) {
          const key = id(u) + "," + id(v);
          expect(edges.has(key)).toBe(false);
          edges.add(key);
        }
      for (const key of edges)
        expect(edges.has(key.split(",").reverse().join(","))).toBe(true);
      return measureConvexHull(piece);
    });
    expect(parts[0].volume + parts[1].volume).toBeCloseTo(m.volume, 11);
    for (const key of ["x", "y", "z"] as const)
      expect(
        parts.reduce((sum, p) => sum + p.centroid[key] * p.volume, 0) /
          m.volume,
      ).toBeCloseTo(m.centroid[key], 11);
  }
});

it("converts fragments to native shaded geometry and detects volumes beyond scalar range", () => {
  const h = box(),
    half = splitConvexHull(h, {
      normal: { x: 1e150, y: 0, z: 0 },
      constant: 0,
    }).positive!;
  const g = convexGeometry(half);
  expect(g.positions.length).toBe(half.faces.length * 9);
  expect(g.normals?.length).toBe(g.positions.length);
  expect(half.containsPoint({ x: -0.2, y: 0, z: 0 })).toBe(false);
  const huge = new ConvexHull([
    { x: 0, y: 0, z: 0 },
    { x: 1e200, y: 0, z: 0 },
    { x: 0, y: 1e200, z: 0 },
    { x: 0, y: 0, z: 1e200 },
  ]);
  expect(() => measureConvexHull(huge)).toThrow(/Unrepresentable/);
});

it("fractures convex solids around an impact while conserving volume", () => {
  const h = box(),
    point = { x: 0, y: 1, z: 0 },
    axis = { x: 0, y: 1, z: 0 };
  const split = (maxFragments: number) =>
    fractureConvexHull(h, point, axis, { random: () => 0.5, maxFragments });
  for (const limit of [1, 2, 4, 7]) {
    const pieces = split(limit);
    expect(pieces.length).toBe(limit);
    expect(
      pieces.reduce((sum, p) => sum + measureConvexHull(p).volume, 0),
    ).toBeCloseTo(8, 10);
  }
  const deep = fractureConvexHull(h, point, axis, {
    radialPasses: 5,
    randomPasses: 0,
    random: () => 0.5,
  });
  expect(deep).toHaveLength(32);
  expect(
    deep.reduce((sum, p) => sum + measureConvexHull(p).volume, 0),
  ).toBeCloseTo(8, 10);
  expect(() => split(0)).toThrow();
  expect(() =>
    fractureConvexHull(h, point, point, { random: () => 1 }),
  ).toThrow();
  expect(() =>
    fractureConvexHull(h, point, { x: 0, y: 0, z: 0 }, { random: () => 0 }),
  ).toThrow();
});

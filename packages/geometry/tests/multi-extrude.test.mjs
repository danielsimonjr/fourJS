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

it.each([
  [-3, 0, false],
  [0, 0, false],
  [-3, 0, true],
  [0, 0],
  [-0.5, 0.25],
  [2, 0],
  [0, 0.25],
])(
  "matches signed or flat extrusion depth %s with bevel thickness %s",
  (depth, bevelThickness, bevelEnabled = true) => {
    const cfg = {
      depth,
      steps: 3,
      bevelEnabled,
      bevelSize: 0.03,
      bevelThickness,
      bevelSegments: 2,
    };
    const native = extrudeGeometry({
        shapes,
        ...cfg,
        depthOrigin: "start",
        linearUVs: "world",
      }),
      ref = new T.ExtrudeGeometry(threeShapes, cfg);
    try {
      expect(native.drawCount).toBe(ref.attributes.position.count);
      for (let i = 0; i < native.groups.length; i++) {
        const ga = native.groups[i],
          gb = ref.groups[i],
          a = metrics(native.positions, native.indices, ga, 0),
          b = metrics(ref.attributes.position.array, undefined, gb, 0);
        expect(a.corners).toEqual(b.corners);
        expect(a.area).toBeCloseTo(b.area, 4);
        expect(a.volume).toBeCloseTo(b.volume, 4);
        for (let j = ga.start; j < ga.start + ga.count; j += 3) {
          const at = (k) =>
            new T.Vector3().fromArray(
              native.positions,
              native.indices[j + k] * 3,
            );
          const n = at(1)
            .sub(at(0))
            .cross(at(2).sub(at(0)));
          if (n.lengthSq() < 1e-15) continue;
          expect(
            n
              .normalize()
              .dot(
                new T.Vector3().fromArray(
                  native.normals,
                  3 * native.indices[j],
                ),
              ),
          ).toBeCloseTo(1, 5);
        }
      }
      const local = extrudeGeometry({ shapes, ...cfg });
      try {
        expect(local.uvs.every((v) => v >= 0 && v <= 1)).toBe(true);
      } finally {
        local.dispose();
      }
    } finally {
      native.dispose();
      ref.dispose();
    }
  },
);

it.each([false, true])(
  "welds adjacent extrusion samples at r187's coordinate-scaled tolerance (bevel=%s)",
  (bevelEnabled) => {
    const near = (p) => ({ x: p.x + 1e-9, y: p.y });
    const contour = (x, y, w, h) => {
      const [a, b, c, d] = ring(x, y, w, h);
      return [a, b, near(b), c, d, a, near(a)];
    };
    const outline = contour(100, 40, 12, 10),
      hole = contour(103, 43, 3, 2);
    const convert = (points) => points.map((p) => new T.Vector2(p.x, p.y));
    const source = new T.Shape(convert(outline));
    source.holes.push(new T.Path(convert(hole).reverse()));
    const options = {
      bevelEnabled,
      steps: 2,
      depth: 3,
      bevelThickness: 0.25,
      bevelSize: 0.15,
    };
    const ref = new T.ExtrudeGeometry(source, options);
    const mesh = extrudeGeometry({
      shape: outline,
      holes: [hole],
      depthOrigin: "start",
      ...options,
    });
    try {
      expect(mesh.groups.map((g) => [g.materialIndex, g.count])).toEqual(
        ref.groups.map((g) => [g.materialIndex, g.count]),
      );
      for (const group of mesh.groups) {
        const actual = metrics(mesh.positions, mesh.indices, group, 0),
          expected = metrics(
            ref.attributes.position.array,
            undefined,
            ref.groups[group.materialIndex],
            0,
          );
        expect(actual.corners).toEqual(expected.corners);
        expect(actual.area).toBeCloseTo(expected.area, 4);
        expect(actual.volume).toBeCloseTo(expected.volume, 4);
      }
      expect(outline).toHaveLength(7);
      expect(hole).toHaveLength(7);
    } finally {
      mesh.dispose();
      ref.dispose();
    }
  },
);

it.each([0.5e-8, 3e-8])(
  "retains corners beyond the relative extrusion weld radius (delta %s)",
  (delta) => {
    const outline = [
      { x: 100, y: 0 },
      { x: 101, y: 0 },
      { x: 101, y: delta },
      { x: 101, y: 1 },
      { x: 100, y: 1 },
    ];
    const native = extrudeGeometry({ shape: outline });
    const ref = new T.ExtrudeGeometry(
      new T.Shape(outline.map((p) => new T.Vector2(p.x, p.y))),
      { bevelEnabled: false },
    );
    try {
      expect(native.groups[1].count).toBe(ref.groups[1].count);
      expect(native.groups[1].count).toBe(delta < 1e-8 ? 24 : 30);
    } finally {
      native.dispose();
      ref.dispose();
    }
  },
);

it.each([0.4, 0.5, 0.6])(
  "measures r187 bevel degeneracy as a square hole closes (size %s)",
  (bevelSize) => {
    const shape = ring(-3, -3, 6, 6),
      hole = ring(-0.5, -0.5, 1, 1);
    const source = new T.Shape(shape.map((p) => new T.Vector2(p.x, p.y)));
    source.holes.push(
      new T.Path(hole.map((p) => new T.Vector2(p.x, p.y)).reverse()),
    );
    const options = {
      steps: 1,
      depth: 2,
      bevelEnabled: true,
      bevelSize,
      bevelSegments: 2,
      bevelThickness: 0.25,
    };
    const ref = new T.ExtrudeGeometry(source, options);
    try {
      let collapsed = 0;
      const crossings = new Set();
      const positions = ref.attributes.position;
      for (let i = 0; i < positions.count; i += 3) {
        const triangle = [0, 1, 2].map((j) =>
          new T.Vector3().fromBufferAttribute(positions, i + j),
        );
        if (new T.Triangle(...triangle).getArea() === 0) collapsed++;
        for (let j = 0; j < 3; j++) {
          let a = triangle[j],
            b = triangle[(j + 1) % 3];
          if (a.z > b.z) [a, b] = [b, a];
          if (a.z < 0 && b.z === 0 && a.x * b.x < 0 && a.y * b.y < 0) {
            const t = a.x / (a.x - b.x);
            if (Math.abs(a.y + t * (b.y - a.y)) < 1e-8)
              crossings.add(
                [
                  Math.sign(a.x),
                  Math.sign(a.y),
                  (a.z + t * (b.z - a.z)).toFixed(6),
                ].join(","),
              );
          }
        }
      }
      expect(collapsed).toBe(bevelSize === 0.5 ? 16 : 0);
      expect(crossings.size).toBe(bevelSize > 0.5 ? 4 : 0);
      if (bevelSize < 0.5)
        extrudeGeometry({ shape, holes: [hole], ...options }).dispose();
      else
        expect(() =>
          extrudeGeometry({ shape, holes: [hole], ...options }),
        ).toThrow(/collapses|reverses/);
    } finally {
      ref.dispose();
    }
  },
);

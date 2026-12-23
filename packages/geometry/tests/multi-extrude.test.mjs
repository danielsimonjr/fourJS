import { expect, it } from "vitest";
import { Triangle, Vector3 } from "@fourjs/math";
import {
  extrudeGeometry,
  mergeGeometries,
  liveGeometryCount,
  geometryMemoryBytes,
} from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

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
/** An r187 CubicBezierCurve3 recorded at the five arc-length fractions of a four-step sweep. */
function sampledCurve({ points, tangents }) {
  const at = (rows) => (fraction) => {
    const [x, y, z] = rows[fraction * 4];
    return { x, y, z };
  };
  return { getPointAt: at(points), getTangentAt: at(tangents) };
}
function metrics(p, index, g, dz) {
  const corners = new Set();
  let area = 0,
    volume = 0;
  const read = (i) =>
    new Vector3()
      .fromArray(p, 3 * (index?.[i] ?? i))
      .add(new Vector3(0, 0, dz));
  for (let i = g.start; i < g.start + g.count; i += 3) {
    const a = read(i),
      b = read(i + 1),
      c = read(i + 2);
    area += new Triangle(a, b, c).getArea();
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
    const b = reference(`swept=${swept}`);
    const path = swept ? sampledCurve(b.curve) : undefined;
    const config = {
      steps: 4,
      depth: 3,
      extrudePath: path,
      bevelEnabled: false,
    };
    const a = extrudeGeometry({ shapes, ...config });
    try {
      expect(a.groups.map((g) => [g.count, g.materialIndex])).toEqual(
        b.groups.map((g) => [g.count, g.materialIndex]),
      );
      expect(a.drawCount).toBe(b.positions.length / 3);
      for (let i = 0; i < a.groups.length; i++) {
        const ours = metrics(
            a.positions,
            a.indices,
            a.groups[i],
            swept ? 0 : 1.5,
          ),
          ref = metrics(b.positions, undefined, b.groups[i], 0);
        expect(ours.corners).toEqual(ref.corners);
        expect(ours.area).toBeCloseTo(ref.area, 4);
        expect(ours.volume).toBeCloseTo(ref.volume, 4);
      }
    } finally {
      a.dispose();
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
      ref = reference(
        `depth ${depth} thickness ${bevelThickness} bevel ${bevelEnabled}`,
      );
    try {
      expect(native.drawCount).toBe(ref.positions.length / 3);
      for (let i = 0; i < native.groups.length; i++) {
        const ga = native.groups[i],
          gb = ref.groups[i],
          a = metrics(native.positions, native.indices, ga, 0),
          b = metrics(ref.positions, undefined, gb, 0);
        expect(a.corners).toEqual(b.corners);
        expect(a.area).toBeCloseTo(b.area, 4);
        expect(a.volume).toBeCloseTo(b.volume, 4);
        for (let j = ga.start; j < ga.start + ga.count; j += 3) {
          const at = (k) =>
            new Vector3().fromArray(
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
                new Vector3().fromArray(native.normals, 3 * native.indices[j]),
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
    const options = {
      bevelEnabled,
      steps: 2,
      depth: 3,
      bevelThickness: 0.25,
      bevelSize: 0.15,
    };
    const ref = reference(`weld bevel=${bevelEnabled}`);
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
            ref.positions,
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
    try {
      // three r187 ExtrudeGeometry
      expect(native.groups[1].count).toBe(delta < 1e-8 ? 24 : 30);
    } finally {
      native.dispose();
    }
  },
);

it.each([0.4, 0.5, 0.6])(
  "accepts a bevel until it closes a square hole (size %s)",
  (bevelSize) => {
    const shape = ring(-3, -3, 6, 6),
      hole = ring(-0.5, -0.5, 1, 1);
    const options = {
      steps: 1,
      depth: 2,
      bevelEnabled: true,
      bevelSize,
      bevelSegments: 2,
      bevelThickness: 0.25,
    };
    // At 0.5, r187 emits 16 zero-area triangles. At 0.6 its bevel crosses the hole's axis on all four corners.
    if (bevelSize < 0.5)
      extrudeGeometry({ shape, holes: [hole], ...options }).dispose();
    else
      expect(() =>
        extrudeGeometry({ shape, holes: [hole], ...options }),
      ).toThrow(/collapses|reverses/);
  },
);

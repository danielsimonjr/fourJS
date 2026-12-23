import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { Vector3 } from "@fourjs/math";
import { TypefaceFont, textGeometry } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);
const data = JSON.parse(
  readFileSync(
    new URL("./fixtures/helvetiker_regular.typeface.json", import.meta.url),
    "utf8",
  ),
);
const native = new TypefaceFont(data);

/** An r187 CubicBezierCurve3 sampled by arc length at the ends of each step. */
function sweepPath(steps) {
  const { points, tangents } = reference(`path in ${steps} steps`);
  const at = (rows) => (fraction) => {
    const [x, y, z] = rows[Math.round(fraction * steps)];
    return { x, y, z };
  };
  return { getPointAt: at(points), getTangentAt: at(tangents) };
}
const ascending = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
function signature(p, n, uv, start, count) {
  const rows = new Map();
  for (let i = start; i < start + count; i += 3) {
    const keys = [];
    for (let j = i; j < i + 3; j++)
      keys.push(
        [p[3 * j], p[3 * j + 1], p[3 * j + 2], uv[j * 2], uv[j * 2 + 1]]
          .map((x) => Math.round(x * 1000))
          .join(","),
      );
    rows.set(keys.sort().join("|"), Array.from(n.slice(3 * i, 3 * i + 3)));
  }
  return rows;
}
/** The digest of the sorted wall triangles, and their normals in that order. */
function wallMetrics(positions, normals, uvs, start, count) {
  const rows = signature(positions, normals, uvs, start, count);
  const keys = [...rows.keys()].sort(ascending);
  return {
    triangles: keys.length,
    digest: createHash("sha256").update(keys.join("\n")).digest("hex"),
    normals: Float32Array.from(keys.flatMap((key) => rows.get(key))),
  };
}
function capMetrics(pos, start, count) {
  let area = 0;
  const points = new Set(),
    normals = [];
  for (let i = start; i < start + count; i += 3) {
    const [p, q, r] = [0, 1, 2].map((j) =>
      new Vector3().fromArray(pos, 3 * (i + j)),
    );
    for (const corner of [p, q, r])
      points.add(
        corner
          .toArray()
          .map((v) => Math.round(v * 1000))
          .join(","),
      );
    const cross = q.sub(p).cross(r.sub(p));
    area += cross.length() / 2;
    if (cross.lengthSq() > 1e-16) normals.push([i, cross.normalize()]);
  }
  return { points: [...points].sort(ascending), area, normals };
}
it.each([
  ["default", "Bi", {}],
  [
    "reverse extrusion of holed glyph",
    "B",
    { size: 3, depth: -2, steps: 3, curveSegments: 5 },
  ],
  [
    "swept path ignores negative axial depth",
    "B",
    {
      size: 3,
      depth: -2,
      steps: 3,
      curveSegments: 5,
      extrudePath: sweepPath(3),
    },
  ],
  [
    "beveled holes",
    "B 8",
    {
      size: 30,
      depth: 4,
      steps: 2,
      curveSegments: 5,
      bevelEnabled: true,
      bevelSegments: 3,
      bevelSize: 0.12,
      bevelOffset: 0.04,
      bevelThickness: 0.25,
    },
  ],
  [
    "swept rtl",
    "Bi",
    {
      direction: "rtl",
      size: 2,
      steps: 5,
      curveSegments: 4,
      extrudePath: sweepPath(5),
    },
  ],
  [
    "vertical",
    "i\nB",
    { direction: "tb", size: 3, depth: 1, curveSegments: 3 },
  ],
])(
  "matches recorded r187 TextGeometry on Helvetiker %s",
  (name, text, config) => {
    const a = textGeometry(text, { ...config, font: native });
    // Groups, the points and area of each cap, and the metrics of each wall.
    const { groups, ranges } = reference(name);
    try {
      expect(a.groups).toEqual(groups);
      for (const [i, { start, count, materialIndex }] of a.groups.entries()) {
        if (materialIndex === 1) {
          const ours = wallMetrics(a.positions, a.normals, a.uvs, start, count),
            upstream = ranges[`wall ${i}`];
          expect([ours.triangles, ours.digest]).toEqual([
            upstream.triangles,
            upstream.digest,
          ]);
          let error = 0;
          for (const [k, n] of ours.normals.entries())
            error = Math.max(error, Math.abs(n - upstream.normals[k]));
          expect(error).toBeLessThan(0.0001);
        } else {
          const { points, area, normals } = capMetrics(
              a.positions,
              start,
              count,
            ),
            upstream = ranges[`cap ${i}`];
          for (const [vertex, normal] of normals)
            expect(
              normal.dot(new Vector3().fromArray(a.normals, 3 * vertex)),
            ).toBeCloseTo(1, 4);
          expect(points).toEqual(upstream.points);
          expect(area).toBeCloseTo(upstream.area, 3);
        }
      }
    } finally {
      a.dispose();
    }
  },
);
it("preserves centered solids for the native font entry and emits distinct slots across glyphs", () => {
  const g = native.geometry("BB", {
    size: 3,
    depth: 2,
    bevelEnabled: true,
    bevelThickness: 0.15,
    bevelSize: 0.02,
    steps: 2,
  });
  const swept = native.geometry("i", {
    size: 2,
    extrudePath: sweepPath(3),
    steps: 3,
    uvMapper: (part) => Array(3).fill({ x: part === "cap" ? 0 : 1, y: 1 }),
  });
  try {
    expect(g.computeBounds().min.z).toBeCloseTo(-1.15);
    expect(g.computeBounds().max.z).toBeCloseTo(1.15);
    expect(g.groups.map((x) => x.materialIndex)).toEqual([0, 1, 0, 1]);
    for (const { start, count, materialIndex } of swept.groups)
      for (let i = start; i < start + count; i++)
        expect(swept.uvs[i * 2]).toBe(materialIndex);
    expect(() => textGeometry("B", { font: native, curveSegments: 0 })).toThrow(
      "curveSegments",
    );
    const blank = textGeometry(" ", { font: native });
    expect(blank.vertexCount).toBe(0);
    blank.dispose();
  } finally {
    g.dispose();
    swept.dispose();
  }
});

it("classifies nested glyph contours before sampling the requested display resolution", () => {
  const fontData = {
    resolution: 10,
    boundingBox: { yMax: 10, yMin: -4 },
    underlineThickness: 1,
    ascender: 10,
    glyphs: {
      A: {
        ha: 12,
        o: "m 0 0 q 10 0 5 -8 l 10 10 l 0 10 l 0 0 m 4 -2.5 l 6 -2.5 l 5 -1 l 4 -2.5",
      },
    },
  };
  const nativeFont = new TypefaceFont(fontData);
  for (const curveSegments of [1, 2, 4, 12]) {
    const options = { size: 10, depth: 1, curveSegments };
    const actual = textGeometry("A", { font: nativeFont, ...options });
    // Groups and sorted wall triangles of the r187 TextGeometry.
    const { groups, wall } = reference(
      `nested glyph with ${curveSegments} segments`,
    );
    try {
      expect(actual.groups).toEqual(groups);
      const w = actual.groups[1];
      const ours = signature(
        actual.positions,
        actual.normals,
        actual.uvs,
        w.start,
        w.count,
      );
      expect([...ours.keys()].sort(ascending)).toEqual(wall);
    } finally {
      actual.dispose();
    }
  }
});

it("matches the fontless default extrusion and empty glyph attribute streams", () => {
  const extruded = { size: 3, depth: 20 };
  for (const [name, actual] of [
    ["no arguments", textGeometry()],
    ["fontless text", textGeometry("abc", extruded)],
    ["empty text", textGeometry("", { font: native })],
  ]) {
    const ref = reference(name);
    try {
      expect(actual.groups).toEqual(ref.groups);
      expect(actual.vertexCount).toBe(ref.vertexCount);
      expect(actual.uvs.length).toBe(ref.uvs);
      expect(actual.normals.length).toBe(ref.normals);
      const bounds = (v) => [Math.min(...v), Math.max(...v)];
      for (let axis = 0; axis < 3; axis++)
        expect(
          bounds(actual.positions.filter((_, i) => i % 3 === axis)),
        ).toEqual(ref.bounds[axis]);
      for (const [i, group] of actual.groups.entries()) {
        const { start, count, materialIndex } = group;
        if (materialIndex === 1) {
          const { triangles, digest, normals } = wallMetrics(
            actual.positions,
            actual.normals,
            actual.uvs,
            start,
            count,
          );
          const wall = ref.ranges[`wall ${i}`];
          expect([triangles, digest]).toEqual([wall.triangles, wall.digest]);
          for (const [k, normal] of normals.entries())
            expect(normal).toBeCloseTo(wall.normals[k], 5);
        }
      }
    } finally {
      actual.dispose();
    }
  }
});

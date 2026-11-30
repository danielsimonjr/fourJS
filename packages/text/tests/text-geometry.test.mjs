import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import * as T from "three";
import { TextGeometry } from "three/addons/geometries/TextGeometry.js";
import { Font } from "three/addons/loaders/FontLoader.js";
import { TypefaceFont, textGeometry } from "../src/index.js";
const data = JSON.parse(
  readFileSync(
    new URL("./fixtures/helvetiker_regular.typeface.json", import.meta.url),
    "utf8",
  ),
);
const native = new TypefaceFont(data),
  reference = new Font(data);
const path = new T.CubicBezierCurve3(
  new T.Vector3(2, 3, 4),
  new T.Vector3(4, 1, 20),
  new T.Vector3(8, 4, 34),
  new T.Vector3(12, 2, 52),
);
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
    { size: 3, depth: -2, steps: 3, curveSegments: 5, extrudePath: path },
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
      extrudePath: path,
    },
  ],
  [
    "vertical",
    "i\nB",
    { direction: "tb", size: 3, depth: 1, curveSegments: 3 },
  ],
])("matches real r187 TextGeometry on Helvetiker %s", (_, text, config) => {
  const a = textGeometry(text, { ...config, font: native }),
    b = new TextGeometry(text, { ...config, font: reference });
  try {
    expect(a.groups).toEqual(b.groups);
    for (const { start, count, materialIndex } of a.groups) {
      if (materialIndex === 1) {
        const ours = signature(a.positions, a.normals, a.uvs, start, count),
          upstream = signature(
            b.attributes.position.array,
            b.attributes.normal.array,
            b.attributes.uv.array,
            start,
            count,
          );
        expect(new Set(ours.keys())).toEqual(new Set(upstream.keys()));
        let error = 0;
        for (const [key, n] of ours)
          for (let k = 0; k < 3; k++)
            error = Math.max(error, Math.abs(n[k] - upstream.get(key)[k]));
        expect(error).toBeLessThan(0.0001);
      } else {
        function capMetrics(pos, normal) {
          const p = new T.Vector3(),
            q = new T.Vector3(),
            r = new T.Vector3(),
            cross = new T.Vector3(),
            n = new T.Vector3();
          let area = 0;
          const points = new Set();
          for (let i = start; i < start + count; i += 3) {
            const corners = [p, q, r];
            for (let j = 0; j < 3; j++) {
              corners[j].fromArray(pos, 3 * (i + j));
              points.add(
                corners[j]
                  .toArray()
                  .map((v) => Math.round(v * 1000))
                  .join(","),
              );
            }
            cross.crossVectors(q.sub(p), r.sub(p));
            area += cross.length() / 2;
            if (cross.lengthSq() > 1e-16)
              expect(
                cross.normalize().dot(n.fromArray(normal, 3 * i)),
              ).toBeCloseTo(1, 4);
          }
          return { points, area };
        }
        const ours = capMetrics(a.positions, a.normals),
          upstream = capMetrics(
            b.attributes.position.array,
            b.attributes.normal.array,
          );
        expect(ours.points).toEqual(upstream.points);
        expect(ours.area).toBeCloseTo(upstream.area, 3);
      }
    }
  } finally {
    a.dispose();
    b.dispose();
  }
});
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
    extrudePath: path,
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
  const nativeFont = new TypefaceFont(fontData),
    refFont = new Font(fontData);
  for (const curveSegments of [1, 2, 4, 12]) {
    const options = { size: 10, depth: 1, curveSegments };
    const actual = textGeometry("A", { font: nativeFont, ...options });
    const expected = new TextGeometry("A", { font: refFont, ...options });
    try {
      expect(actual.groups).toEqual(expected.groups);
      const w = actual.groups[1];
      expect(
        new Set(
          signature(
            actual.positions,
            actual.normals,
            actual.uvs,
            w.start,
            w.count,
          ).keys(),
        ),
      ).toEqual(
        new Set(
          signature(
            expected.attributes.position.array,
            expected.attributes.normal.array,
            expected.attributes.uv.array,
            w.start,
            w.count,
          ).keys(),
        ),
      );
    } finally {
      actual.dispose();
      expected.dispose();
    }
  }
});

it("matches the fontless default extrusion and empty glyph attribute streams", () => {
  for (const [actual, ref] of [
    [textGeometry(), new TextGeometry()],
    [
      textGeometry("abc", { size: 3, depth: 20 }),
      new TextGeometry("abc", { size: 3, depth: 20 }),
    ],
    [
      textGeometry("", { font: native }),
      new TextGeometry("", { font: reference }),
    ],
  ]) {
    try {
      expect(actual.groups).toEqual(ref.groups);
      expect(actual.vertexCount).toBe(ref.attributes.position.count);
      expect(actual.uvs.length).toBe(ref.attributes.uv.array.length);
      expect(actual.normals.length).toBe(ref.attributes.normal.array.length);
      const bounds = (v) => [Math.min(...v), Math.max(...v)];
      for (let axis = 0; axis < 3; axis++)
        expect(
          bounds(actual.positions.filter((_, i) => i % 3 === axis)),
        ).toEqual(
          bounds(
            ref.attributes.position.array.filter((_, i) => i % 3 === axis),
          ),
        );
      for (const { start, count, materialIndex } of actual.groups) {
        if (materialIndex === 1) {
          const ours = signature(
              actual.positions,
              actual.normals,
              actual.uvs,
              start,
              count,
            ),
            theirs = signature(
              ref.attributes.position.array,
              ref.attributes.normal.array,
              ref.attributes.uv.array,
              start,
              count,
            );
          expect(new Set(ours.keys())).toEqual(new Set(theirs.keys()));
          for (const [key, normal] of ours)
            for (let i = 0; i < 3; i++)
              expect(normal[i]).toBeCloseTo(theirs.get(key)[i], 5);
        }
      }
    } finally {
      actual.dispose();
      ref.dispose();
    }
  }
});

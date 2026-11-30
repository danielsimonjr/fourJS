import { expect, it } from "vitest";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { roundedBoxGeometry } from "../src/index.js";

it.each([
  [2, 0.1],
  [3, 0.35],
  [4, 1.7],
  [12, 0.75],
])(
  "maps all six material faces and curved UV intervals like r187 at %i subdivisions",
  (segments, radius) => {
    const options = { width: 2, height: 3, depth: 4, segments, radius },
      actual = roundedBoxGeometry({ ...options, uvMode: "rounded" }),
      ref = new RoundedBoxGeometry(2, 3, 4, segments, radius);
    const key = (v) => v.map((n) => Math.round(n * 1e5)).join(",");
    function faceUVs(pos, normal, uv, index, group) {
      const out = new Map();
      for (let j = group.start; j < group.start + group.count; j++) {
        const i = index?.[j] ?? j;
        const k = key([
          ...pos.slice(3 * i, 3 * i + 3),
          ...normal.slice(3 * i, 3 * i + 3),
        ]);
        out.set(k, Array.from(uv.slice(2 * i, 2 * i + 2)));
      }
      return out;
    }
    try {
      expect(actual.groups.map((g) => g.materialIndex)).toEqual([
        0, 1, 2, 3, 4, 5,
      ]);
      expect(actual.groups.reduce((n, g) => n + g.count, 0)).toBe(
        actual.drawCount,
      );
      for (const group of actual.groups) {
        const a = faceUVs(
          actual.positions,
          actual.normals,
          actual.uvs,
          actual.indices,
          group,
        );
        const b = faceUVs(
          ref.attributes.position.array,
          ref.attributes.normal.array,
          ref.attributes.uv.array,
          undefined,
          ref.groups[group.materialIndex],
        );
        expect(new Set(a.keys())).toEqual(new Set(b.keys()));
        for (const [k, v] of a)
          expect(v).toEqual(b.get(k).map((n) => expect.closeTo(n, 5)));
      }
    } finally {
      actual.dispose();
      ref.dispose();
    }
  },
);

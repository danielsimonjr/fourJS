import { expect, it } from "vitest";
import { skyscraperGeometry } from "../src/skyscraper.ts";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

/** Compares surface area and spatial extents independently of triangulation and vertex order. */
function metrics(positions, ids) {
  const areas = new Float64Array(9),
    extents = Array.from({ length: 9 }, () => [
      Infinity,
      Infinity,
      Infinity,
      -Infinity,
      -Infinity,
      -Infinity,
    ]);
  for (let i = 0; i < ids.length; i += 3) {
    const p = i * 3,
      zone = ids[i],
      box = extents[zone];
    for (let k = 0; k < 9; k++) {
      const d = k % 3;
      box[d] = Math.min(box[d], positions[p + k]);
      box[d + 3] = Math.max(box[d + 3], positions[p + k]);
    }
    const ax = positions[p + 3] - positions[p],
      ay = positions[p + 4] - positions[p + 1],
      az = positions[p + 5] - positions[p + 2];
    const bx = positions[p + 6] - positions[p],
      by = positions[p + 7] - positions[p + 1],
      bz = positions[p + 8] - positions[p + 2];
    areas[zone] +=
      Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx) / 2;
  }
  return { areas, extents };
}
/** Zone, room center and room size of each glazed pane, one row per six vertices. */
function panesOf(ids, center, size) {
  const panes = [];
  for (let i = 0; i < ids.length;) {
    if (ids[i] === 4 || ids[i] === 6) {
      panes.push([
        ids[i],
        ...center.slice(3 * i, 3 * i + 3),
        ...size.slice(2 * i, 2 * i + 2),
      ]);
      i += 6;
    } else i++;
  }
  return panes;
}
it.each([
  { seed: 12, totalHeight: 36 },
  {
    seed: 35,
    totalHeight: 75,
    baseStyle: "arcade",
    tierFractions: { base: 0.3, crown: 0.15 },
  },
  {
    seed: 93,
    totalHeight: 60,
    bayWidth: 2.2,
    chamferWidth: 0,
    stringCourseEvery: 0,
  },
  {
    seed: 209,
    totalHeight: 45,
    baseStyle: "storefront",
    footprint: { width: 21, depth: 18 },
    chamferCornerX: -1,
    chamferCornerZ: -1,
    acChance: 0,
    setbackDepth: 0,
  },
])(
  "reproduces r187 facade areas, extents and window room coordinates for %j",
  (options) => {
    const expected = reference(JSON.stringify(options));
    const g = skyscraperGeometry(options);
    try {
      const ids = g.getAttribute("partId").array;
      const actual = metrics(g.positions, ids);
      for (let zone = 0; zone < 9; zone++) {
        expect(
          Math.abs(actual.areas[zone] - expected.areas[zone]),
        ).toBeLessThan(0.005);
        actual.extents[zone].forEach((v, i) => {
          if (Number.isFinite(v))
            expect(v).toBeCloseTo(expected.extents[zone][i], 4);
          else expect(v).toBe(expected.extents[zone][i]);
        });
      }
      const panes = panesOf(
        ids,
        g.getAttribute("roomCenter").array,
        g.getAttribute("roomSize").array,
      );
      let error = 0;
      expect(panes).toHaveLength(expected.panes.length / 6);
      for (const [i, pane] of panes.entries()) {
        const other = expected.panes.subarray(6 * i, 6 * i + 6);
        expect(pane[0]).toBe(other[0]);
        for (let k = 1; k < 6; k++)
          error = Math.max(error, Math.abs(pane[k] - other[k]));
      }
      expect(panes.length).toBeGreaterThan(30);
      expect(error).toBeLessThan(0.00001);
      expect(g.groups.reduce((n, r) => n + r.count, 0)).toBe(g.vertexCount);
    } finally {
      g.dispose();
    }
  },
);
it("bounds invalid facade dimensions, tier counts and bay allocations", () => {
  for (const o of [
    { floorHeight: 0 },
    { footprint: { width: NaN, depth: 1 } },
    { tierFractions: { base: 1, crown: 0.2 } },
    { pierWidth: 5, bayWidth: 2 },
    { totalHeight: 1e9 },
    { stringCourseEvery: 0.01 },
    { setbackDepth: -1 },
  ])
    expect(() => skyscraperGeometry(o)).toThrow(RangeError);
});

import { expect, it } from "vitest";
import { SkyscraperGenerator } from "three/addons/generators/city/SkyscraperGenerator.js";
import { skyscraperGeometry } from "../src/skyscraper.ts";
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
    const generator = new SkyscraperGenerator(options),
      reference = generator.build().geometry,
      g = skyscraperGeometry(options);
    try {
      const ids = g.getAttribute("partId").array,
        refIds = reference.attributes.partId.array;
      const actual = metrics(g.positions, ids),
        expected = metrics(reference.attributes.position.array, refIds);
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
      let native = 0,
        oracle = 0;
      const center = g.getAttribute("roomCenter").array,
        size = g.getAttribute("roomSize").array;
      const refCenter = reference.attributes.roomCenter.array,
        refSize = reference.attributes.roomSize.array;
      let error = 0,
        panes = 0;
      while (native < ids.length && oracle < refIds.length) {
        while (native < ids.length && ids[native] !== 4 && ids[native] !== 6)
          native++;
        while (
          oracle < refIds.length &&
          refIds[oracle] !== 4 &&
          refIds[oracle] !== 6
        )
          oracle++;
        if (native === ids.length || oracle === refIds.length) break;
        for (let k = 0; k < 3; k++)
          error = Math.max(
            error,
            Math.abs(center[3 * native + k] - refCenter[3 * oracle + k]),
          );
        for (let k = 0; k < 2; k++)
          error = Math.max(
            error,
            Math.abs(size[2 * native + k] - refSize[2 * oracle + k]),
          );
        expect(ids[native]).toBe(refIds[oracle]);
        native += 6;
        oracle += 6;
        panes++;
      }
      expect(panes).toBeGreaterThan(30);
      expect(error).toBeLessThan(0.00001);
      expect(g.groups.reduce((n, r) => n + r.count, 0)).toBe(g.vertexCount);
    } finally {
      g.dispose();
      reference.dispose();
      generator.mesh.material.dispose();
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

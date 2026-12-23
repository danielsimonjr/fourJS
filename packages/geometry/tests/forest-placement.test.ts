import { expect, it } from "vitest";
import {
  forestCanopyGeometry,
  generateTerrain,
  placeForest,
} from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it.each([1, 87, 0])(
  "matches r187 baked placement, canopy vertices and instance fields for seed %i",
  (seed) => {
    const terrain = generateTerrain({ segments: 16, seed: 5, size: 60 });
    const opts = {
      seed,
      count: 39,
      detail: 1,
      minSlope: 0.35,
      altitudeMax: 0.8,
    };
    const ref = reference(`seed ${seed}`),
      canopy = reference("canopy");
    const native = placeForest(terrain, opts),
      geometry = forestCanopyGeometry(opts);
    try {
      expect(native.count).toBeGreaterThan(0);
      expect(native.count).toBe(ref.count);
      expect(native.matrices).toEqual(ref.matrices);
      for (const key of ["cull", "region"] as const)
        expect(native[key]).toEqual(ref[key]);
      expect(Array.from(geometry.indices!)).toEqual(canopy.indices);
      expect(geometry.positions).toEqual(canopy.positions);
      expect(geometry.normals).toEqual(canopy.normals);
      expect(geometry.getAttribute("ao")!.array).toEqual(canopy.ao);
    } finally {
      geometry.dispose();
      terrain.geometry.dispose();
    }
  },
);
it("bounds failed placement and rejects invalid storage dimensions", () => {
  const terrain = {
    parameters: { size: 3 },
    minY: 0,
    maxY: 1,
    sampleHeight: () => 0.2,
    sampleSlope: () => 0,
  };
  for (const options of [
    { count: 0 },
    { count: 2 },
    { count: 3, altitudeMin: 0.5 },
    { count: 4, minSlope: 0, densityFrequency: 0 },
  ])
    expect(placeForest(terrain, options).count).toBeLessThanOrEqual(
      options.count,
    );
  expect(() => placeForest(terrain, { count: -1 })).toThrow();
  expect(() => placeForest({ ...terrain, maxY: 0 })).toThrow();
  expect(() => forestCanopyGeometry({ detail: -1 })).toThrow();
});

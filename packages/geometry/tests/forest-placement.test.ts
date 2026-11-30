import { expect, it } from "vitest";
import { ForestGenerator } from "three/addons/generators/ForestGenerator.js";
import { TerrainGenerator } from "three/addons/generators/TerrainGenerator.js";
import { placeForest, forestCanopyGeometry } from "../src/index.js";

it.each([1, 87, 0])(
  "matches r187 baked placement, canopy vertices and instance fields for seed %i",
  (seed) => {
    const terrain = new TerrainGenerator({ segments: 16, seed: 5, size: 60 });
    terrain.build();
    const opts = {
      seed,
      count: 39,
      detail: 1,
      minSlope: 0.35,
      altitudeMax: 0.8,
    };
    const ref = new ForestGenerator(opts);
    ref.build(terrain);
    const native = placeForest(
        {
          parameters: terrain.parameters,
          minY: terrain.minY!,
          maxY: terrain.maxY!,
          sampleHeight: (x, z) => terrain.sampleHeight(x, z),
          sampleSlope: (x, z) => terrain.sampleSlope(x, z),
        },
        opts,
      ),
      geometry = forestCanopyGeometry(opts);
    try {
      const mesh = ref.mesh!;
      expect(native.count).toBeGreaterThan(0);
      expect(native.count).toBe(mesh.count);
      expect(native.matrices).toEqual(
        mesh.instanceMatrix.array.slice(0, native.count * 16),
      );
      for (const key of ["cull", "region"] as const)
        expect(native[key]).toEqual(
          mesh.geometry.getAttribute(key).array.slice(0, native[key].length),
        );
      expect(Array.from(geometry.indices!)).toEqual(
        Array.from(mesh.geometry.index!.array),
      );
      expect(geometry.positions).toEqual(
        mesh.geometry.getAttribute("position").array,
      );
      expect(geometry.normals).toEqual(
        mesh.geometry.getAttribute("normal").array,
      );
      expect(geometry.getAttribute("ao")!.array).toEqual(
        mesh.geometry.getAttribute("ao").array,
      );
    } finally {
      geometry.dispose();
      ref.dispose();
      terrain.dispose();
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

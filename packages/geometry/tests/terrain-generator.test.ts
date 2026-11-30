import { expect, it } from "vitest";
import { TerrainGenerator } from "three/addons/generators/TerrainGenerator.js";
import { generateTerrain } from "../src/index.js";

it.each([
  { seed: 0, segments: 1, talusPasses: 0 },
  { seed: 81, segments: 17, talusPasses: 8, talus: 0.01 },
  { seed: 13, segments: 256, talusPasses: 0, octaves: 1 },
])(
  "matches r187 grid, normals and interpolated queries for seed $seed",
  (options) => {
    const ref = new TerrainGenerator(options);
    ref.build();
    const generated = generateTerrain(options);
    try {
      expect(generated.heights).toEqual(ref.heights);
      expect(generated.minY).toBe(ref.minY);
      expect(generated.maxY).toBe(ref.maxY);
      expect(generated.gridSize).toBe(ref.gridSize);
      expect(generated.geometry.positions).toEqual(
        ref.geometry!.attributes.position.array,
      );
      expect(generated.geometry.normals).toEqual(
        ref.geometry!.attributes.normal.array,
      );
      expect(generated.geometry.indices).toEqual(ref.geometry!.index!.array);
      for (const [x, z] of [
        [-400, 0],
        [0, 110],
        [100, -100],
        [-3.5, 7.8],
      ]) {
        expect(generated.sampleHeight(x, z)).toBe(ref.sampleHeight(x, z));
        expect(generated.sampleSlope(x, z)).toBe(ref.sampleSlope(x, z));
      }
    } finally {
      ref.dispose();
      generated.geometry.dispose();
    }
  },
);
it("rejects invalid allocation dimensions and unbounded iterations", () => {
  for (const options of [
    { segments: 0 },
    { segments: 1025 },
    { size: 0 },
    { octaves: 0 },
    { octaves: 17 },
    { talusPasses: 129 },
    { talusPasses: -1 },
    { gain: -1 },
    { valleyBias: 0 },
    { erosion: -1 },
    { frequency: Infinity },
  ])
    expect(() => generateTerrain(options)).toThrow(RangeError);
});

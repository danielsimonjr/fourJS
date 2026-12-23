import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import { generateTerrain } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

/** Large arrays are recorded by type, length and hash. */
function digest(array: Float32Array | Uint16Array | Uint32Array) {
  if (array.length <= 5000) return array;
  const bytes = new Uint8Array(
    array.buffer,
    array.byteOffset,
    array.byteLength,
  );
  return {
    type: array.constructor.name,
    length: array.length,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };
}

it.each([
  { seed: 0, segments: 1, talusPasses: 0 },
  { seed: 81, segments: 17, talusPasses: 8, talus: 0.01 },
  { seed: 13, segments: 256, talusPasses: 0, octaves: 1 },
])(
  "matches r187 grid, normals and interpolated queries for seed $seed",
  (options) => {
    const queries = [
      [-400, 0],
      [0, 110],
      [100, -100],
      [-3.5, 7.8],
    ];
    const ref = reference(`terrain for seed ${options.seed}`);
    const generated = generateTerrain(options);
    try {
      expect(digest(generated.heights)).toEqual(ref.heights);
      expect(generated.minY).toBe(ref.minY);
      expect(generated.maxY).toBe(ref.maxY);
      expect(generated.gridSize).toBe(ref.gridSize);
      expect(digest(generated.geometry.positions)).toEqual(ref.position);
      expect(digest(generated.geometry.normals!)).toEqual(ref.normal);
      expect(digest(generated.geometry.indices!)).toEqual(ref.index);
      for (const [i, [x, z]] of queries.entries()) {
        expect(generated.sampleHeight(x, z)).toBe(ref.queries[i][0]);
        expect(generated.sampleSlope(x, z)).toBe(ref.queries[i][1]);
      }
    } finally {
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

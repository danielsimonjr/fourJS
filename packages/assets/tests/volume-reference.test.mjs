import { Volume } from "three/addons/misc/Volume.js";
import { expect, it } from "vitest";
import {
  nrrdVoxelCoordinates,
  nrrdVoxelIndex,
  nrrdValueRange,
} from "../src/index.js";

it("matches r187 voxel addresses and extrema in an asymmetric floating-point volume", () => {
  const sizes = [2, 3, 4];
  const data = Float32Array.from({ length: 24 }, (_, i) => i - 6);
  data[0] = NaN;
  const volume = { sizes, data };
  const reference = new Volume(...sizes, "float", data.buffer);
  for (let i = 0; i < data.length; i++) {
    const coords = nrrdVoxelCoordinates(volume, i);
    expect(coords).toEqual(reference.reverseAccess(i));
    const index = nrrdVoxelIndex(volume, ...coords);
    expect(index).toBe(reference.access(...coords));
    expect(data[index]).toBe(reference.getData(...coords));
  }
  for (const coords of [
    [-1, 0, 0],
    [0, 3, 0],
    [0, 0, 4],
    [0.5, 0, 0],
    [2, 0, 0],
    [0, -1, 0],
    [0, 0, -1],
    [0, 0.5, 0],
    [0, 0, 0.5],
  ])
    expect(() => nrrdVoxelIndex(volume, ...coords)).toThrow(RangeError);
  for (const index of [-1, 0.5, 24])
    expect(() => nrrdVoxelCoordinates(volume, index)).toThrow(RangeError);
  expect(nrrdValueRange(volume)).toEqual(reference.computeMinMax());
  data.fill(NaN);
  expect(nrrdValueRange(volume)).toEqual(reference.computeMinMax());
});

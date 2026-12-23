import { expect, it } from "vitest";
import {
  nrrdVoxelCoordinates,
  nrrdVoxelIndex,
  nrrdValueRange,
} from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it("matches r187 voxel addresses and extrema in an asymmetric floating-point volume", () => {
  const r187 = recording.inOrder("voxel addresses and extrema in");

  const sizes = [2, 3, 4];
  const data = Float32Array.from({ length: 24 }, (_, i) => i - 6);
  data[0] = NaN;
  const volume = { sizes, data };
  for (let i = 0; i < data.length; i++) {
    const coords = nrrdVoxelCoordinates(volume, i);
    expect(coords).toEqual(r187("reverseAccess"));
    const index = nrrdVoxelIndex(volume, ...coords);
    expect(index).toBe(r187("access"));
    expect(data[index]).toBe(r187("getData"));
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
  expect(nrrdValueRange(volume)).toEqual([-5, 17]);
  data.fill(NaN);
  expect(nrrdValueRange(volume)).toEqual([Infinity, -Infinity]);
});

it("compares singleton axes and signed samples in a thin volume", () => {
  const r187 = recording.inOrder("singleton axes and signed samples in a thin");

  const sizes = [1, 4, 1];
  const data = new Int16Array([-32768, 0, 32767, -11]);
  const volume = { sizes, data };
  expect(nrrdValueRange(volume)).toEqual([-32768, 32767]);
  for (let i = 0; i < data.length; i++) {
    const coords = nrrdVoxelCoordinates(volume, i);
    expect(coords).toEqual(r187("reverseAccess"));
    expect(data[nrrdVoxelIndex(volume, ...coords)]).toBe(r187("getData"));
  }
});

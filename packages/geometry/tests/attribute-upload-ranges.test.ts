import { expect, it } from "vitest";
import {
  BufferAttribute,
  Float16BufferAttribute,
  markAttributeRangesDirty,
} from "../src/index.js";
it("merges nearby scalar edits and leaves each backend's revision independent", () => {
  const a = new BufferAttribute(new Uint8Array(12), 3, true);
  markAttributeRangesDirty(a, []);
  expect(a.version).toBe(0);
  markAttributeRangesDirty(a, [
    { start: 7, count: 1 },
    { start: 1, count: 2 },
    { start: 2, count: 3 },
    { start: 5, count: 1 },
  ]);
  expect(a.uploadRangesSince?.(0)).toEqual([
    { start: 1, count: 5 },
    { start: 7, count: 1 },
  ]);
  expect(a.uploadRangesSince?.(0)).toHaveLength(2);
  expect(a.uploadRangesSince?.(-1)).toBeUndefined();
  markAttributeRangesDirty(a, [{ start: 1, count: 1 }]);
  expect(a.uploadRangesSince?.(0)).toBeUndefined();
  expect(a.uploadRangesSince?.(1)).toHaveLength(1);
  a.markDirty();
  expect(a.uploadRangesSince?.(1)).toBeUndefined();
  for (const [start, count] of [
    [0.5, 1],
    [-1, 1],
    [0, 0.5],
    [0, 0],
    [11, 2],
  ])
    expect(() => markAttributeRangesDirty(a, [{ start, count }])).toThrow(
      RangeError,
    );
  const f = new Float16BufferAttribute([0x3800, 0x3c00], 1);
  expect([...f.toFloat32(1, 1)]).toEqual([1]);
  const fp = new BufferAttribute(new Float32Array([1, 2]), 1);
  expect([...fp.toFloat32(1, 1)]).toEqual([2]);
});

import { expect, it } from "vitest";
import { expandDrawIndices } from "../src/index.js";
it("expands indexed fans and alternating strips without losing sparse vertex IDs", () => {
  expect(expandDrawIndices("triangle-fan", 100000, [80000, 8, 7, 6])).toEqual(
    Uint32Array.of(80000, 8, 7, 80000, 7, 6),
  );
  expect(expandDrawIndices("triangle-strip", 4)).toEqual(
    Uint16Array.of(0, 1, 2, 2, 1, 3),
  );
  expect(expandDrawIndices("line-loop", 3)).toEqual(
    Uint16Array.of(0, 1, 1, 2, 2, 0),
  );
  expect(expandDrawIndices("line-strip", 3)).toEqual(
    Uint16Array.of(0, 1, 1, 2),
  );
  expect(expandDrawIndices("triangle-fan", 2)).toHaveLength(0);
  expect(() => expandDrawIndices("line-strip", 2, [1, 2])).toThrow(RangeError);
  expect(() => expandDrawIndices("line-strip", -1)).toThrow(RangeError);
});

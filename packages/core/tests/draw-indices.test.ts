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

it("retains indexed line order and closes only a loop", () => {
  for (const indices of [
    Uint8Array.of(3, 0, 2),
    Uint16Array.of(3, 0, 2),
    Uint32Array.of(3, 0, 2),
  ]) {
    expect(expandDrawIndices("line-strip", 4, indices)).toEqual(
      Uint16Array.of(3, 0, 0, 2),
    );
    expect(expandDrawIndices("line-loop", 4, indices)).toEqual(
      Uint16Array.of(3, 0, 0, 2, 2, 3),
    );
    expect(() => expandDrawIndices("line-loop", 3, indices)).toThrow(
      /outside vertex stream/,
    );
  }
});

it("rejects malformed draw inputs before allocating the output stream", () => {
  // @ts-expect-error External data can carry an unknown topology.
  expect(() => expandDrawIndices("points", 4)).toThrow(
    /Invalid connected topology/,
  );
  for (const length of [-1, 1.5, Number.NaN]) {
    expect(() => expandDrawIndices("triangle-strip", 4, { length })).toThrow(
      /Invalid draw index count/,
    );
  }
});

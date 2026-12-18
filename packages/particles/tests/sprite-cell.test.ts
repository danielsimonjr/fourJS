import { it, expect } from "vitest";
import { particleSpriteCell } from "../src/index.js";

it("wraps looping traversals and clamps completed one-shot sheets", () => {
  const range = { start: 2, end: 5 };
  expect(
    [0, 0.25, 0.5, 0.75, 1].map((t) => particleSpriteCell(range, t)),
  ).toEqual([2, 3, 4, 5, 2]);
  expect(particleSpriteCell({ ...range, cycles: 0 }, 1)).toBe(2);
  expect(particleSpriteCell({ ...range, cycles: 2, loop: false }, 0.75)).toBe(
    5,
  );
  expect(particleSpriteCell({ ...range, cycles: 2, loop: false }, 0.25)).toBe(
    4,
  );
});
it("rejects invalid cells, speeds and normalized ages", () => {
  for (const [start, end, cycles, age] of [
    [0.1, 1, 1, 0],
    [-1, 1, 1, 0],
    [1, Infinity, 1, 0],
    [2, 1, 1, 0],
    [1, 2, Infinity, 0],
    [1, 2, -1, 0],
    [1, 2, 1, NaN],
    [1, 2, 1, -1],
    [1, 2, 1, 2],
  ]) {
    expect(() => particleSpriteCell({ start, end, cycles }, age)).toThrow(
      RangeError,
    );
  }
});

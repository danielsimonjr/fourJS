import { it, expect } from "vitest";
import { parseXyz } from "../src/xyz.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it("matches r187 XYZ positions and linear RGB, aligning mixed rows with opaque white", () => {
  const source = "# samples\n1 2 3 128 0 255\n4 5 6\n7 8 9 40 80 120";
  const ref = recording("three points");
  const actual = parseXyz(source);
  expect(actual.positions).toEqual(ref.positions);
  expect(ref.colors).toHaveLength(2 * 3);
  for (const [i, point] of [0, 2].entries()) {
    for (let c = 0; c < 3; c++)
      expect(actual.colors[point * 4 + c]).toBeCloseTo(
        ref.colors[i * 3 + c],
        6,
      );
  }
  expect([...actual.colors.slice(4, 8)]).toEqual([1, 1, 1, 1]);
});

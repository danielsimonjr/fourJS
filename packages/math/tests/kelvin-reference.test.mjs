import { expect, it } from "vitest";
import { kelvinToLinearRGB } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it("matches r187 linear output on both sides of each Kelvin branch and clamp", () => {
  const r187 = recording.inOrder("linear output on both sides of each Kelvin");

  for (const k of [
    0, 1000, 1899, 1900, 1901, 6500, 6599, 6600, 6601, 10000, 40000, 41000,
  ]) {
    const expected = r187("expected");
    const actual = kelvinToLinearRGB(k);
    expected.forEach((channel, index) =>
      expect(actual[index]).toBeCloseTo(channel, 9),
    );
  }
});

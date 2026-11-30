import { expect, it } from "vitest";
import {
  findSpan,
  calcBasisFunctions,
} from "three/addons/curves/NURBSUtils.js";
import { sampleNurbsBasis } from "../src/index.js";
it("matches r187 basis weights and spans on a nonuniform repeated knot", () => {
  const degree = 3,
    knots = [2, 2, 2, 2, 3, 3, 5, 8, 8, 8, 8];
  for (const u of [2, 2.25, 2.999, 3, 3.001, 4, 5, 7.9, 8]) {
    const actual = sampleNurbsBasis({ degree, knots }, (u - 2) / 6);
    const span = findSpan(degree, u, knots);
    expect(actual.span).toBe(span);
    const reference = calcBasisFunctions(span, u, degree, knots);
    for (const [j, weight] of actual.weights.entries())
      expect(weight).toBeCloseTo(reference[j], 13);
    expect(actual.weights.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 13);
  }
  expect(() => sampleNurbsBasis({ degree, knots }, NaN)).toThrow(/finite/);
});

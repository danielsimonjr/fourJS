import { expect, it } from "vitest";
import {
  findSpan,
  calcBasisFunctions,
  calcBasisFunctionDerivatives,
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
    const derivatives = calcBasisFunctionDerivatives(
      span,
      u,
      degree,
      degree,
      knots,
    );
    for (let order = 1; order <= degree; order++) {
      const { weights } = sampleNurbsBasis(
        { degree, knots },
        (u - 2) / 6,
        order,
      );
      for (const [j, value] of weights.entries())
        expect(value).toBeCloseTo(derivatives[order][j] * 6 ** order, 9);
    }
    expect(actual.weights.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 13);
  }
  expect([
    ...sampleNurbsBasis({ degree, knots }, 1, degree + 1).weights,
  ]).toEqual([0, 0, 0, 0]);
  expect(() => sampleNurbsBasis({ degree, knots }, 0.2, -1)).toThrow(/order/);
  expect(() => sampleNurbsBasis({ degree, knots }, NaN)).toThrow(/finite/);
});

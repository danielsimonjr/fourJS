import { expect, it } from "vitest";
import {
  findSpan,
  calcBasisFunctions,
  calcBasisFunctionDerivatives,
} from "three/addons/curves/NURBSUtils.js";
import { Vector4 } from "three";
import { NURBSCurve } from "three/addons/curves/NURBSCurve.js";
import {
  NurbsLattice,
  NurbsTrajectory,
  sampleNurbsBasis,
} from "../src/index.js";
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

it("matches r187 piecewise constant curves and discrete lattice axes", () => {
  const knots = [0, 0.25, 0.5, 1];
  const points = [
    new Vector4(1, 2, 3, 2),
    new Vector4(-3, 4, 1, 1),
    new Vector4(9, 2, -1, 0.5),
  ];
  const axis = { degree: 0, knots };
  const curve = new NurbsTrajectory({ ...axis, points, duration: 2 });
  const upstream = new NURBSCurve(0, knots, points);
  const surface = new NurbsLattice(
    [axis, { degree: 0, knots: [0, 1] }],
    points,
  );
  for (const t of [0, 0.24, 0.25, 0.49, 0.5, 0.99, 1]) {
    const expected = upstream.getPoint(t).toArray();
    expect(curve.samplePosition(t * 2).toArray()).toEqual(expected);
    expect(surface.getPoint([t, 0.75]).toArray()).toEqual(expected);
    expect(curve.sampleVelocity(t * 2).toArray()).toEqual([0, 0, 0]);
    const basis = sampleNurbsBasis(axis, t);
    expect(basis.span).toBe(findSpan(0, t, knots));
    expect([...basis.weights]).toEqual([1]);
    expect([...sampleNurbsBasis(axis, t, 1).weights]).toEqual([0]);
  }
});

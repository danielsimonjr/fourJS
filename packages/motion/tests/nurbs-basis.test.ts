import { expect, it } from "vitest";
import { Vector4 } from "@fourjs/math";
import {
  NurbsLattice,
  NurbsTrajectory,
  sampleNurbsBasis,
  sampleNurbsBasisAtKnot,
} from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it("matches r187 basis weights and spans on a nonuniform repeated knot", () => {
  const r187 = recording.inOrder("basis weights and spans on a nonuniform");

  const degree = 3,
    knots = [2, 2, 2, 2, 3, 3, 5, 8, 8, 8, 8];
  for (const u of [2, 2.25, 2.999, 3, 3.001, 4, 5, 7.9, 8]) {
    const actual = sampleNurbsBasis({ degree, knots }, (u - 2) / 6);
    expect(actual.span).toBe(r187("span"));
    const reference = r187("reference");
    for (const [j, weight] of actual.weights.entries())
      expect(weight).toBeCloseTo(reference[j], 13);
    const derivatives = r187("derivatives");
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
  const r187 = recording.inOrder("piecewise constant curves and discrete");

  const knots = [0, 0.25, 0.5, 1];
  const points = [
    new Vector4(1, 2, 3, 2),
    new Vector4(-3, 4, 1, 1),
    new Vector4(9, 2, -1, 0.5),
  ];
  const axis = { degree: 0, knots };
  const curve = new NurbsTrajectory({ ...axis, points, duration: 2 });
  const surface = new NurbsLattice(
    [axis, { degree: 0, knots: [0, 1] }],
    points,
  );
  for (const t of [0, 0.24, 0.25, 0.49, 0.5, 0.99, 1]) {
    const expected = r187("expected");
    expect(curve.samplePosition(t * 2).toArray()).toEqual(expected);
    expect(surface.getPoint([t, 0.75]).toArray()).toEqual(expected);
    expect(curve.sampleVelocity(t * 2).toArray()).toEqual([0, 0, 0]);
    const basis = sampleNurbsBasis(axis, t);
    expect(basis.span).toBe(r187("findSpan"));
    expect([...basis.weights]).toEqual([1]);
    expect([...sampleNurbsBasis(axis, t, 1).weights]).toEqual([0]);
  }
});

it("samples in knot units and selects the correct side at a repeated knot", () => {
  const axis = { degree: 1, knots: [2, 2, 4, 4, 7, 7] };
  const sample = (order: number, span?: number) =>
    Array.from(sampleNurbsBasisAtKnot(axis, 4, order, span).weights);
  expect(sample(0)).toEqual([1, 0]);
  expect(sample(0, 1)).toEqual([0, 1]);
  expect(sample(1, 1)).toEqual([-0.5, 0.5]);
  expect(sample(1)).toEqual([-1 / 3, 1 / 3]);
  expect(sample(2)).toEqual([0, 0]);
  for (const span of [0, 1.5, 2, 4])
    expect(() => sample(0, span)).toThrow(/span/);
  expect(() => sampleNurbsBasisAtKnot(axis, NaN)).toThrow(/finite/);
  expect(() => sample(-1)).toThrow(/order/);
});

import { expect, it } from "vitest";
import { compactIndices, simplifyIndices } from "../src/meshopt-simplifier.js";
import { recorded } from "../../../tools/reference/recorded.mjs";
import { meshoptCases, meshoptRuns } from "./meshopt-cases.mjs";

const reference = recorded(import.meta.url);

for (const mesh of meshoptCases())
  it(`collapses the edges that meshoptimizer collapses: ${mesh.name}`, () => {
    const { name, indices, positions } = mesh,
      expected = reference(name),
      original = [indices.slice(), positions.slice()];
    for (const { label, attributes, weights, target } of meshoptRuns(mesh)) {
      const result = simplifyIndices(
        indices,
        positions,
        attributes,
        weights,
        target,
        1,
      );
      expect(Uint16Array.from(result), label).toEqual(expected[label]);
    }
    const result = simplifyIndices(
        indices,
        positions,
        new Float32Array(),
        [],
        90,
        1,
      ),
      order = compactIndices(result, positions.length / 3);
    expect(Uint16Array.from(result)).toEqual(expected.compact.indices);
    expect(Uint16Array.from(order)).toEqual(expected.compact.order);
    expect([indices, positions]).toEqual(original);
  });

it("returns every index when the budget allows it", () => {
  const [{ indices, positions }] = meshoptCases();
  expect(
    simplifyIndices(
      indices,
      positions,
      new Float32Array(),
      [],
      indices.length,
      1,
    ),
  ).toEqual(indices);
});

it("stops at the error limit", () => {
  const [{ indices, positions }] = meshoptCases(),
    run = (error) =>
      simplifyIndices(indices, positions, new Float32Array(), [], 3, error)
        .length;
  expect(run(0)).toBe(indices.length);
  expect(run(0.05)).toBeGreaterThan(run(1));
});

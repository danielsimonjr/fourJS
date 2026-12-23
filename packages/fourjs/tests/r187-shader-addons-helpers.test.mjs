import { expect, it } from "vitest";
import { sampleWeights } from "../../../tests/browser/fixtures/addon-scene-dof-expected.mjs";
import { noiseBytes } from "../../../tests/browser/fixtures/addon-scene-ao-expected.mjs";
import { POISSON_SAMPLE_VECTORS } from "../../../tests/browser/fixtures/addon-scene-ssao-expected.mjs";
import {
  rows,
  expected,
  names,
} from "../../../tests/browser/fixtures/addon-scene-helpers-expected.mjs";
import { GATES } from "../../../tests/browser/fixtures/addon-scene-inputs-expected.mjs";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it("pins the blur weights to the r187 configurator", () => {
  expect(sampleWeights(3, 1.5)).toEqual(
    reference("BlurShaderUtils.configure weights"),
  );
});
it("pins the scene comparison noise and sample vectors to the r187 helper exports", () => {
  expect(noiseBytes().data).toEqual(reference("generateMagicSquareNoise"));
  expect(POISSON_SAMPLE_VECTORS).toEqual(
    reference("generatePdSamplePointInitializer"),
  );
});
for (const name of names)
  it(name + " changes the predicted bytes", () => {
    const pair = rows
      .filter((row) => row.name === name)
      .map((row) =>
        GATES.flatMap(({ bx, by }) =>
          expected(row, bx, by).map((v) => Math.round(255 * v)),
        ),
      );
    expect(pair).toHaveLength(2);
    expect(pair[0]).not.toEqual(pair[1]);
  });

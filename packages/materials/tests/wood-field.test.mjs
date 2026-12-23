import { expect, it } from "vitest";
import { Matrix4 } from "@fourjs/math";
import { createWoodSampler, woodPresets } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

// GetWoodPreset(genus, "raw") for each entry of WoodGenuses in r187
const presets = recorded(import.meta.url)("raw presets");

it("matches all r187 grain presets and samples linear color across and along the grain", () => {
  expect(Object.keys(woodPresets)).toEqual(Object.keys(presets));
  for (const species of Object.keys(presets)) {
    expect(presets[species]).toMatchObject(woodPresets[species]);
    const sample = createWoodSampler(species);
    const a = sample(0.125, -0.315, 0.7, 12, [0, 0, 0]),
      b = sample(-0.44, 0.206, -0.1, 1, [0, 0, 0]);
    expect(a.every(Number.isFinite)).toBe(true);
    expect(a).not.toEqual(b);
    expect(sample(0, 0, 0, 0, [0, 0, 0]).every(Number.isFinite)).toBe(true);
  }
  const sample = createWoodSampler(),
    mat = new Matrix4().makeTranslation(0.2, 0.1, -0.3);
  expect(
    createWoodSampler("teak", {}, mat)(0.1, 0.3, 0.1, 4, [0, 0, 0]),
  ).toEqual(
    sample(
      0.1 + mat.elements[12],
      0.3 + mat.elements[13],
      0.1 + mat.elements[14],
      4,
      [0, 0, 0],
    ),
  );
  expect(() => createWoodSampler("teak", { ringThickness: 0 })).toThrow(
    RangeError,
  );
  expect(() => createWoodSampler("teak", { fineWarpScale: NaN })).toThrow(
    RangeError,
  );
});

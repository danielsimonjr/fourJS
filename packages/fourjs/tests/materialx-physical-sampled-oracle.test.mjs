import { expect, it } from "vitest";
import { GGX_DFG_LUT_HALVES } from "@fourjs/render";
import {
  DOCUMENT_NAMES,
  expectedLit,
  expectedSample,
  litColor,
} from "../../../tests/browser/fixtures/materialx-physical-sampled-expected.mjs";

/**
 * Sensitivity pins for the physical sampled-arithmetic fixture's tolerance
 * windows. The browser check allows two binary16 units between each engine
 * and the CPU oracle on metal-bearing lit texels (four elsewhere) and two
 * between the engines. These tests prove that, at
 * the fixture's own operating points, the shapes of defect the packet claims
 * to catch move a lit channel further than that window — so nothing of those
 * shapes can hide inside the tolerance.
 */

/** One binary16 unit at `magnitude`, derived the way the browser check does. */
const halfUnit = (magnitude) => {
  const scale =
    magnitude > 0 ? 2 ** Math.floor(Math.log2(Math.abs(magnitude))) : 2 ** -14;
  return Math.max(2 ** -24, scale * 2 ** -10);
};

/** The DFG table read one roughness texel to the right. */
const shiftedU = (() => {
  const out = GGX_DFG_LUT_HALVES.slice();
  for (let row = 0; row < 16; row++)
    for (let column = 0; column < 15; column++) {
      const word = row * 16 + column;
      out[2 * word] = GGX_DFG_LUT_HALVES[2 * (word + 1)];
      out[2 * word + 1] = GGX_DFG_LUT_HALVES[2 * (word + 1) + 1];
    }
  return out;
})();

/** The DFG table with the roughness and dotNV axes exchanged. */
const transposed = (() => {
  const out = new Array(512);
  for (let row = 0; row < 16; row++)
    for (let column = 0; column < 16; column++) {
      const word = row * 16 + column;
      const source = column * 16 + row;
      out[2 * word] = GGX_DFG_LUT_HALVES[2 * source];
      out[2 * word + 1] = GGX_DFG_LUT_HALVES[2 * source + 1];
    }
  return out;
})();

/** The widest lit-channel gap a wrong DFG table produces, in binary16 units. */
function worstUnits(document, halves) {
  let worst = 0;
  for (let texel = 0; texel < 2; texel++) {
    const correct = expectedLit(document, texel, GGX_DFG_LUT_HALVES);
    const wrong = expectedLit(document, texel, halves);
    for (let channel = 0; channel < 3; channel++)
      worst = Math.max(
        worst,
        Math.abs(wrong[channel] - correct[channel]) /
          halfUnit(correct[channel] || 1),
      );
  }
  return worst;
}

/**
 * The dielectric row cannot carry DFG coverage: with metalness 0 the blended
 * Fresnel is the 0.04 dielectric reflectance, so the energy-compensation term
 * `1 + blended (1/Ess − 1)` barely moves the shaded colour. A one-texel DFG
 * shift is ~0.006 binary16 units there versus ~2.75 on `base` (and ~6.7 on
 * `factorSwap`), so the four-unit dielectric CPU window cannot hide a
 * metal-comparable DFG defect. The metal-bearing documents below are where a
 * wrong DFG lookup is caught.
 */
const DFG_SENSITIVE_DOCUMENTS = ["base", "factorSwap"];

it("keeps the metal-bearing documents outside the two-unit engine window under a one-texel-shifted DFG lookup", () => {
  for (const document of DFG_SENSITIVE_DOCUMENTS) {
    const units = worstUnits(document, shiftedU);
    expect(
      units,
      `${document}: a one-texel-shifted DFG lookup must move some channel past the two-unit engine window (moved ${units.toFixed(2)} units)`,
    ).toBeGreaterThan(2);
  }
});

it("keeps the metal-bearing documents outside the two-unit CPU window under a transposed DFG lookup", () => {
  for (const document of DFG_SENSITIVE_DOCUMENTS) {
    const units = worstUnits(document, transposed);
    expect(
      units,
      `${document}: a transposed DFG lookup must move some channel past the two-unit CPU window (moved ${units.toFixed(2)} units)`,
    ).toBeGreaterThan(2);
  }
});

it("moves a lit channel past the engine window when the sampled roughness and metalness are exchanged", () => {
  for (const document of ["base", "factorSwap"]) {
    for (let texel = 0; texel < 2; texel++) {
      const [roughness, metalness] = expectedSample(document, texel);
      const correct = litColor(roughness, metalness, GGX_DFG_LUT_HALVES);
      const swapped = litColor(metalness, roughness, GGX_DFG_LUT_HALVES);
      const units = Math.max(
        ...[0, 1, 2].map(
          (channel) =>
            Math.abs(swapped[channel] - correct[channel]) /
            halfUnit(correct[channel] || 1),
        ),
      );
      expect(
        units,
        `${document} texel ${texel}: exchanging roughness and metalness must move some channel past the two-unit engine window (moved ${units.toFixed(2)} units)`,
      ).toBeGreaterThan(2);
    }
  }
});

it("locks the fixture's sampled operating points", () => {
  const roughness = [128 / 255, 51 / 255];
  const metalness = [255 / 255, 51 / 255];
  const points = {
    base: [
      [roughness[0] * 0.5, metalness[0] * 0.75],
      [roughness[1] * 0.5, metalness[1] * 0.75],
    ],
    factorSwap: [
      [roughness[0] * 0.75, metalness[0] * 0.5],
      [roughness[1] * 0.75, metalness[1] * 0.5],
    ],
    dielectric: [
      [roughness[0] * 0.5, 0],
      [roughness[1] * 0.5, 0],
    ],
  };
  for (const document of DOCUMENT_NAMES)
    for (let texel = 0; texel < 2; texel++) {
      const [rough, metal] = expectedSample(document, texel);
      expect(rough, `${document} texel ${texel} roughness`).toBeCloseTo(
        points[document][texel][0],
        12,
      );
      expect(metal, `${document} texel ${texel} metalness`).toBeCloseTo(
        points[document][texel][1],
        12,
      );
    }
});

it("records that the dielectric lit row alone is inside the CPU window under a wrong DFG lookup", () => {
  const shifted = worstUnits("dielectric", shiftedU);
  const transposedDelta = worstUnits("dielectric", transposed);
  const metalShift = Math.min(
    ...DFG_SENSITIVE_DOCUMENTS.map((document) =>
      worstUnits(document, shiftedU),
    ),
  );
  expect(
    shifted,
    "a one-texel DFG shift on the dielectric row is a fraction of one binary16 unit (metal rows move past two)",
  ).toBeLessThan(0.05);
  expect(
    transposedDelta,
    "even a transposed DFG table stays under one binary16 unit on the dielectric row",
  ).toBeLessThan(1);
  expect(
    metalShift,
    "a one-texel DFG shift on a metal-bearing document is a comparable (>2 unit) move the dielectric row never makes",
  ).toBeGreaterThan(2);
  expect(shifted).toBeLessThan(metalShift);
});

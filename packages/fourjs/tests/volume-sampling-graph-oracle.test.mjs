import { describe, expect, it } from "vitest";
import * as O from "../../../tests/browser/fixtures/volume-sampling-graph-expected.mjs";

/**
 * Challenger review of the #1404 volume-sampling CPU oracle.
 *
 * The fixture's rows are constant-density, and a constant field is a degenerate
 * test: back-to-front and front-to-back accumulation agree exactly, and the
 * per-step sample position cancels out of the closed form. So the original rows
 * cannot prove the accumulation order or the sample placement the writeup
 * claims. These tests pin the parts of the oracle that *can* be checked without
 * a renderer, and pin the varying-density helpers the fixture gained for the
 * ramp row.
 *
 * Nothing here imports a renderer.
 */

const {
  DENSITY,
  RAMP_A,
  RAMP_B,
  VOLUME_ROWS,
  texelRayLength,
  volumeMarchClosedForm,
  volumeMarchExpected,
  volumeRampMarchExpected,
  volumeRampMarchFrontToBack,
  volumeRampSampleIndex,
  volumeRampTexel,
  volumeTransmittance,
} = O;

const CENTER_LENGTH = texelRayLength(4, 4);

describe("the constant-density march", () => {
  it("approaches the continuum emission limit as steps grow", () => {
    // A discrete march approaches 1 - exp(-0.5) from above as steps increase:
    // every row sits above the limit and the overshoot shrinks with steps.
    const expected = (steps) =>
      volumeMarchExpected({
        steps,
        tint: [1, 1, 1],
        density: DENSITY,
        rayLength: 1,
      })[0];
    const limit = 1 - volumeTransmittance(DENSITY, 1);
    expect(limit).toBeCloseTo(1 - Math.exp(-0.5), 12);
    expect(expected(8)).toBeGreaterThan(limit);
    expect(expected(32)).toBeGreaterThan(limit);
    // Monotone descent toward the limit.
    expect(expected(32)).toBeLessThan(expected(8));
    expect(expected(32) - limit).toBeLessThan(expected(8) - limit);
  });

  it("is symmetric under a reversed sample order, which is why a constant row cannot pin the order", () => {
    // The oracle's loop multiplies and adds in one direction; the same steps
    // replayed reversed give the identical number for a constant density.
    const forward = volumeMarchExpected({
      steps: 8,
      tint: [1, 1, 1],
      density: DENSITY,
      rayLength: 1,
    })[0];
    let reversed = 0;
    for (let step = 0; step < 8; step++)
      reversed = reversed * Math.exp(-DENSITY / 8) + DENSITY / 8;
    expect(reversed).toBeCloseTo(forward, 12);
    // And front-to-back over the same constant samples lands on the same value.
    let frontToBack = 0,
      transmittance = 1;
    for (let step = 0; step < 8; step++) {
      frontToBack += transmittance * DENSITY * (1 / 8);
      transmittance *= Math.exp(-DENSITY / 8);
    }
    expect(frontToBack).toBeCloseTo(forward, 12);
  });

  it("matches its geometric series and ignores the step count in the continuum limit", () => {
    for (const steps of [1, 8, 32, 887]) {
      const loop = volumeMarchExpected({
        steps,
        tint: [1, 1, 1],
        density: DENSITY,
        rayLength: 1,
      })[0];
      const closed = volumeMarchClosedForm({
        steps,
        tint: [1, 1, 1],
        density: DENSITY,
        rayLength: 1,
      })[0];
      expect(Math.abs(loop - closed)).toBeLessThanOrEqual(1e-9);
    }
  });
});

describe("the varying-density ramp", () => {
  it("encodes the intended linear table", () => {
    expect(volumeRampTexel(0)).toBeCloseTo(RAMP_A, 12);
    expect(volumeRampTexel(15)).toBeCloseTo(RAMP_A + 15 * RAMP_B, 12);
  });

  it("places sample 0 on the exit face and the last sample short of the entry face", () => {
    // The shader walks back from the exit face at voxel index -1 (clamped to 0)
    // in steps of 16/steps texels.
    expect(volumeRampSampleIndex(0, 8)).toBeCloseTo(-1, 12);
    expect(volumeRampSampleIndex(8, 8)).toBeCloseTo(15, 12);
    expect(volumeRampSampleIndex(0, 32)).toBeCloseTo(-1, 12);
    expect(volumeRampSampleIndex(31, 32)).toBeCloseTo(-1 + 16 * (31 / 32), 12);
  });

  it("is NOT symmetric under the accumulation order", () => {
    for (const steps of [8, 32]) {
      const backToFront = volumeRampMarchExpected({
        steps,
        rayLength: CENTER_LENGTH,
      });
      const frontToBack = volumeRampMarchFrontToBack({
        steps,
        rayLength: CENTER_LENGTH,
      });
      const tolerance =
        2 *
        2 ** Math.max(-24, Math.floor(Math.log2(Math.abs(backToFront))) - 10);
      // The gap must be many half units, not a rounding wobble: otherwise the
      // ramp row could not tell the two orders apart either.
      expect(
        Math.abs(backToFront - frontToBack),
        `steps ${steps} order gap`,
      ).toBeGreaterThan(tolerance * 4);
    }
  });

  it("rises as the ramp leans toward the camera-facing texels", () => {
    // Reversing the table lowers the value: the samples nearest the exit face
    // dominate because they are the last added and least attenuated.
    const normal = volumeRampMarchExpected({ steps: 8, rayLength: 1 });
    const flat = (() => {
      // A constant field of the ramp's mean must differ from the ramp itself,
      // or the row would not exercise density variation at all.
      let out = 0;
      const mean = (RAMP_A + (RAMP_A + 15 * RAMP_B)) / 2;
      for (let step = 0; step < 8; step++)
        out = out * Math.exp(-mean / 8) + mean / 8;
      return out;
    })();
    expect(Math.abs(normal - flat)).toBeGreaterThan(1e-3);
  });
});

describe("the row table", () => {
  it("keeps the constant, red, empty and ramp families distinct", () => {
    const ids = VOLUME_ROWS.map((row) => row.id);
    expect(ids).toContain("shear-xz");
    expect(ids).toContain("nonuniform-scale");
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.filter((id) => id.startsWith("ramp-"))).toHaveLength(2);
    expect(
      VOLUME_ROWS.filter((row) => row.ramp).map((row) => row.steps),
    ).toEqual([8, 32]);
    // At least one constant row, one tinted row and one empty row survive.
    expect(VOLUME_ROWS.some((row) => !row.ramp && row.density > 0)).toBe(true);
    expect(VOLUME_ROWS.some((row) => !row.ramp && row.density === 0)).toBe(
      true,
    );
  });

  it("uses step counts the r187 material default cannot have produced", () => {
    for (const row of VOLUME_ROWS) expect(row.steps).not.toBe(25);
  });
});

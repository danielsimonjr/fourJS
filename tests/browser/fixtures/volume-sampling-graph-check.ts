import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";
import {
  CENTER_TEXEL,
  DENSITY,
  OFF_AXIS_TEXELS,
  VOLUME_ROWS,
  texelRayLength,
  volumeMarchClosedForm,
  volumeMarchExpected,
  volumeRampMarchExpected,
  volumeRampMarchFrontToBack,
  volumeTransmittance,
} from "./volume-sampling-graph-expected.mjs";

interface Texel {
  readonly actual: number[];
  readonly reference: number[];
}

interface Row {
  readonly id: string;
  readonly steps: number;
  readonly density: number;
  readonly tint: number[];
  readonly lightIntensity: number;
  readonly scatteringNode: number[] | null;
  readonly ramp: boolean;
  readonly center: Texel;
  readonly offA: Texel;
  readonly offB: Texel;
}

interface Probe {
  readonly defaults: {
    readonly steps: number;
    readonly offsetNode: unknown;
    readonly scatteringNode: unknown;
    readonly lights: boolean;
    readonly transparent: boolean;
    readonly sideBackSide: boolean;
    readonly depthTest: boolean;
    readonly depthWrite: boolean;
    readonly lightingModel: string | null;
  };
  readonly rows: Row[];
}

/**
 * One half-precision unit at the value's own magnitude. Both engines accumulate
 * the same step recurrence over the same camera-to-exit span, but in opposite
 * sample orders and with different `exp` implementations, so a couple of half
 * units - not a fraction of a row's peak - is the honest window.
 */
function unit(value: number): number {
  return 2 ** Math.max(-24, Math.floor(Math.log2(Math.abs(value || 1))) - 10);
}

const label = (row: Row, texel: string, channel: number, side: string) =>
  `${row.id} ${texel} channel ${channel} ${side}`;

/** Compares one texel's pair of engine readbacks against the CPU oracle.
 *
 * A constant-density row uses the per-channel march and its geometric series.
 * A `ramp` row uses the varying-density march, whose value is a single number:
 * that recurrence is **not** invariant under a reversed sample order, so the
 * comparison pins the back-to-front accumulation the implementation claims.
 */
function expectTexel(row: Row, name: string, texel: Texel, rayLength: number) {
  if (row.ramp) {
    const expected = volumeRampMarchExpected({ steps: row.steps, rayLength });
    // The front-to-back sum disagrees with the back-to-front march on a ramp;
    // if it did not, the row could not tell the two orders apart.
    expect(
      Math.abs(
        expected - volumeRampMarchFrontToBack({ steps: row.steps, rayLength }),
      ),
      `${row.id} ${name} ramp march must be order-sensitive`,
    ).toBeGreaterThan(unit(expected) * 8);
    for (const [side, values] of [
      ["fourJS", texel.actual],
      ["r187", texel.reference],
    ] as const)
      for (let channel = 0; channel < 3; channel++)
        expect(
          Math.abs(values[channel] - expected),
          label(row, name, channel, side) + ` vs ramp CPU ${expected}`,
        ).toBeLessThanOrEqual(unit(expected) * 2 + 1e-7);
    for (let channel = 0; channel < 3; channel++)
      expect(
        Math.abs(texel.actual[channel] - texel.reference[channel]),
        label(row, name, channel, "fourJS vs r187"),
      ).toBeLessThanOrEqual(
        unit(Math.max(Math.abs(texel.actual[channel]), 1e-6)) * 4,
      );
    return [expected, expected, expected];
  }
  const expected = volumeMarchExpected({
    steps: row.steps,
    tint: row.tint,
    density: row.density,
    rayLength,
  });
  const closed = volumeMarchClosedForm({
    steps: row.steps,
    tint: row.tint,
    density: row.density,
    rayLength,
  });
  for (let channel = 0; channel < 3; channel++)
    expect(
      Math.abs(expected[channel] - closed[channel]),
      `${row.id} ${name} oracle loop vs closed form`,
    ).toBeLessThanOrEqual(1e-9);
  for (const [side, values] of [
    ["fourJS", texel.actual],
    ["r187", texel.reference],
  ] as const)
    for (let channel = 0; channel < 3; channel++)
      expect(
        Math.abs(values[channel] - expected[channel]),
        label(row, name, channel, side) + ` vs CPU ${expected[channel]}`,
      ).toBeLessThanOrEqual(unit(expected[channel]) * 2 + 1e-7);
  for (let channel = 0; channel < 3; channel++)
    expect(
      Math.abs(texel.actual[channel] - texel.reference[channel]),
      label(row, name, channel, "fourJS vs r187"),
    ).toBeLessThanOrEqual(
      unit(Math.max(Math.abs(texel.actual[channel]), 1e-6)) * 4,
    );
  return expected;
}

/**
 * The r187 `VolumeNodeMaterial` comparison: a custom scattering graph, two
 * step counts and the empty-density boundary, on whichever Playwright project
 * loads the probe. The `webgpu` project passes `true` so both engines run WebGPU.
 */
export function registerVolumeSamplingGraphTest(): void {
  test("volume node material sampling graphs match r187", async ({
    page,
  }, testInfo) => {
    await loadProbe(
      page,
      "volume-sampling-graph-page.mjs",
      "[data-volume-sampling-graph='ready']",
    );
    const probe = await page.evaluate(
      (gpu): Promise<Probe> =>
        (
          window as unknown as {
            volumeSamplingGraphProbe(g: boolean): Promise<Probe>;
          }
        ).volumeSamplingGraphProbe(gpu),
      testInfo.project.name === "webgpu",
    );

    // --- r187 surface the comparison rides on ---------------------------
    expect(probe.defaults).toEqual({
      steps: 25,
      offsetNode: null,
      scatteringNode: null,
      lights: true,
      transparent: true,
      sideBackSide: true,
      depthTest: false,
      depthWrite: false,
      lightingModel: "volumetric",
    });

    // --- every configured row is present, and 25 is not one of them -----
    expect(probe.rows.map((row) => row.id)).toEqual(
      VOLUME_ROWS.map((row) => row.id),
    );
    const stepCounts = new Set(probe.rows.map((row) => row.steps));
    expect([...stepCounts].sort((a, b) => a - b)).toEqual([8, 32]);
    expect(stepCounts.has(25)).toBe(false);

    // --- every texel against the renderer-free oracle -------------------
    const expectedCenter = new Map<string, number[]>();
    for (const row of probe.rows) {
      // At these pixels the largest lateral displacement is 0.1841 per
      // world unit. Even with the 0.25 shear the ray reaches the far Z
      // face (0.1841 + 0.25 < 0.5), so only the Z stretch changes length.
      const depth = row.id === "nonuniform-scale" ? 1.5 : 1;
      expectedCenter.set(
        row.id,
        expectTexel(
          row,
          "center",
          row.center,
          depth * texelRayLength(CENTER_TEXEL[0], CENTER_TEXEL[1]),
        ),
      );
      const offLength =
        depth * texelRayLength(OFF_AXIS_TEXELS[0][0], OFF_AXIS_TEXELS[0][1]);
      expectTexel(row, "offA", row.offA, offLength);
      expectTexel(row, "offB", row.offB, offLength);
      // The off-axis pair is symmetric about the center, so a flipped readback
      // row order cannot change the compared value; assert the symmetry too.
      for (let channel = 0; channel < 3; channel++) {
        expect(
          Math.abs(row.offA.actual[channel] - row.offB.actual[channel]),
          `${row.id} off-axis fourJS symmetry`,
        ).toBeLessThanOrEqual(unit(row.offA.actual[channel] || 1) * 2);
        expect(
          Math.abs(row.offA.reference[channel] - row.offB.reference[channel]),
          `${row.id} off-axis r187 symmetry`,
        ).toBeLessThanOrEqual(unit(row.offA.reference[channel] || 1) * 2);
      }
    }

    // --- rows differ from each other and from the clear colour ----------
    const grey8 = expectedCenter.get("grey-steps-8")!;
    const grey32 = expectedCenter.get("grey-steps-32")!;
    const red8 = expectedCenter.get("red-steps-8")!;
    for (const row of [probe.rows[0], probe.rows[1], probe.rows[2]]) {
      for (const texel of [row.center, row.offA, row.offB])
        for (const values of [texel.actual, texel.reference])
          expect(
            values[0],
            `${row.id} must not be the clear colour`,
          ).toBeGreaterThan(0.3);
    }
    // A different step count changes the discrete emission sum.
    expect(
      Math.abs(grey8[0] - grey32[0]),
      "step count must change the march",
    ).toBeGreaterThan(unit(grey8[0]) * 8);
    // The scattering graph tints the march red: green collapses to zero.
    expect(
      Math.abs(grey8[1] - red8[1]),
      "scattering graph must change the march",
    ).toBeGreaterThan(0.1);
    expect(red8[1]).toBeLessThanOrEqual(unit(0) * 4 + 1e-7);
    expect(red8[2]).toBeLessThanOrEqual(unit(0) * 4 + 1e-7);

    // --- the plan's transmittance anchor --------------------------------
    // The marched rows absorb the full density: their continuum emission limit
    // is 1 - exp(-0.5), and the discrete sums sit just above it.
    const limit = 1 - volumeTransmittance(DENSITY, 1);
    for (const expected of [grey8, grey32])
      expect(
        Math.abs(expected[0] - limit),
        "grey march vs the 1 - exp(-0.5) continuum limit",
      ).toBeLessThanOrEqual(0.02);

    // --- the empty-density boundary leaves the clear colour -------------
    const empty = probe.rows.find((row) => row.density === 0 && !row.ramp)!;
    for (const [name, texel] of [
      ["center", empty.center],
      ["offA", empty.offA],
      ["offB", empty.offB],
    ] as const)
      for (const [side, values] of [
        ["fourJS", texel.actual],
        ["r187", texel.reference],
      ] as const)
        for (let channel = 0; channel < 3; channel++)
          expect(
            values[channel],
            `${empty.id} ${name} ${side} must equal the clear colour`,
          ).toBeLessThanOrEqual(1e-6);

    // --- the varying-density rows ---------------------------------------
    // A constant field cannot distinguish back-to-front from front-to-back
    // accumulation, nor a frozen sample position from a walk. The ramp rows can,
    // so they carry the accumulation-order and sample-placement claims the
    // constant rows in this fixture cannot.
    const rampRows = probe.rows.filter((row) => row.ramp);
    expect(rampRows.map((row) => row.steps)).toEqual([8, 32]);
    for (const row of rampRows)
      for (const [texel, values] of [
        ["fourJS", row.center.actual],
        ["r187", row.center.reference],
      ] as const)
        expect(
          values[0],
          `${row.id} centre ${texel} must not be the clear colour`,
        ).toBeGreaterThan(0.3);
    const ramp8 = expectedCenter.get("ramp-steps-8")![0];
    const ramp32 = expectedCenter.get("ramp-steps-32")![0];
    expect(
      Math.abs(ramp8 - ramp32),
      "ramp step count must change the march",
    ).toBeGreaterThan(unit(ramp8) * 8);
  });
}

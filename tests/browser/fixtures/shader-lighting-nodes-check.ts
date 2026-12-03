import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

interface LightingSample {
  name: string;
  lights: {
    position: number[];
    color: number[];
    threeIntensity: number;
    range: number;
    decay: number;
  }[];
  materialLightings: boolean;
  backdrop: boolean;
  actual: number[][];
  reference: number[][];
  expected: number[][];
}

/** Half-float ulp budget around a CPU value, the suite's established unit. */
function toleranceUnit(expected: number): number {
  return (
    2 ** Math.max(-24, Math.floor(Math.log2(Math.abs(expected || 1))) - 10) *
    0.75
  );
}

/**
 * Compares the r187 lighting-node constructors with the native fourJS mirror on
 * whichever Playwright project loads the probe. The `webgpu` project passes
 * `true` so the page uses WebGPU. Every row is a sampled readback of an
 * `rgba16float` (fourJS) or half-float (r187) one-row target at the quad's
 * center height, so the two engines read the same physical texels without a
 * row-order convention.
 */
export function registerLightingNodesTest(): void {
  test("lighting node constructors match r187", async ({ page }, testInfo) => {
    await loadProbe(
      page,
      "shader-lighting-nodes-page.mjs",
      "[data-lighting-nodes=ready]",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            lightingNodesProbe(g: boolean): Promise<LightingSample[]>;
          }
        ).lightingNodesProbe(gpu),
      testInfo.project.name === "webgpu",
    );
    const names = new Set(rows.map((row) => row.name));
    for (const name of [
      "lights-single",
      "lights-pair",
      "lights-empty-contributions",
      "context-full",
      "context-backdrop",
      "lights-base-contribution",
      "context-sweep",
    ])
      expect(names.has(name), name).toBe(true);

    // Every sampled channel of every row is nonzero on the CPU, so no row can
    // pass against a cleared target, and no sampled texel sits on black.
    for (const row of rows)
      for (const sample of row.expected)
        for (const value of sample)
          expect(value, `${row.name} CPU value`).not.toBe(0);

    // The direct-light array must drive membership: dropping light B changes
    // the shaded pixels, and adding it back restores them.
    const single = rows.find((row) => row.name === "lights-single")!;
    const pair = rows.find((row) => row.name === "lights-pair")!;
    for (let sample = 0; sample < single.expected.length; sample += 1) {
      expect(
        Math.abs(pair.expected[sample][0] - single.expected[sample][0]),
        `light B moves sample ${sample}`,
      ).toBeGreaterThan(0.01);
    }

    // The contribution-only row must be purely indirect and sweep with the AO
    // operand across the sampled pixels.
    const contributions = rows.find(
      (row) => row.name === "lights-empty-contributions",
    )!;
    const contributionSweep = contributions.expected.map(
      (sample) => sample[0] - sample[2],
    );
    expect(
      Math.max(...contributionSweep) - Math.min(...contributionSweep),
      "the AO contribution sweeps across the viewport",
    ).toBeGreaterThan(0.01);

    // The backdrop blend must move the total: the blended row differs from the
    // unblended row at every sampled pixel, and so does the sweep row that
    // re-authors the context after the light's intensity and range move.
    const full = rows.find((row) => row.name === "context-full")!;
    const backdrop = rows.find((row) => row.name === "context-backdrop")!;
    const sweep = rows.find((row) => row.name === "context-sweep")!;
    for (let sample = 0; sample < full.expected.length; sample += 1) {
      expect(
        Math.abs(backdrop.expected[sample][0] - full.expected[sample][0]),
        `backdrop moves sample ${sample}`,
      ).toBeGreaterThan(0.01);
      expect(
        Math.abs(sweep.expected[sample][0] - full.expected[sample][0]),
        `the sweep moves sample ${sample}`,
      ).toBeGreaterThan(0.01);
    }

    for (const row of rows) {
      for (let sample = 0; sample < row.expected.length; sample += 1) {
        for (const side of [row.actual[sample], row.reference[sample]]) {
          for (let channel = 0; channel < 3; channel += 1) {
            const expected = row.expected[sample][channel];
            expect(
              Math.abs(side[channel] - expected),
              `${row.name} sample ${sample} channel ${channel}`,
            ).toBeLessThanOrEqual(toleranceUnit(expected));
          }
        }
        // The fourJS mirror derives the light vector from world-space positions
        // while r187 derives it from view-space accessors; the same arithmetic
        // runs on mathematically equal inputs, so the engines must agree within
        // the same per-value half-float unit the CPU check uses rather than
        // bit-exactly.
        for (let channel = 0; channel < 3; channel += 1) {
          const expected = row.expected[sample][channel];
          expect(
            Math.abs(
              row.actual[sample][channel] - row.reference[sample][channel],
            ),
            `${row.name} sample ${sample} channel ${channel} fourJS vs r187`,
          ).toBeLessThanOrEqual(toleranceUnit(expected) * 2);
        }
      }
    }
  });
}

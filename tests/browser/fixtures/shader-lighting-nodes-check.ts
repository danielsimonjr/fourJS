import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";
import {
  FLAT_BACKDROP,
  IRRADIANCE,
  LIGHT_A,
  LIGHT_B,
  LIGHT_C_DECAY0,
  LIGHT_D_PAST_CUTOFF,
  SAMPLE_PIXEL_XS,
  expectedLightingPixel,
} from "./shader-lighting-nodes-expected.mjs";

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

/** The clear colour both engines start a render target with. */
const CLEAR_RGB = [0, 0, 0];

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
      // Challenger rows.
      "lights-decay-zero",
      "lights-past-cutoff",
      "lights-order-abc",
      "context-backdrop-replace",
      "context-backdrop-alpha0",
      "context-backdrop-alpha-half",
      "context-backdrop-alpha1",
      "contributions-ao-only",
      "contributions-irradiance-only",
    ])
      expect(names.has(name), name).toBe(true);

    // Every sampled channel of every row is nonzero on the CPU, so no row can
    // pass against a cleared target, and no sampled texel sits on black.
    for (const row of rows)
      for (const sample of row.expected)
        for (const value of sample)
          expect(value, `${row.name} CPU value`).not.toBe(0);

    // Every row also differs from the clear colour `(0, 0, 0)` on the CPU, on
    // fourJS and on r187, so no row can pass against an empty framebuffer. The
    // `lights-past-cutoff` row is the one whose light is fully windowed off; it
    // keeps its material lightings precisely so its direct term vanishing still
    // leaves a lit pixel to compare.
    for (const row of rows) {
      let differsOnCpu = false;
      for (const sample of row.expected)
        for (let channel = 0; channel < 3; channel += 1)
          if (Math.abs(sample[channel] - CLEAR_RGB[channel]) > 0.01)
            differsOnCpu = true;
      expect(
        differsOnCpu,
        `${row.name} CPU row differs from the clear colour`,
      ).toBe(true);
      for (const [side, values] of [
        ["fourJS", row.actual],
        ["r187", row.reference],
      ] as const)
        for (let sample = 0; sample < values.length; sample += 1)
          for (let channel = 0; channel < 3; channel += 1)
            expect(
              Math.abs(values[sample][channel] - CLEAR_RGB[channel]),
              `${row.name} ${side} sample ${sample} channel ${channel} differs from the clear`,
            ).toBeGreaterThan(0.002);
    }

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

    // Challenger: the probe is asymmetric. Every light sits off both axes, and
    // the full row's four texels are a real gradient whose mirrored order does
    // not match — so a flipped U, a mirrored camera or a dropped light lands
    // outside the per-value tolerance instead of matching by symmetry.
    for (const light of [LIGHT_A, LIGHT_B, LIGHT_C_DECAY0, LIGHT_D_PAST_CUTOFF])
      expect(
        light.position[0] !== 0 && light.position[1] !== 0,
        `light at ${light.position.join(",")} is off both axes`,
      ).toBe(true);
    {
      const values = full.expected.map((sample) => sample[0]);
      expect(
        Math.max(...values) - Math.min(...values),
        "the sampled texels span a real gradient",
      ).toBeGreaterThan(0.1);
      for (let sample = 0; sample < values.length; sample += 1)
        expect(
          Math.abs(values[sample] - values[values.length - 1 - sample]),
          `sample ${sample} differs from its mirrored sample`,
        ).toBeGreaterThan(0.05);
    }

    // Challenger: a decay-0 light has no inverse-square term, because r187
    // raises the distance to that exponent. The same light at exponent 2 is a
    // different number, so a port that hard-coded the default exponent cannot
    // satisfy this row.
    const decayZero = rows.find((row) => row.name === "lights-decay-zero")!;
    const decayTwo = SAMPLE_PIXEL_XS.map(
      (pixelX) =>
        expectedLightingPixel(pixelX, {
          lights: [{ ...LIGHT_C_DECAY0, decay: 2 }],
        })[0],
    );
    for (let sample = 0; sample < decayZero.expected.length; sample += 1)
      expect(
        Math.abs(decayZero.expected[sample][0] - decayTwo[sample]),
        `decay 0 differs from decay 2 at sample ${sample}`,
      ).toBeGreaterThan(0.01);

    // Challenger: a light past its cutoff contributes nothing, so the row is the
    // same light unbounded minus that light's whole direct term, and the cutoff
    // darkens it.
    const pastCutoff = rows.find((row) => row.name === "lights-past-cutoff")!;
    const unboundedOnly = SAMPLE_PIXEL_XS.map(
      (pixelX) =>
        expectedLightingPixel(pixelX, {
          lights: [{ ...LIGHT_D_PAST_CUTOFF, range: 0 }],
          materialLightings: true,
        })[0],
    );
    const directOnly = SAMPLE_PIXEL_XS.map(
      (pixelX) =>
        expectedLightingPixel(pixelX, {
          lights: [{ ...LIGHT_D_PAST_CUTOFF, range: 0 }],
        })[0],
    );
    for (let sample = 0; sample < pastCutoff.expected.length; sample += 1) {
      expect(
        pastCutoff.expected[sample][0],
        `a windowed-off light leaves only the indirect term at sample ${sample}`,
      ).toBeCloseTo(unboundedOnly[sample] - directOnly[sample], 6);
      expect(
        Math.abs(pastCutoff.expected[sample][0] - unboundedOnly[sample]),
        `the cutoff changes sample ${sample} versus the same light unbounded`,
      ).toBeGreaterThan(0.01);
    }

    // Challenger: r187's two context defaults. Irradiance starts at zero, so an
    // AO-only row's indirect term vanishes; ambient occlusion starts at one, so
    // an irradiance-only row passes its irradiance through untouched.
    const aoOnly = rows.find((row) => row.name === "contributions-ao-only")!;
    const irradianceOnly = rows.find(
      (row) => row.name === "contributions-irradiance-only",
    )!;
    const litA = SAMPLE_PIXEL_XS.map((pixelX) =>
      expectedLightingPixel(pixelX, { lights: [LIGHT_A] }),
    );
    for (let sample = 0; sample < irradianceOnly.expected.length; sample += 1)
      for (let channel = 0; channel < 3; channel += 1) {
        expect(
          irradianceOnly.expected[sample][channel],
          `irradiance with no AO at sample ${sample} channel ${channel}`,
        ).toBeCloseTo(litA[sample][channel] + IRRADIANCE[channel], 6);
        expect(
          aoOnly.expected[sample][channel],
          `AO with no irradiance at sample ${sample} channel ${channel}`,
        ).toBeCloseTo(litA[sample][channel], 6);
      }

    // Challenger: the four `LightsNode.setup` backdrop forms. A backdrop without
    // an alpha replaces total diffuse; alpha 0 leaves the total untouched, alpha
    // 1 is the replace form again, and 0.5 is their exact midpoint.
    const replace = rows.find(
      (row) => row.name === "context-backdrop-replace",
    )!;
    const alpha0 = rows.find((row) => row.name === "context-backdrop-alpha0")!;
    const alphaHalf = rows.find(
      (row) => row.name === "context-backdrop-alpha-half",
    )!;
    const alpha1 = rows.find((row) => row.name === "context-backdrop-alpha1")!;
    for (let sample = 0; sample < replace.expected.length; sample += 1) {
      for (let channel = 0; channel < 3; channel += 1) {
        expect(
          replace.expected[sample][channel],
          `replace backdrop is the flat colour at sample ${sample} channel ${channel}`,
        ).toBeCloseTo(FLAT_BACKDROP[channel], 6);
        expect(
          alpha0.expected[sample][channel],
          `alpha 0 leaves the total untouched at sample ${sample} channel ${channel}`,
        ).toBeCloseTo(full.expected[sample][channel], 6);
        expect(
          alpha1.expected[sample][channel],
          `alpha 1 replaces the total at sample ${sample} channel ${channel}`,
        ).toBeCloseTo(FLAT_BACKDROP[channel], 6);
        expect(
          alphaHalf.expected[sample][channel],
          `alpha 0.5 is the midpoint at sample ${sample} channel ${channel}`,
        ).toBeCloseTo(
          (alpha0.expected[sample][channel] +
            alpha1.expected[sample][channel]) /
            2,
          6,
        );
        expect(
          Math.abs(
            alphaHalf.expected[sample][channel] -
              alpha1.expected[sample][channel],
          ),
          `alpha 0.5 is not the replace value at sample ${sample} channel ${channel}`,
        ).toBeGreaterThan(0.01);
      }
      // The rendered replace row is the backdrop on both engines, which is what
      // proves they took the replace branch and not a mix at alpha 1.
      for (const side of [replace.actual[sample], replace.reference[sample]])
        expect(side[0], `replace backdrop sample ${sample}`).toBeCloseTo(
          FLAT_BACKDROP[0],
          2,
        );
    }

    // Challenger: the three-light array reaches the pixel whole. C is the only
    // green-heavy member, so the ordered row is exactly the pair plus C.
    const ordered = rows.find((row) => row.name === "lights-order-abc")!;
    const cOnly = SAMPLE_PIXEL_XS.map((pixelX) =>
      expectedLightingPixel(pixelX, { lights: [LIGHT_C_DECAY0] }),
    );
    for (let sample = 0; sample < ordered.expected.length; sample += 1)
      for (let channel = 0; channel < 3; channel += 1) {
        expect(
          ordered.expected[sample][channel] -
            pair.expected[sample][channel] -
            cOnly[sample][channel],
          `the three-light array is the pair plus C at sample ${sample} channel ${channel}`,
        ).toBeCloseTo(0, 6);
        expect(
          ordered.expected[sample][channel],
          `the array does not drop a light at sample ${sample} channel ${channel}`,
        ).toBeGreaterThan(pair.expected[sample][channel]);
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

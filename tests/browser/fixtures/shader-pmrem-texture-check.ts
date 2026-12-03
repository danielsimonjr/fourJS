import { expect, test, type Page } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";
import {
  CAPTURE_SIZE,
  CLEAR,
  MIP0_COLOR,
  ROUGHNESS_LADDER,
  SAMPLE_TEXELS,
  roughnessToMip,
  sampledDirection,
} from "./shader-pmrem-texture-expected.mjs";

/** One half-float ulp of `value`'s magnitude — the comparison unit the plan allows. */
function halfFloatUnit(value: number): number {
  return 2 ** Math.max(-24, Math.floor(Math.log2(Math.abs(value) || 1)) - 10);
}

/**
 * The absolute band the rough levels are held to, per channel. Roughness 0 has
 * an independent CPU value; every rougher row is fourJS against r187 at the same
 * texel, and the residual between two engines' GGX sums is a few 10⁻⁵ of the
 * brightest wall channel. 2 × 10⁻⁴ is four times the largest measured difference
 * and three orders of magnitude below a filter error (an unfiltered level differs
 * by 0.46).
 */
const ROUGH_BAND = 2e-4;

/** The tolerance for one channel of a rough-level row. */
function roughTolerance(actual: number, reference: number): number {
  return Math.max(
    ROUGH_BAND,
    halfFloatUnit(Math.max(Math.abs(actual), Math.abs(reference))) * 3,
  );
}

interface Row {
  readonly roughness: number;
  readonly texel: readonly [number, number];
  readonly direction: readonly number[];
  readonly actual: readonly number[];
  readonly reference: readonly number[];
}

interface ProbeResult {
  readonly gpu: boolean;
  readonly size: number;
  readonly clampedSize: number;
  readonly captureSize: number;
  readonly rows: readonly Row[];
  readonly classic: {
    readonly threw: boolean;
    readonly message: string;
  } | null;
}

declare global {
  interface Window {
    pmremTextureProbe?: (gpu: boolean) => Promise<ProbeResult>;
  }
}

async function runProbe(page: Page, gpu: boolean): Promise<ProbeResult> {
  await loadProbe(
    page,
    "shader-pmrem-texture-page.mjs",
    "[data-pmrem-texture=ready]",
  );
  const probe = await page.evaluate((g) => window.pmremTextureProbe!(g), gpu);
  expect(probe, "the page must return its rows").toBeTruthy();
  return probe;
}

/**
 * The row a probe must return, or a failure that names the missing one. Rows
 * are keyed by roughness *and* texel: every declared texel is sampled at every
 * rung, and a probe that collapses the pair must not satisfy one texel's
 * lookup with the other's row.
 */
function requireRow(
  rows: readonly Row[],
  roughness: number,
  texel: readonly [number, number],
): Row {
  const row = rows.find(
    (candidate) =>
      candidate.roughness === roughness &&
      candidate.texel[0] === texel[0] &&
      candidate.texel[1] === texel[1],
  );
  expect(
    row,
    `the probe must return roughness ${roughness} at texel [${texel[0]}, ${texel[1]}]`,
  ).toBeTruthy();
  if (!row)
    throw new Error(
      `missing roughness ${roughness} at texel [${texel[0]}, ${texel[1]}]`,
    );
  return row;
}

/**
 * The `pmremTexture` binding `three/tsl` exports, compared on both fourJS
 * backends against the named r187 import.
 *
 * The plan splits this row's legs deliberately: **roughness 0** has an
 * independent CPU value — it samples the unfiltered capture, so the red wall
 * reads `(1, 0, 0)` and no filter formula is involved — while **every rougher
 * level** is fourJS against r187 at the same texel and level, because r187's
 * `ggxConvolution` samples the source cubemap and copying it would be the
 * implementation checking itself.
 */
export function registerShaderPmremTextureTest(): void {
  test("three/tsl pmremTexture's roughness-0 lookup is the unfiltered capture", async ({
    page,
  }, testInfo) => {
    const gpu = testInfo.project.name === "webgpu";
    const probe = await runProbe(page, gpu);
    expect(probe.size, "r187's MIN_SIZE floor for a 256 request").toBe(
      CAPTURE_SIZE,
    );
    expect(probe.clampedSize, "a 64 request resolves up to 256").toBe(
      CAPTURE_SIZE,
    );
    expect(probe.captureSize).toBe(CAPTURE_SIZE);
    for (const texel of SAMPLE_TEXELS) {
      const row = requireRow(probe.rows, 0, texel);
      // The page must sample the declared texel's direction, not another one.
      const expected = sampledDirection(texel);
      for (const [axis, value] of expected.entries())
        expect(row.direction[axis], `direction axis ${axis}`).toBeCloseTo(
          value,
          5,
        );
      for (const [channel, value] of MIP0_COLOR.entries()) {
        const bound = halfFloatUnit(value) * 3;
        expect(
          Math.abs(row.actual[channel] - value),
          `roughness 0 fourJS channel ${channel} at texel [${texel[0]}, ${texel[1]}]: ${JSON.stringify(row.actual)}`,
        ).toBeLessThanOrEqual(bound);
        expect(
          Math.abs(row.reference[channel] - value),
          `roughness 0 r187 channel ${channel} at texel [${texel[0]}, ${texel[1]}]: ${JSON.stringify(row.reference)}`,
        ).toBeLessThanOrEqual(bound);
      }
      // A row that matched the clear colour would be an empty capture.
      for (const engine of ["actual", "reference"] as const)
        expect(
          Math.max(
            ...[0, 1, 2].map((c) => Math.abs(row[engine][c] - CLEAR[c])),
          ),
          `roughness 0 ${engine} must differ from the clear colour`,
        ).toBeGreaterThan(0.5);
    }
  });

  test("three/tsl pmremTexture's rough levels match r187 at the same texel", async ({
    page,
  }, testInfo) => {
    const gpu = testInfo.project.name === "webgpu";
    const probe = await runProbe(page, gpu);
    for (const texel of SAMPLE_TEXELS) {
      // The ladder must actually filter and must move monotonically away from
      // the mirror row on both engines: a constant row fails the difference
      // check, and a dropped roughness argument fails the mapping check below.
      const mirror = requireRow(probe.rows, 0, texel);
      let previous = mirror;
      for (const roughness of ROUGHNESS_LADDER) {
        const row = requireRow(probe.rows, roughness, texel);
        const level = roughnessToMip(roughness);
        expect(level, `roughness ${roughness} level`).toBeGreaterThanOrEqual(0);
        expect(level, `roughness ${roughness} level`).toBeLessThanOrEqual(5);
        for (let channel = 0; channel < 3; channel++) {
          const tolerance = roughTolerance(
            row.actual[channel],
            row.reference[channel],
          );
          expect(
            Math.abs(row.actual[channel] - row.reference[channel]),
            `roughness ${roughness} channel ${channel} at texel [${texel[0]}, ${texel[1]}]: fourJS ${JSON.stringify(row.actual)} ` +
              `vs r187 ${JSON.stringify(row.reference)} at level ${level.toFixed(4)}`,
          ).toBeLessThanOrEqual(tolerance);
        }
        // Every row differs from the clear colour on both engines.
        for (const engine of ["actual", "reference"] as const)
          expect(
            Math.max(
              ...[0, 1, 2].map((channel) =>
                Math.abs(row[engine][channel] - CLEAR[channel]),
              ),
            ),
            `roughness ${roughness} ${engine} must differ from the clear colour`,
          ).toBeGreaterThan(0.05);
        // Every row moves relative to the mirror row (except the mirror
        // itself), so no row is a copy of roughness 0.
        if (roughness > 0)
          for (const engine of ["actual", "reference"] as const)
            expect(
              Math.max(
                ...[0, 1, 2].map((channel) =>
                  Math.abs(row[engine][channel] - mirror[engine][channel]),
                ),
              ),
              `roughness ${roughness} must move away from the mirror row on ${engine}`,
            ).toBeGreaterThan(0.01);
        // Adjacent ladder rungs must differ on both engines: a lookup stuck at
        // one level returns the previous rung's texel here.
        if (roughness > 0)
          for (const engine of ["actual", "reference"] as const)
            expect(
              Math.max(
                ...[0, 1, 2].map((channel) =>
                  Math.abs(row[engine][channel] - previous[engine][channel]),
                ),
              ),
              `roughness ${roughness} ${engine} must not repeat roughness ${previous.roughness}`,
            ).toBeGreaterThan(0);
        previous = row;
      }
    }
    // The declared texels are reflections in `t`, so neither engine's lookup
    // may collapse them into one row: a sampler that ignores the sign of `v`
    // returns the pair equal. At level 0 they sit on the same flat wall and
    // legitimately agree, so only the rough rungs separate them.
    for (const engine of ["actual", "reference"] as const)
      expect(
        Math.max(
          ...ROUGHNESS_LADDER.filter((roughness) => roughness > 0).flatMap(
            (roughness) => {
              const row = requireRow(probe.rows, roughness, SAMPLE_TEXELS[0]);
              const reflected = requireRow(
                probe.rows,
                roughness,
                SAMPLE_TEXELS[1],
              );
              return [0, 1, 2].map((channel) =>
                Math.abs(row[engine][channel] - reflected[engine][channel]),
              );
            },
          ),
        ),
        `the ${engine} texel pair must not collapse into one lookup`,
      ).toBeGreaterThan(0.001);
  });

  test("r187's three/tsl PMREMGenerator on the classic WebGLRenderer is recorded", async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name === "webgpu",
      "the classic WebGLRenderer runs in the chromium project",
    );
    const probe = await runProbe(page, false);
    const classic = probe.classic;
    expect(classic, "the probe must report the classic outcome").toBeTruthy();
    if (!classic) throw new Error("missing classic outcome");
    // The class guards on `renderer.hasInitialized()`, which the classic
    // renderer has no method for, so the call throws before drawing. A silent
    // success would mean the WebGPU-class generator ran on a renderer it was
    // never documented for.
    expect(
      classic.threw,
      `r187's guard must throw on the classic renderer (got ${JSON.stringify(classic)})`,
    ).toBe(true);
    expect(classic.message).toMatch(/hasInitialized|initialized/);
  });
}

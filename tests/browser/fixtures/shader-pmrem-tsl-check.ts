import { expect, test, type Page } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";
import {
  CAPTURE_SIZE,
  CLEAR,
  MAX_LOD,
  MIP0_COLOR,
  SAMPLE_TEXELS,
  levelEdge,
  levelRoughness,
  sampledDirection,
} from "./shader-pmrem-tsl-expected.mjs";

/** One half-float ulp of `value`'s magnitude — the comparison unit the plan allows. */
function halfFloatUnit(value: number): number {
  return 2 ** Math.max(-24, Math.floor(Math.log2(Math.abs(value) || 1)) - 10);
}

/**
 * The absolute band the rough levels are held to, per channel.
 *
 * Level 0 above has an independent CPU value: roughness 0 samples the capture
 * itself. Every higher level does **not**, by the plan's own instruction —
 * r187's `ggxConvolution` samples the source cubemap, so a CPU formula copied
 * from it would be the implementation checking itself. Those rows are fourJS
 * against r187 at the same texel, and the two sums differ only in the order a
 * 256-sample Monte Carlo estimate is accumulated and in the rounding of the
 * source mip each sample reads. That residual is a few 10⁻⁵ of the wall's
 * brightest channel — measured at 4.6 × 10⁻⁵ across both backends — so the band
 * is 2 × 10⁻⁴, four times the largest observed difference and three orders of
 * magnitude below any filter error the row is meant to catch (an unfiltered
 * mip differs by 0.46).
 */
const ROUGH_BAND = 2e-4;

/** The tolerance for one channel of a rough-level row. */
function roughTolerance(actual: number, reference: number): number {
  return Math.max(
    ROUGH_BAND,
    halfFloatUnit(Math.max(Math.abs(actual), Math.abs(reference))) * 3,
  );
}

/** The row a probe must return, or a failure that names the missing one. */
function requireRow(
  byKey: ReadonlyMap<string, Row>,
  texel: number,
  lod: number,
): Row {
  const row = byKey.get(`${texel}:${lod}`);
  expect(row, `the probe must return texel ${texel} level ${lod}`).toBeTruthy();
  if (!row) throw new Error(`missing texel ${texel} level ${lod}`);
  return row;
}

interface Row {
  readonly texel: number;
  readonly lod: number;
  readonly direction: readonly number[];
  readonly column: number;
  readonly row: number;
  /** The nearest texel the filter published at that level, from fourJS's own bytes. */
  readonly published: readonly number[];
  /** fourJS's cube sampler at `direction`, level `lod`. */
  readonly actual: readonly number[];
  /** r187's `three/tsl` cube sampler at the same direction and level. */
  readonly reference: readonly number[];
}

interface ProbeResult {
  readonly gpu: boolean;
  readonly size: number;
  readonly maxLod: number;
  readonly levels: number;
  readonly clampedSize: number;
  readonly captureSize: number;
  readonly rows: readonly Row[];
  /** sigma and far-plane captures, sampled through both engines' samplers. */
  readonly extra: {
    readonly blurred: ExtraRowPair;
    readonly clipped: ExtraRowPair;
  };
  /** r187's `fromScene` on a renderer that never `init()`ed. */
  readonly uninitialized: {
    readonly threw: boolean;
    readonly message: string;
  };
  /** Whether `three/tsl`'s `PMREMGenerator` is the same function as `three`'s. */
  readonly sameClassAsThree: boolean;
  readonly classic: {
    readonly threw: boolean;
    readonly message: string;
  } | null;
}

/** One texel of an extra capture, drawn through both engines' samplers. */
interface ExtraRow {
  readonly column: number;
  readonly row: number;
  readonly native: readonly number[];
  readonly reference: readonly number[];
}

/** The two lods an extra capture is sampled at. */
interface ExtraRowPair {
  readonly mip0: ExtraRow;
  readonly last: ExtraRow;
}

declare global {
  interface Window {
    pmremTslProbe?: (gpu: boolean) => Promise<ProbeResult>;
  }
}

async function runProbe(page: Page, gpu: boolean): Promise<ProbeResult> {
  await loadProbe(page, "shader-pmrem-tsl-page.mjs", "[data-pmrem-tsl=ready]");
  const probe = await page.evaluate((g) => window.pmremTslProbe!(g), gpu);
  expect(probe, "the page must return its rows").toBeTruthy();
  return probe;
}

/**
 * The `PMREMGenerator` binding `three/tsl` exports, compared on both fourJS
 * backends against the named r187 import.
 *
 * The plan splits this row's legs deliberately: **level 0** has an independent
 * CPU value — roughness 0 samples the unfiltered capture, so the red wall reads
 * `(1, 0, 0, 1)` and no filter formula is involved — while **every higher
 * level** is fourJS against r187 at the same texel, because r187's own
 * `ggxConvolution` samples the source cubemap and copying it would be the
 * implementation checking itself. {@link ROUGH_BAND} states the tolerance those
 * rows use and why it is that wide.
 */
export function registerShaderPmremTslTest(): void {
  test("three/tsl PMREMGenerator level 0 is the unfiltered capture", async ({
    page,
  }, testInfo) => {
    const gpu = testInfo.project.name === "webgpu";
    const probe = await runProbe(page, gpu);
    expect(probe.size, "r187's MIN_SIZE floor for a 256 request").toBe(
      CAPTURE_SIZE,
    );
    expect(probe.captureSize).toBe(CAPTURE_SIZE);
    expect(probe.clampedSize, "a 64 request resolves up to 256").toBe(
      CAPTURE_SIZE,
    );
    expect(probe.maxLod, "log2(256) - 3").toBe(MAX_LOD);
    expect(probe.levels, "level 0 plus the chain down to 1x1").toBe(
      Math.log2(CAPTURE_SIZE) + 1,
    );
    const level0 = probe.rows.filter((row) => row.lod === 0);
    expect(level0, "one level-0 row per sampled texel").toHaveLength(
      SAMPLE_TEXELS.length,
    );
    for (const row of level0) {
      const sample = sampledDirection(0, SAMPLE_TEXELS[row.texel]);
      expect(
        [row.column, row.row],
        "the page must sample the declared texel",
      ).toEqual([sample.column, sample.row]);
      for (const [channel, value] of MIP0_COLOR.entries()) {
        const bound = halfFloatUnit(value) * 3;
        expect(
          Math.abs(row.published[channel] - value),
          `level 0 texel ${row.texel} published channel ${channel}: ${JSON.stringify(row.published)}`,
        ).toBeLessThanOrEqual(bound);
        expect(
          Math.abs(row.actual[channel] - value),
          `level 0 texel ${row.texel} fourJS channel ${channel}: ${JSON.stringify(row.actual)}`,
        ).toBeLessThanOrEqual(bound);
        expect(
          Math.abs(row.reference[channel] - value),
          `level 0 texel ${row.texel} r187 channel ${channel}: ${JSON.stringify(row.reference)}`,
        ).toBeLessThanOrEqual(bound);
      }
      // A level-0 row that matched the clear colour would be an empty capture.
      expect(
        Math.max(...[0, 1, 2].map((c) => Math.abs(row.actual[c] - CLEAR[c]))),
        `level 0 texel ${row.texel} must differ from the clear colour`,
      ).toBeGreaterThan(0.5);
    }
  });

  test("three/tsl PMREMGenerator rough levels match r187 at the same texel", async ({
    page,
  }, testInfo) => {
    const gpu = testInfo.project.name === "webgpu";
    const probe = await runProbe(page, gpu);
    const byKey = new Map(
      probe.rows.map((row) => [`${row.texel}:${row.lod}`, row]),
    );
    for (let texel = 0; texel < SAMPLE_TEXELS.length; texel++) {
      // The chain must actually filter. The narrow mip just above a mirror can
      // sit inside a single flat wall, so the coarse check is level 0 against
      // the last level — a row that is one constant fails it on both engines —
      // and every adjacent pair must also move at all, so no level is a copy.
      const base = requireRow(byKey, texel, 0);
      const coarsest = requireRow(byKey, texel, MAX_LOD);
      expect(
        Math.max(
          ...[0, 1, 2].map((channel) =>
            Math.abs(coarsest.actual[channel] - base.actual[channel]),
          ),
        ),
        `texel ${texel} levels 0 and ${MAX_LOD} must differ: ` +
          `${JSON.stringify({ base: base.actual, coarsest: coarsest.actual })}`,
      ).toBeGreaterThan(0.05);
      expect(
        Math.max(
          ...[0, 1, 2].map((channel) =>
            Math.abs(coarsest.reference[channel] - base.reference[channel]),
          ),
        ),
        `r187 texel ${texel} levels 0 and ${MAX_LOD} must differ`,
      ).toBeGreaterThan(0.05);
      for (let lod = 1; lod <= MAX_LOD; lod++) {
        const row = requireRow(byKey, texel, lod);
        const previous = requireRow(byKey, texel, lod - 1);
        expect(
          Math.max(
            ...[0, 1, 2].map((channel) =>
              Math.abs(row.actual[channel] - previous.actual[channel]),
            ),
          ),
          `texel ${texel} level ${lod} must not repeat level ${lod - 1} ` +
            `(${JSON.stringify({ previous: previous.actual, row: row.actual })})`,
        ).toBeGreaterThan(0);
        expect(
          Math.max(
            ...[0, 1, 2].map((channel) =>
              Math.abs(row.reference[channel] - previous.reference[channel]),
            ),
          ),
          `r187 texel ${texel} level ${lod} must not repeat level ${lod - 1}`,
        ).toBeGreaterThan(0);
      }
      for (let lod = 1; lod <= MAX_LOD; lod++) {
        const row = requireRow(byKey, texel, lod);
        expect(row.lod, "the row's own level").toBe(lod);
        expect(levelEdge(lod), `level ${lod} face edge`).toBe(
          Math.max(1, CAPTURE_SIZE >> lod),
        );
        expect(levelRoughness(lod), `level ${lod} roughness`).toBeGreaterThan(
          0,
        );
        for (let channel = 0; channel < 4; channel++) {
          const tolerance = roughTolerance(
            row.actual[channel],
            row.reference[channel],
          );
          expect(
            Math.abs(row.actual[channel] - row.reference[channel]),
            `texel ${texel} level ${lod} channel ${channel}: fourJS ${JSON.stringify(row.actual)} ` +
              `vs r187 ${JSON.stringify(row.reference)} at roughness ${levelRoughness(lod).toFixed(4)}`,
          ).toBeLessThanOrEqual(tolerance);
          expect(
            Math.abs(row.published[channel] - row.reference[channel]),
            `texel ${texel} level ${lod} channel ${channel}: the published texel ` +
              `${JSON.stringify(row.published)} must be what r187 returns ${JSON.stringify(row.reference)}`,
          ).toBeLessThanOrEqual(tolerance);
        }
        expect(
          Math.max(
            ...[0, 1, 2].map((channel) =>
              Math.abs(row.actual[channel] - CLEAR[channel]),
            ),
          ),
          `texel ${texel} level ${lod} must differ from the clear colour`,
        ).toBeGreaterThan(0.05);
      }
    }
    // The two sampled texels are reflections in t, so one row cannot stand in
    // for the other: a sampler that ignores the sign of v returns them equal.
    const first = requireRow(byKey, 0, MAX_LOD);
    const second = requireRow(byKey, 1, MAX_LOD);
    expect(
      Math.max(
        ...[0, 1, 2].map((channel) =>
          Math.abs(first.actual[channel] - second.actual[channel]),
        ),
      ),
      `the reflected texels must differ: ${JSON.stringify({ first: first.actual, second: second.actual })}`,
    ).toBeGreaterThan(0.01);
  });

  test("three/tsl PMREMGenerator is not three's PMREMGenerator", async ({
    page,
  }, testInfo) => {
    const gpu = testInfo.project.name === "webgpu";
    const probe = await runProbe(page, gpu);
    // The two `PMREMGenerator` spellings are different classes in different
    // files (`renderers/common/extras/` and `extras/`). Importing the `three`
    // one and crediting this name would compare the wrong implementation.
    expect(
      probe.sameClassAsThree,
      "three/tsl and three export distinct PMREMGenerator classes",
    ).toBe(false);
    expect(probe.rows.length, "the probe ran against the tsl class").toBe(
      SAMPLE_TEXELS.length * (MAX_LOD + 1),
    );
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
    // renderer has no method for, so the call throws a TypeError before
    // drawing — r187's own source has no silent path here, and the plan
    // requires the rejection to be asserted rather than allowed as a
    // "recorded pass". A silent success would mean the WebGPU-class generator
    // ran on a renderer it was never documented for.
    expect(
      classic.threw,
      `the classic WebGLRenderer has no hasInitialized, so r187's guard must ` +
        `throw rather than draw (got ${JSON.stringify(classic)})`,
    ).toBe(true);
    expect(
      classic.message,
      "the throw must carry r187's own guard in its message",
    ).toMatch(/hasInitialized|initialized/);
  });

  test("three/tsl PMREMGenerator honours sigma and the far plane like r187", async ({
    page,
  }, testInfo) => {
    const gpu = testInfo.project.name === "webgpu";
    const probe = await runProbe(page, gpu);

    // The plan's target 3: fromScene before init is r187's own guard, and it
    // throws on both backends before drawing anything.
    expect(
      probe.uninitialized.threw,
      "r187's fromScene must reject an uninitialized renderer",
    ).toBe(true);
    expect(probe.uninitialized.message).toMatch(/initialized/);

    const byKey = new Map(
      probe.rows.map((row) => [`${row.texel}:${row.lod}`, row]),
    );
    const sharpBase = requireRow(byKey, 0, 0);
    const sharpLast = requireRow(byKey, 0, MAX_LOD);
    const engineValue = (
      source: Row | ExtraRow,
      engine: "native" | "reference",
    ): readonly number[] => {
      if (engine === "reference") return source.reference;
      return "native" in source ? source.native : source.actual;
    };

    // sigma 0.35 must actually blur on both engines: level 0's red falls well
    // below the sharp capture's own value, and a fromScene that dropped its
    // sigma argument would publish the sharp 1.0 again. The blurred chain must
    // also still move, so a blur followed by a constant filter is not a pass.
    // Cross-engine, the blurred texels are held to the same band the rough
    // levels use — measured across both backends, the two engines' blurred
    // texels agree to the last printed float32 digit, so the band is loose
    // only against rounding, never against a dropped or mis-scaled sigma.
    for (const engine of ["native", "reference"] as const) {
      const blurred = probe.extra.blurred;
      const sharpRed = engineValue(sharpBase, engine)[0];
      expect(
        engineValue(blurred.mip0, engine)[0],
        `sigma must blur level 0 on the ${engine} engine`,
      ).toBeLessThan(sharpRed - 0.05);
      expect(engineValue(blurred.mip0, engine)[0]).toBeGreaterThan(0.2);
      expect(
        Math.max(
          ...[0, 1, 2].map((channel) =>
            Math.abs(
              engineValue(blurred.last, engine)[channel] -
                engineValue(blurred.mip0, engine)[channel],
            ),
          ),
        ),
        `the blurred chain must still move on the ${engine} engine`,
      ).toBeGreaterThan(0.01);
    }
    for (const row of [probe.extra.blurred.mip0, probe.extra.blurred.last])
      for (let channel = 0; channel < 4; channel++) {
        const tolerance = roughTolerance(
          row.native[channel],
          row.reference[channel],
        );
        expect(
          Math.abs(row.native[channel] - row.reference[channel]),
          `sigma 0.35 channel ${channel}: fourJS ${JSON.stringify(row.native)} ` +
            `vs r187 ${JSON.stringify(row.reference)}`,
        ).toBeLessThanOrEqual(tolerance);
      }

    // far = 1.5 clips the two-unit walls on both engines: neither engine may
    // still see the red wall at either sampled lod, and each engine's clipped
    // capture must differ from its own sharp one — a fromScene that passed
    // r187's near/far arguments through untouched would stay red here.
    for (const engine of ["native", "reference"] as const) {
      const clipped = probe.extra.clipped;
      for (const [level, row] of [
        ["mip0", clipped.mip0],
        ["last", clipped.last],
      ] as const) {
        expect(
          engineValue(row, engine)[0],
          `far 1.5 must clip the red wall at ${level} on the ${engine} engine`,
        ).toBeLessThan(0.5);
        expect(
          Math.abs(
            engineValue(row, engine)[0] -
              engineValue(level === "mip0" ? sharpBase : sharpLast, engine)[0],
          ),
          `the clipped capture must differ from the sharp one at ${level} on the ${engine} engine`,
        ).toBeGreaterThan(0.05);
      }
    }
  });
}

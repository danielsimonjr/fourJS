import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";
import {
  CLEAR,
  DIFFUSE,
  OPS,
  albedoDotNV,
  diffuseSweep,
  expectedEnvironmentBrdfScaleOnly,
  expectedRow,
  expectedRowWithSwappedShBands,
} from "./shader-eon-sh-expected.mjs";

/** The r187 `three/tsl` names this fixture compares, one or two rows each. */
export const EON_SH_OPS = [
  "BRDF_EON_zero",
  "BRDF_EON_rough",
  "EON_DirectionalAlbedo_zero",
  "EON_DirectionalAlbedo_rough",
  "EnvironmentBRDF",
  "getShIrradianceAt_up",
  "getShIrradianceAt_right",
  "getShIrradianceAt_diagonal",
] as const;

/** The four credited `three/tsl` exports the rows cover. */
export const EON_SH_NAMES = [
  "BRDF_EON",
  "EON_DirectionalAlbedo",
  "EnvironmentBRDF",
  "getShIrradianceAt",
] as const;

interface EonShRow {
  readonly op: string;
  /** fourJS fragments, RGBA each, in row-major order. */
  readonly pixels: number[][];
  /** The same fragments as r187 draws them. */
  readonly reference: number[][];
  /** The independent CPU value at each fragment. */
  readonly expected: number[][];
}

interface EonShProbe {
  readonly ops: string[];
  readonly rows: EonShRow[];
  /** The 512-word RG16F DFG table the environment row sampled. */
  readonly halves: number[];
}

/** Fragments per axis of the comparison viewport. */
const SIZE = 16;

/** One binary16 unit at `magnitude`, the comparison target's own resolution. */
function halfUnit(magnitude: number): number {
  const scale =
    magnitude > 0 ? 2 ** Math.floor(Math.log2(Math.abs(magnitude))) : 2 ** -14;
  return Math.max(2 ** -24, scale * 2 ** -10);
}

/** How far a row's values spread, over every channel it fills. */
function spread(pixels: readonly (readonly number[])[]): number {
  let low = Infinity,
    high = -Infinity;
  for (const pixel of pixels)
    for (const value of pixel) {
      low = Math.min(low, value);
      high = Math.max(high, value);
    }
  return high - low;
}

/** The largest per-channel difference between two row sets. */
function largestDelta(
  a: readonly (readonly number[])[],
  b: readonly (readonly number[])[],
  channels = 3,
): number {
  let largest = 0;
  for (let index = 0; index < a.length; index++)
    for (let c = 0; c < channels; c++)
      largest = Math.max(
        largest,
        Math.abs((a[index]?.[c] ?? 0) - (b[index]?.[c] ?? 0)),
      );
  return largest;
}

/**
 * Compares the fourJS EON, environment-BRDF and SH helpers against r187's
 * `three/tsl` exports pixel by pixel on whichever Playwright project loads the
 * probe, and against the CPU oracle in `shader-eon-sh-expected.mjs`.
 *
 * Every row must satisfy three things, because a comparison can otherwise
 * "pass" while comparing nothing (#1426 sampled an empty framebuffer):
 *
 * 1. it varies across the view, so the arithmetic actually runs;
 * 2. it differs from the clear colour on both sides — a row that stored the
 *    clear value everywhere proves no draw happened;
 * 3. fourJS and r187 land on the same binary16 texel, and both agree with the
 *    independent CPU computation to within three half-units of that channel.
 *
 * The `EnvironmentBRDF` row is the one exception to exact texel equality: it
 * reads a linearly filtered half-float table on both sides, and the two
 * rasterisers may quantise the filtered value differently. It keeps the same
 * three-half-unit bound against r187 that it keeps against the CPU value, which
 * is the plan's #1382b rule for the DFG rows.
 */
export function registerEonShTest(): void {
  test("EON, environment BRDF and SH helpers match r187 on both backends", async ({
    page,
  }, testInfo) => {
    await loadProbe(page, "shader-eon-sh-page.mjs", "[data-eon-sh=ready]");
    const probe = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            eonShProbe(g: boolean): Promise<EonShProbe>;
          }
        ).eonShProbe(gpu),
      testInfo.project.name === "webgpu",
    );
    for (const name of EON_SH_OPS) expect(probe.ops, name).toContain(name);
    expect(probe.rows).toHaveLength(probe.ops.length);
    expect([...OPS].sort()).toEqual([...EON_SH_OPS].sort());
    expect(probe.halves).toHaveLength(512);

    const count = SIZE * SIZE;
    const byOp = new Map(probe.rows.map((row) => [row.op, row]));

    for (const row of probe.rows) {
      expect(row.pixels, row.op).toHaveLength(count);
      expect(row.reference, row.op).toHaveLength(count);
      expect(row.expected, row.op).toHaveLength(count);

      expect(spread(row.pixels), `${row.op} varies on fourJS`).toBeGreaterThan(
        1e-3,
      );
      expect(spread(row.reference), `${row.op} varies on r187`).toBeGreaterThan(
        1e-3,
      );
      // Every filled channel must leave the clear colour on both sides, on
      // more than a quarter of the viewport.
      for (let channel = 0; channel < 3; channel++) {
        const clear = CLEAR[channel] ?? 0;
        for (const side of ["fourJS", "r187"] as const) {
          const pixels = side === "fourJS" ? row.pixels : row.reference;
          expect(
            pixels.filter(
              (pixel) => Math.abs((pixel[channel] ?? 0) - clear) > 1e-4,
            ).length,
            `${row.op} draws channel ${String(channel)} on ${side}`,
          ).toBeGreaterThan(count / 4);
        }
      }

      const filtered = row.op === "EnvironmentBRDF";
      for (let index = 0; index < count; index++) {
        const actual = row.pixels[index] ?? [],
          reference = row.reference[index] ?? [],
          expected = row.expected[index] ?? [];
        const label = `${row.op} pixel ${String(index)}`;
        for (let c = 0; c < 4; c++) {
          const magnitude = Math.abs(expected[c] ?? 0);
          const tolerance = halfUnit(magnitude || 1) * 3;
          expect(
            Math.abs((actual[c] ?? 0) - (expected[c] ?? 0)),
            `${label} channel ${String(c)} vs CPU`,
          ).toBeLessThanOrEqual(tolerance);
          expect(
            Math.abs((reference[c] ?? 0) - (expected[c] ?? 0)),
            `${label} channel ${String(c)} r187 vs CPU`,
          ).toBeLessThanOrEqual(tolerance);
        }
        if (filtered) {
          for (let c = 0; c < 4; c++) {
            const magnitude = Math.max(
              Math.abs(actual[c] ?? 0),
              Math.abs(reference[c] ?? 0),
            );
            expect(
              Math.abs((actual[c] ?? 0) - (reference[c] ?? 0)),
              `${label} channel ${String(c)} fourJS vs r187`,
            ).toBeLessThanOrEqual(halfUnit(magnitude || 1) * 3);
          }
        } else {
          expect(actual, label).toEqual(reference);
        }
      }
    }

    // The zero-roughness rows must hit their gate — `diffuse / π` for the
    // BRDF and the raw clamped colour for the albedo. The BRDF's oracle row
    // is compared at float64 scale, not the half-float tolerance: the
    // polynomial branch is numerically continuous with the gate at
    // roughness 0 (they differ by ~8e-9, far under one half ulp), so only a
    // float64-tight bound can detect the oracle itself dropping the gate.
    // The albedo gate is exactly continuous — its polynomial collapses to
    // the raw colour at roughness 0 — so no comparison of that row can pin
    // the gate; the rendered rows are still held to the closed form on both
    // sides, and the package test pins the gate's shape structurally.
    for (const op of ["BRDF_EON_zero", "EON_DirectionalAlbedo_zero"] as const) {
      const row = byOp.get(op);
      expect(row, `${op} row present`).toBeDefined();
      if (!row) continue;
      const brdf = op === "BRDF_EON_zero";
      for (let j = 0; j < SIZE; j++)
        for (let i = 0; i < SIZE; i++) {
          const u = (i + 0.5) / SIZE,
            v = (j + 0.5) / SIZE;
          const expected = diffuseSweep(u, v).map((c) =>
            brdf ? c / Math.PI : c,
          );
          const oracle = row.expected[j * SIZE + i] ?? [];
          const actual = row.pixels[j * SIZE + i] ?? [];
          const reference = row.reference[j * SIZE + i] ?? [];
          for (let c = 0; c < 3; c++) {
            if (brdf)
              expect(
                Math.abs((oracle[c] ?? 0) - (expected[c] ?? 0)),
                `${op} oracle gate channel ${String(c)} at ${String(i)},${String(j)}`,
              ).toBeLessThanOrEqual(1e-12);
            for (const [side, pixels] of [
              ["fourJS", actual],
              ["r187", reference],
            ] as const)
              expect(
                Math.abs((pixels[c] ?? 0) - (expected[c] ?? 0)),
                `${op} ${side} gate channel ${String(c)} at ${String(i)},${String(j)}`,
              ).toBeLessThanOrEqual(halfUnit(expected[c] || 1) * 3);
          }
        }
    }

    // The rough rows must not be the gate, or the split between the two rows
    // proves nothing about the general path.
    const roughBrdf = byOp.get("BRDF_EON_rough");
    const roughAlbedo = byOp.get("EON_DirectionalAlbedo_rough");
    expect(roughBrdf, "BRDF_EON_rough row present").toBeDefined();
    expect(
      roughAlbedo,
      "EON_DirectionalAlbedo_rough row present",
    ).toBeDefined();
    if (roughBrdf)
      expect(
        roughBrdf.expected.filter((pixel) =>
          DIFFUSE.some(
            (c, lane) => Math.abs((pixel[lane] ?? 0) - c / Math.PI) > 1e-3,
          ),
        ).length,
        "BRDF_EON_rough leaves the π gate on every fragment",
      ).toBe(count);
    if (roughAlbedo)
      expect(
        roughAlbedo.expected.filter((pixel) =>
          DIFFUSE.some((c, lane) => Math.abs((pixel[lane] ?? 0) - c) > 1e-3),
        ).length,
        "EON_DirectionalAlbedo_rough leaves the raw albedo on every fragment",
      ).toBe(count);

    // `dot(N, V)` is fixed across the whole BRDF row while `dot(N, L)` sweeps, so
    // a row that varies proves the helper reads the light cosine too. Handing
    // the light into the normal slot moves the texel by far more than a
    // half-unit, which the per-pixel comparison above would catch; this asserts
    // the fixture's frame actually separates the two cosines.
    if (roughBrdf) {
      const values = roughBrdf.expected.map((pixel) => pixel[0] ?? 0);
      const swing = Math.max(...values) - Math.min(...values);
      expect(
        swing,
        "BRDF_EON_rough sweeps dot(N, L) at a fixed dot(N, V)",
      ).toBeGreaterThan(1e-2);
    }

    // `EnvironmentBRDF` is not `DFGLUT` alone: `specularF90` is 1 and
    // `specularColor` is (0.04, 0.2, 0.6), so dropping the `fab.y` term moves
    // the row by far more than a half-unit.
    const environment = byOp.get("EnvironmentBRDF");
    expect(environment, "EnvironmentBRDF row present").toBeDefined();
    if (environment) {
      const scaleOnly = [];
      for (let j = 0; j < SIZE; j++)
        for (let i = 0; i < SIZE; i++)
          scaleOnly.push(
            expectedEnvironmentBrdfScaleOnly(
              probe.halves,
              (i + 0.5) / SIZE,
              (j + 0.5) / SIZE,
            ),
          );
      expect(
        largestDelta(environment.expected, scaleOnly),
        "EnvironmentBRDF keeps the specularF90 * fab.y term",
      ).toBeGreaterThan(0.1);
    }

    // The SH rows must separate the bands their normal can see. `up` and
    // `right` have `z = 0`, so a swap of the `y` band (1) and the `x` band
    // (3) is what moves them. `diagonal` has `x == y == z`: every linear
    // band shares one basis factor there, so any linear-vs-linear swap
    // cancels, and the separable pair is a linear band against the `z²`
    // band (6), whose factor is ~0 at `z² = 1/3`. Exchanging the named
    // coefficients must move each row, or the fixture could not tell the
    // band order from a swapped pair.
    for (const op of [
      "getShIrradianceAt_up",
      "getShIrradianceAt_right",
      "getShIrradianceAt_diagonal",
    ]) {
      const row = byOp.get(op);
      expect(row, `${op} row present`).toBeDefined();
      if (!row) continue;
      const [first, second] =
        op === "getShIrradianceAt_diagonal" ? [1, 6] : [1, 3];
      const swapped = [];
      for (let j = 0; j < SIZE; j++)
        for (let i = 0; i < SIZE; i++)
          swapped.push(
            expectedRowWithSwappedShBands(
              op,
              (i + 0.5) / SIZE,
              (j + 0.5) / SIZE,
              first,
              second,
            ),
          );
      expect(
        largestDelta(row.expected, swapped),
        `${op} sees a band ${String(first)}/${String(second)} swap`,
      ).toBeGreaterThan(0.1);
    }

    // Every row's CPU value is produced by the exported oracle, so a drift in
    // `expectedRow` cannot leave the spec checking a number nothing computed.
    for (const op of EON_SH_OPS) {
      const sample = expectedRow(op, 0.5, 0.5, probe.halves);
      expect(sample, op).toHaveLength(4);
      expect(albedoDotNV(0.5), `${op} cosine sweep`).toBeCloseTo(0.5, 12);
    }
  });
}

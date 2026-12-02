import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";
import { CLEAR, ESCAPE, SIZE } from "./shader-ltc-expected.mjs";

/** The r187 `three/tsl` names this fixture compares, one row each. */
export const LTC_OPS = [
  "LTC_Uv_roughness",
  "LTC_Uv_dotNV",
  "LTC_Evaluate",
  "LTC_Evaluate_clockwise",
  "LTC_Evaluate_Volume",
  "LTC_Evaluate_Volume_clockwise",
] as const;

interface LtcRow {
  readonly op: string;
  /** fourJS fragments, RGBA each, in row-major order. */
  readonly pixels: number[][];
  /** The same fragments as r187 draws them. */
  readonly reference: number[][];
  /** The independent CPU value at each fragment. */
  readonly expected: number[][];
}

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

/** How many of a row's fragments a channel leaves at the clear value. */
function clearCount(
  pixels: readonly (readonly number[])[],
  channel: number,
): number {
  const clear = CLEAR[channel] ?? 0;
  return pixels.filter(
    (pixel) => Math.abs((pixel[channel] ?? 0) - clear) < 1e-6,
  ).length;
}

/**
 * Compares the fourJS LTC helpers against r187's `three/tsl` exports pixel by
 * pixel on whichever Playwright project loads the probe, and against the CPU
 * oracle in `shader-ltc-expected.mjs`.
 *
 * Every row must satisfy three things, because a comparison can otherwise
 * "pass" while comparing nothing (#1426 sampled an empty framebuffer):
 *
 * 1. it varies across the view, so the arithmetic actually runs;
 * 2. it differs from the clear colour on **both** sides — a row that stored
 *    the clear value everywhere proves no draw happened;
 * 3. fourJS and r187 land on the same binary16 texel, and both agree with the
 *    independent CPU computation to within three half-units of that channel.
 *
 * The gate rows additionally require the rejected half to hold {@link ESCAPE}
 * on both sides: a helper that forgets the back-face test writes its own form
 * factor there, and a helper that writes plain black would fail the clear
 * check rather than hide.
 */
export function registerLtcTest(): void {
  test("LTC helpers match r187 on both backends", async ({
    page,
  }, testInfo) => {
    await loadProbe(page, "shader-ltc-page.mjs", "[data-ltc=ready]");
    const probe = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            ltcProbe(g: boolean): Promise<{
              ops: string[];
              rows: LtcRow[];
            }>;
          }
        ).ltcProbe(gpu),
      testInfo.project.name === "webgpu",
    );
    for (const name of LTC_OPS) expect(probe.ops, name).toContain(name);
    expect(probe.rows).toHaveLength(probe.ops.length);

    for (const row of probe.rows) {
      const count = 16 * 16;
      expect(row.pixels, row.op).toHaveLength(count);
      expect(row.reference, row.op).toHaveLength(count);
      expect(row.expected, row.op).toHaveLength(count);

      expect(spread(row.pixels), `${row.op} varies on fourJS`).toBeGreaterThan(
        1e-3,
      );
      expect(spread(row.reference), `${row.op} varies on r187`).toBeGreaterThan(
        1e-3,
      );
      // Neither framebuffer may be the untouched clear across the whole row.
      for (let channel = 0; channel < 3; channel++) {
        const clear = CLEAR[channel] ?? 0;
        expect(
          row.pixels.filter(
            (pixel) => Math.abs((pixel[channel] ?? 0) - clear) > 1e-4,
          ).length,
          `${row.op} draws channel ${String(channel)} on fourJS`,
        ).toBeGreaterThan(count / 4);
        expect(
          row.reference.filter(
            (pixel) => Math.abs((pixel[channel] ?? 0) - clear) > 1e-4,
          ).length,
          `${row.op} draws channel ${String(channel)} on r187`,
        ).toBeGreaterThan(count / 4);
      }

      const gated = row.op.includes("clockwise");
      if (gated) {
        // Half the viewport is behind the light plane: the gate must show the
        // escape colour there rather than the helper's zero or the clear.
        expect(
          clearCount(row.pixels, 1),
          `${row.op} keeps the escape lane on fourJS`,
        ).toBe(0);
        expect(
          clearCount(row.reference, 1),
          `${row.op} keeps the escape lane on r187`,
        ).toBe(0);
        const escaped = row.expected.filter((pixel) => pixel[1] === ESCAPE[1]);
        expect(escaped.length, `${row.op} gates half the viewport`).toBe(
          count / 2,
        );
      }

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
        expect(actual, label).toEqual(reference);
      }
    }

    // The two evaluate helpers must produce different rows on the same
    // rectangle: the volume variant applies `abs()` to the accumulated edge
    // vector before the horizon clip and the plain one does not. If a harness
    // edit ever mapped both rows to one helper — or a geometry change made the
    // two values coincide — the per-row checks above would still pass while
    // comparing the same texel against itself twice, so this pair check turns
    // that collapse into a failure. The threshold is the same three
    // half-units the row comparison uses, taken at the larger magnitude.
    for (const suffix of ["", "_clockwise"]) {
      const evaluate = probe.rows.find(
        (row) => row.op === `LTC_Evaluate${suffix}`,
      );
      const volume = probe.rows.find(
        (row) => row.op === `LTC_Evaluate_Volume${suffix}`,
      );
      expect(evaluate, `LTC_Evaluate${suffix} row present`).toBeDefined();
      expect(volume, `LTC_Evaluate_Volume${suffix} row present`).toBeDefined();
      if (!evaluate || !volume) continue;
      let best = 0;
      for (let j = 0; j < SIZE; j++)
        for (let i = 0; i < SIZE; i++) {
          const a = evaluate.expected[j * SIZE + i] ?? [],
            c = volume.expected[j * SIZE + i] ?? [];
          // Skip the escape pixels: both helpers return zero there, so the
          // gate's offset, not the arithmetic, decides them.
          if ((a[1] ?? 0) === ESCAPE[1] && (c[1] ?? 0) === ESCAPE[1]) continue;
          for (let channel = 0; channel < 3; channel++) {
            const delta = Math.abs((a[channel] ?? 0) - (c[channel] ?? 0));
            const tolerance =
              halfUnit(
                Math.max(
                  Math.abs(a[channel] ?? 0),
                  Math.abs(c[channel] ?? 0),
                ) || 1,
              ) * 3;
            if (delta > tolerance) best = Math.max(best, delta);
          }
        }
      expect(
        best,
        `LTC_Evaluate${suffix} and LTC_Evaluate_Volume${suffix} differ beyond three half-units`,
      ).toBeGreaterThan(0);
    }
  });
}

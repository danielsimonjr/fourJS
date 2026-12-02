import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

interface ShadowFilterRow {
  kind: string;
  op: string;
  input: number;
  actual: number[];
  reference: number[];
  expected: number;
}

const FILTER_OPS = [
  "BasicShadowFilter",
  "BasicPointShadowFilter",
  "VSMShadowFilter",
];

/**
 * Compares the r187 basic and VSM shadow filters with the native helpers on
 * whichever Playwright project loads the probe. The `webgpu` project passes
 * `true` so the page uses WebGPU. Both renderers run `reversedDepthBuffer`
 * false, so the LessEqual compare puts the 0.25 reference row at 1 and the
 * 0.9 row at 0, and the VSM rows are fully lit at and below the mean.
 */
export function registerShadowBasicTest(): void {
  test("basic and VSM shadow filters match r187", async ({
    page,
  }, testInfo) => {
    await loadProbe(
      page,
      "shader-shadow-basic-page.mjs",
      "[data-shadow-basic=ready]",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            shadowBasicProbe(g: boolean): Promise<ShadowFilterRow[]>;
          }
        ).shadowBasicProbe(gpu),
      testInfo.project.name === "webgpu",
    );
    expect(rows.length).toBeGreaterThan(0);
    const ops = new Set(rows.map((row) => row.op));
    for (const op of FILTER_OPS) expect(ops.has(op), op).toBe(true);
    for (const op of ["BasicShadowFilter", "BasicPointShadowFilter"]) {
      const outcomes = rows
        .filter((row) => row.op === op)
        .map((row) => row.expected);
      expect(outcomes, `${op} covers both compare outcomes`).toContain(1);
      expect(outcomes, `${op} covers both compare outcomes`).toContain(0);
    }
    for (const row of rows) {
      // The padding channels distinguish every row from the (0.05, 0.1, 0.15)
      // clear color even when the filtered result is an exact 0.
      for (const side of [row.actual, row.reference]) {
        expect(side[1], JSON.stringify(row)).toBe(0.5);
        expect(side[2], JSON.stringify(row)).toBe(0.25);
      }
      const unit =
        2 **
        Math.max(-24, Math.floor(Math.log2(Math.abs(row.expected || 1))) - 10);
      for (const value of [row.actual[0], row.reference[0]]) {
        expect(
          Math.abs(value - row.expected),
          JSON.stringify(row),
        ).toBeLessThanOrEqual(unit * 0.75);
      }
      expect(row.actual[0], JSON.stringify(row)).toBe(row.reference[0]);
    }
  });
}

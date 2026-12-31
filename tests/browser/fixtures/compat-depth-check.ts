import { test, expect } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";
/** Actual depth rather than color texels, with two orthographic and two perspective distances. */
export function registerDepthTextures(gpu: boolean) {
  test("samples render-target depth across resizes, cube atlas and single-face updates", async ({
    page,
  }) => {
    await loadProbe(page, "compat-depth-page.ts", "[data-compat-depth=ready]");
    const rows = await page.evaluate(
      (active) => window.probeDepthTextures(active),
      gpu,
    );
    const expected = [0.2, 0.7, 1, 0.5, 0.55, 0.825, 1, 0.55, 0.825];
    expect(rows).toHaveLength(expected.length);
    for (const [i, row] of rows.entries()) {
      for (const c of row.slice(0, 3))
        expect(
          Math.abs(c - expected[i] * 255),
          JSON.stringify(rows),
        ).toBeLessThanOrEqual(1);
      expect(row[3]).toBe(255);
    }
  });
}

import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";
import { GATES } from "./addon-scene-inputs-expected.mjs";
import { rows, expected } from "./addon-scene-helpers-expected.mjs";

export function registerHelpers() {
  test("r187 auxiliary shader exports", async ({ page }, info) => {
    await loadProbe(page, "addon-scene-helpers-page.mjs", "[data-helpers]");
    const results = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            helperProbe(gpu: boolean): Promise<number[][][][]>;
          }
        ).helperProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(results).toHaveLength(rows.length);
    for (const [i, row] of rows.entries())
      for (const [j, { bx, by, name }] of GATES.entries()) {
        const oracle = expected(row, bx, by).map((v) => Math.round(255 * v));
        const [native, reference] = results[i][j];
        for (const [c, value] of oracle.entries()) {
          const label = JSON.stringify(row) + " " + name + " " + String(c);
          expect(
            Math.abs(native[c] - value),
            label + " native",
          ).toBeLessThanOrEqual(1);
          expect(
            Math.abs(reference[c] - value),
            label + " r187",
          ).toBeLessThanOrEqual(1);
          expect(native[c], label + " cross").toBe(reference[c]);
        }
      }
  });
}

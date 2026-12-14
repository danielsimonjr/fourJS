import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";
import { expectedCoverage } from "./path-fringe-expected.mjs";

export function registerPathFringeTest(): void {
  test("§52 fill fringe covers half a pixel at each horizontal edge", async ({
    page,
  }, info) => {
    await loadProbe(page, "path-fringe-page.mjs", "[data-path-fringe=ready]");
    const red = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            pathFringeProbe(gpu: boolean): Promise<number[]>;
          }
        ).pathFringeProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(red).toHaveLength(63);
    for (const [row, byte] of red.entries()) {
      expect(
        Math.abs(byte - 255 * expectedCoverage(row)),
        "row " + String(row),
      ).toBeLessThanOrEqual(1);
    }
  });
}

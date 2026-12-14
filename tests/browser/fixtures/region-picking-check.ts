import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

/** Exercise odd-width, concurrent readbacks from a subviewport over two frames. */
export function registerRegionPickingTest(): void {
  test("regional picks return unique visible IDs in bottom-up order from their original frame", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "region-picking-page.mjs",
      "[data-region-picking=ready]",
    );
    const hits = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            regionPicking(gpu: boolean): Promise<number[][]>;
          }
        ).regionPicking(gpu),
      info.project.name === "webgpu",
    );
    expect(hits).toEqual([[1, 2, 1, 0], [1, 2, 1], [1, 0], [1], [2]]);
  });
}

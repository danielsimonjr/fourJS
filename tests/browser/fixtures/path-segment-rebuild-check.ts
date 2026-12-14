import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

export function registerPathSegmentsTest(): void {
  test("§52 updating the third segment repaints it in the existing scene", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "path-segment-rebuild-page.mjs",
      "[data-path-segments=ready]",
    );
    const frames = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            pathSegmentsProbe(gpu: boolean): Promise<number[][]>;
          }
        ).pathSegmentsProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(frames).toEqual([
      [255, 255, 255, 0],
      [255, 255, 0, 255],
    ]);
  });
}

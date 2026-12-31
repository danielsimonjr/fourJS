import { test, expect } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

/** Compare the two texels as the material, coordinate source and texture matrix change. */
export function registerAutoUv(gpu: boolean) {
  test("updates automatic texture transforms and channels while preserving explicit coordinates", async ({
    page,
  }) => {
    await loadProbe(page, "compat-auto-uv-page.ts", "[data-auto-uv=ready]");
    const result = await page.evaluate(
      (active) => window.sampleUv(active),
      gpu,
    );
    const red = [255, 0, 0, 255],
      green = [0, 255, 0, 255];
    expect(result.retained).toBe(true);
    expect(result.colors).toEqual([
      red,
      green,
      green,
      red,
      green,
      red,
      red,
      green,
    ]);
  });
}

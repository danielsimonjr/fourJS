import { type Page, expect } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

/** Compare scene and pass output transfers, antialiased edges and quad coverage. */
export async function checkComposer(page: Page, gpu: boolean): Promise<void> {
  await loadProbe(page, "compat-composer-page.ts", "[data-composer=ready]");
  const pixels = await page.evaluate(
    (active) => window.composePixels(active),
    gpu,
  );
  for (const [pixel, value] of [
    [pixels.direct, 137],
    [pixels.srgb, 137],
    [pixels.reinhard, 156],
    [pixels.linear, 85],
    [pixels.offscreen, 85],
  ] as const) {
    expect(
      Math.abs(pixel[0] - value),
      JSON.stringify(pixels),
    ).toBeLessThanOrEqual(2);
    expect(pixel.slice(1)).toEqual([0, 0, 255]);
  }
  expect(pixels.blue).toEqual([0, 0, 255, 255]);
  expect(pixels.restored).toBe(true);
  expect(pixels.before).toBe(0);
  expect(pixels.after).toBeGreaterThan(8);
  expect(pixels.covered).toBe(true);
}

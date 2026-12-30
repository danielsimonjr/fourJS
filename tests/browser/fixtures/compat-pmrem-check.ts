import { test, expect } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

/** Inspect a polished and rough reflection, then replace the generated cube in place. */
export function registerPmremProbe(gpu: boolean) {
  test("uses PMREM radiance levels and refreshes a retained scene environment", async ({
    page,
  }) => {
    await loadProbe(
      page,
      "compat-environment-page.ts",
      "[data-compat-environment=ready]",
    );
    const frames = await page.evaluate(
      (useGpu) => window.probeCompatibilityPMREM(useGpu),
      gpu,
    );
    expect(frames.polished[0], JSON.stringify(frames)).toBeGreaterThan(225);
    expect(frames.polished[1]).toBeLessThan(10);
    expect(frames.polished[2]).toBeGreaterThan(225);
    expect(frames.rough[1]).toBeGreaterThan(30);
    expect(frames.rough[0]).toBeLessThan(frames.polished[0] - 20);
    expect(frames.rough[2]).toBeLessThan(frames.polished[2] - 20);
    expect(frames.updated).toEqual([0, 55, 0]);
    expect([27, 28]).toContain(frames.dimmed[1]);
    expect(frames.background).toEqual([0, 55, 0]);
    expect(frames.cleared).toEqual([0, 0, 0]);
  });
}

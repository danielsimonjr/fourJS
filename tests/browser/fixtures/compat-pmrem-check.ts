import { test, expect } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

/** Inspect a polished and rough reflection, then replace the generated cube in place. */
export function registerPmremProbe(gpu: boolean) {
  test("isolates per-surface PMREM rotations and restores scene lighting on release", async ({
    page,
  }) => {
    await loadProbe(
      page,
      "compat-environment-page.ts",
      "[data-compat-environment=ready]",
    );
    const frames = await page.evaluate(
      (useGpu) => window.probeMaterialEnvironments(useGpu),
      gpu,
    );
    const full = [0, 0, 255],
      dim = [0, 0, 64],
      black = [0, 0, 0],
      green = [0, 255, 0];
    const expected = {
      overrides: [full, [255, 0, 0], [0, 128, 0], full],
      isolated: [black, green, black, black],
      inherited: [dim, dim, green, dim],
      released: [dim, dim, dim, dim],
      cleared: [black, black, black, black],
    };
    for (const [name, panels] of Object.entries(expected))
      panels.forEach((rgb, panel) =>
        rgb.forEach((value, channel) => {
          const actual = frames[name as keyof typeof expected][panel][channel];
          expect(
            Math.abs(actual - value),
            JSON.stringify(frames),
          ).toBeLessThanOrEqual(2);
        }),
      );
  });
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
  test("captures RoomEnvironment and ColorEnvironment through PMREMGenerator.fromScene", async ({
    page,
  }) => {
    await loadProbe(
      page,
      "compat-environment-page.ts",
      "[data-compat-environment=ready]",
    );
    const frames = await page.evaluate(
      (useGpu) => window.probeScenePMREM(useGpu),
      gpu,
    );
    expect(
      Math.max(...frames.studioLit),
      JSON.stringify(frames),
    ).toBeGreaterThan(25);
    expect(frames.greenLit[1], JSON.stringify(frames)).toBeGreaterThan(180);
    expect(frames.greenLit[0], JSON.stringify(frames)).toBeLessThan(15);
    expect(frames.greenLit[2], JSON.stringify(frames)).toBeLessThan(15);
  });
}

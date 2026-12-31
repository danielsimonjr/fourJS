import { test, expect } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

/** Measure the halo beyond a bright stripe and verify single-pass RGB and alpha. */
export function registerCompatBloom(gpu: boolean) {
  test("bloom, tint, threshold and grain operate on linear composer targets", async ({
    page,
  }) => {
    await loadProbe(page, "compat-bloom-page.ts", "[data-compat-bloom=ready]");
    const frame = await page.evaluate(
      (active) => window.probeCompatBloom(active),
      gpu,
    );
    const {
      base,
      blurred,
      glow,
      thresholdError,
      luminance,
      grain,
      dots,
      retained,
    } = frame;
    const details = JSON.stringify(frame);
    expect(base, details).toEqual([
      [0, 0, 0, 1],
      [1, 1, 1, 1],
    ]);
    // On a 64-wide surface each 1/512 tap advances by one eighth of a pixel.
    // The sample just outside the stripe interpolates black and white.
    let sum = 0,
      halo = 0;
    for (let tap = -12; tap <= 12; tap++) {
      const weight = Math.exp(-0.5 * (tap / 4) ** 2);
      sum += weight;
      halo += weight * Math.max(0, Math.min(1, tap / 8));
    }
    expect(blurred[0][0], details).toBeCloseTo(halo / sum, 2);
    expect(blurred[1][0]).toBeGreaterThan(1.9);
    expect(blurred[1][3]).toBeCloseTo(2, 2);
    expect(glow[0][0], details).toBeGreaterThan(0.01);
    expect(glow[0].slice(1, 3)).toEqual([0, 0]);
    expect(glow[1][0]).toBeGreaterThan(1);
    expect(glow[1].slice(1, 3)).toEqual([1, 1]);
    expect(thresholdError).toBeLessThan(0.001);
    for (const channel of luminance.slice(0, 3))
      expect(channel, details).toBeCloseTo(0.2126, 3);
    expect(luminance[3]).toBe(0.25);
    expect(grain).toBeGreaterThan(0.05);
    expect(dots[0], details).toBeCloseTo(-4, 1);
    expect(dots[1]).toBeCloseTo(4, 1);
    expect(dots[2]).toBe(0.25);
    expect(retained).toBe(true);
  });
}

import { test, expect } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

/** Compare ribbon width, caps, clip behavior and independent per-instance dash colors. */
export function registerWideLines(gpu: boolean) {
  test("wide lines honor pixel and world widths, near clipping and animated dashes", async ({
    page,
  }) => {
    await loadProbe(
      page,
      "compat-wide-lines-page.ts",
      "[data-wide-lines=ready]",
    );
    const frame = await page.evaluate(
      (active) => window.probeWideLines(active),
      gpu,
    );
    const black = [0, 0, 0],
      green = [0, 255, 0],
      red = [255, 0, 0],
      blue = [0, 0, 255];
    const {
      gradient: [left, mid, right],
      ...results
    } = frame;
    expect(left[0]).toBeGreaterThan(mid[0]);
    expect(mid[0]).toBeGreaterThan(right[0]);
    expect(left[2]).toBeLessThan(mid[2]);
    expect(mid[2]).toBeLessThan(right[2]);
    expect(results, JSON.stringify(frame)).toEqual({
      solid: 8,
      caps: [black, green, black, green, black],
      fixed: 8,
      thin: 4,
      far: 4,
      near: 8,
      eye: 4,
      clipped: 4,
      hidden: 0,
      first: [red, black, blue, black],
      shifted: [black, red, black, blue],
      height: [8, 16],
      single: [black, red, black, black],
    });
  });
}

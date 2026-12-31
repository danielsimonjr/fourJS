import { test, expect } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

/** Verify actual instance counts and texels on either native renderer. */
export function registerInstancedGeometry(gpu: boolean) {
  test("matches repeat divisors, replacement step modes and explicit instance limits", async ({
    page,
  }) => {
    await loadProbe(
      page,
      "compat-instanced-page.ts",
      "[data-compat-instanced=ready]",
    );
    const frames = await page.evaluate(
      (active) => window.probeInstancedGeometry(active),
      gpu,
    );
    const black = [0, 0, 0],
      red = [255, 0, 0],
      halfRed = [128, 0, 0],
      blue = [0, 0, 255];
    function matches(
      frame: typeof frames.full,
      count: number,
      expected: number[][],
    ) {
      expect(frame.count, JSON.stringify(frames)).toBe(count);
      expected.forEach((pixel, x) =>
        pixel.forEach((v, c) =>
          expect(
            Math.abs(frame.pixels[x][c] - v),
            JSON.stringify(frames),
          ).toBeLessThanOrEqual(1),
        ),
      );
    }
    matches(frames.full, 4, [red, halfRed, blue, [0, 0, 128]]);
    matches(frames.clipped, 3, [red, halfRed, blue, black]);
    matches(frames.none, 0, [black, black, black, black]);
    matches(frames.changed, 4, [red, halfRed, [0, 255, 0], [0, 128, 0]]);
    const white = [255, 255, 255],
      gray = [128, 128, 128];
    matches(frames.vertices, 4, [white, gray, white, gray]);
    matches(frames.shortest, 2, [[255, 0, 255], [0, 128, 128], black, black]);
    matches(frames.twice, 2, [[191, 0, 0], black, black, black]);
    matches(frames.off, 0, [black, black, black, black]);
  });
}

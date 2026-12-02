import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

interface SdfTextFrame {
  scale: number;
  opacity: number;
  shift: number;
  clearAlpha: number;
  pixels: number[];
}
declare global {
  interface Window {
    sdfTextProbe(gpu: boolean): Promise<SdfTextFrame[]>;
  }
}

/** Checks screen-space ink coverage against the area of each physical pixel inside a stem. */
export function registerSdfTextTest(): void {
  test("signed-distance Text preserves analytic edge coverage through zoom and opacity changes", async ({
    page,
  }, info) => {
    await loadProbe(page, "sdf-text-page.mjs", "[data-sdf-text='ready']");
    const frames = await page.evaluate(
      (gpu) => window.sdfTextProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(frames).toHaveLength(4);
    for (const { scale, opacity, shift, clearAlpha, pixels } of frames) {
      const width = pixels.length / 4;
      const left = width / 2 + shift - 1.25 * scale;
      const right = width / 2 + shift + 1.25 * scale;
      for (let x = 0; x < width; x++) {
        const area = Math.max(0, Math.min(x + 1, right) - Math.max(x, left));
        const coverage = area * opacity;
        // Four atlas texels span all 256 alpha levels. A half-level of
        // encoding error scales to at most two output bytes per unit of zoom.
        const nearEdge =
          Math.min(Math.abs(x + 0.5 - left), Math.abs(x + 0.5 - right)) <= 0.6;
        const tolerance = nearEdge ? Math.ceil(2 * scale * opacity) + 1 : 1;
        expect(
          Math.abs(pixels[x * 4] - Math.round(255 * coverage)),
          `scale ${scale}, x ${x}`,
        ).toBeLessThanOrEqual(tolerance);
        expect(pixels.slice(x * 4 + 1, x * 4 + 3)).toEqual([0, 0]);
        expect(
          Math.abs(
            pixels[x * 4 + 3] -
              Math.round(255 * (coverage + clearAlpha * (1 - coverage))),
          ),
        ).toBeLessThanOrEqual(tolerance);
      }
    }
  });
}

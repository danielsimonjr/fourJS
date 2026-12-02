import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

/**
 * Compares viewport depth conversions with r187 on whichever Playwright project
 * loads the probe. The `webgpu` project passes `true` so the page uses WebGPU.
 */
export function registerViewportDepthTest(): void {
  test("viewport depth conversions match r187", async ({
    page,
  }, testInfo) => {
    await loadProbe(
      page,
      "shader-viewport-depth-page.mjs",
      "[data-viewport-depth=ready]",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            viewportDepthProbe(g: boolean): Promise<
              {
                kind: string;
                op: string;
                actual: number;
                reference: number;
                expected: number;
              }[]
            >;
          }
        ).viewportDepthProbe(gpu),
      testInfo.project.name === "webgpu",
    );
    expect(rows.length).toBeGreaterThan(0);
    const ops = new Set(rows.map((row) => row.op));
    for (const name of [
      "viewZToOrthographicDepth",
      "viewZToReversedOrthographicDepth",
      "viewZToPerspectiveDepth",
      "viewZToReversedPerspectiveDepth",
      "viewZToLogarithmicDepth",
      "logarithmicDepthToViewZ",
      "orthographicDepthToViewZ",
      "perspectiveDepthToViewZ",
      "projectionDepth",
      "depth",
      "linearDepth",
      "ViewportDepthNode",
      "viewportLinearDepth",
    ]) {
      expect(ops.has(name), name).toBe(true);
    }
    for (const row of rows) {
      const unit =
        2 **
        Math.max(-24, Math.floor(Math.log2(Math.abs(row.expected || 1))) - 10);
      for (const value of [row.actual, row.reference]) {
        expect(
          Math.abs(value - row.expected),
          JSON.stringify(row),
        ).toBeLessThanOrEqual(unit * 0.75);
      }
      expect(row.actual, JSON.stringify(row)).toBe(row.reference);
    }
  });
}

import { test, expect } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";
/** Renderer counters and actual texels must agree on both index modes. */
export function registerBatchedMesh(gpu: boolean) {
  test("packs unrelated surfaces into one draw and updates poses, tints, visibility and slot reuse", async ({
    page,
  }) => {
    await loadProbe(
      page,
      "compat-batched-page.ts",
      "[data-compat-batched=ready]",
    );
    const outputs = await page.evaluate(
      (active) => window.probeBatchedMesh(active),
      gpu,
    );
    const black = [0, 0, 0],
      red = [255, 0, 0],
      green = [0, 255, 0],
      blue = [0, 0, 255],
      white = [255, 255, 255];
    for (const result of outputs) {
      expect(result.all).toEqual({
        draws: 1,
        triangles: 5,
        pixels: [red, green, blue, black],
      });
      expect(result.edited).toEqual({
        draws: 1,
        triangles: 4,
        pixels: [black, green, black, blue],
      });
      expect(result.reused).toEqual({
        draws: 1,
        triangles: 2,
        pixels: [black, black, white, black],
      });
      expect(result.culled).toEqual({
        draws: 0,
        triangles: 0,
        pixels: [black, black, black, black],
      });
    }
  });
}

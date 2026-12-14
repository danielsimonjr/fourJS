import { test, expect } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

export function registerRigShadowTest(): void {
  test("texture palette joint 512 moves the shadow between frames", async ({
    page,
  }, info) => {
    await loadProbe(page, "rig-shadow-page.mjs", "[data-rig-shadow=ready]");
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as { rigShadow(g: boolean): Promise<number[][]> }
        ).rigShadow(gpu),
      info.project.name === "webgpu",
    );
    expect(rows).toHaveLength(2);
    for (const [i, row] of rows.entries()) {
      expect(Math.abs(row[i] - 127.5)).toBeLessThan(2);
      expect(row[1 - i]).toBe(255);
    }
  });
}

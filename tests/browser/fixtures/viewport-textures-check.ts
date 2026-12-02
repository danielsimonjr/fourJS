import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

/** Compares viewport texture sampling with r187 on WebGL2 and WebGPU. */
export function registerViewportTexturesTest(): void {
  test("viewport texture nodes match r187", async ({ page }, testInfo) => {
    await loadProbe(
      page,
      "shader-viewport-textures-page.mjs",
      "[data-viewport-textures=ready]",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            viewportTexturesProbe(
              g: boolean,
            ): Promise<{ op: string; mismatches: number; span: number }[]>;
          }
        ).viewportTexturesProbe(gpu),
      testInfo.project.name === "webgpu",
    );
    expect(rows.length).toBe(8);
    for (const name of [
      "viewportTexture",
      "ViewportTextureNode",
      "viewportSharedTexture",
      "ViewportSharedTextureNode",
      "viewportMipTexture",
      "viewportOpaqueMipTexture",
      "viewportDepthTexture",
      "ViewportDepthTextureNode",
    ]) {
      expect(
        rows.some((row) => row.op === name),
        name,
      ).toBe(true);
    }
    for (const row of rows) {
      expect(row.mismatches, JSON.stringify(row)).toBe(0);
      expect(row.span, JSON.stringify(row)).toBeGreaterThan(0);
    }
  });
}

import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

/**
 * Compares the r187 structural utility node classes with r187 on whichever
 * Playwright project loads the probe. The `webgpu` project passes `true` so
 * the page uses WebGPU. #1392b adds the `StorageArrayElementNode` row.
 */
export function registerStructuralTest(): void {
  test("structural utility node classes match r187 pixels", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "shader-structural-page.mjs",
      "[data-shader-structural='ready']",
    );
    const { rows } = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            shaderStructuralProbe(gpu: boolean): Promise<{
              rows: {
                name: string;
                max: number;
                cpu: number;
                actual: number[];
                reference: number[];
              }[];
            }>;
          }
        ).shaderStructuralProbe(gpu),
      info.project.name === "webgpu",
    );
    const names = [
      "ArrayElementNode",
      "ConvertNode",
      "FlipNode",
      "JoinNode",
      "MemberNode",
      "SetNode",
      "SplitNode",
    ];
    expect(rows.map((row) => row.name)).toEqual(names);
    for (const row of rows) {
      const nativeRgb = row.actual[0] + row.actual[1] + row.actual[2];
      const referenceRgb =
        row.reference[0] + row.reference[1] + row.reference[2];
      expect(nativeRgb, JSON.stringify(row)).toBeGreaterThan(0);
      expect(referenceRgb, JSON.stringify(row)).toBeGreaterThan(0);
      expect(row.max, JSON.stringify(row)).toBeLessThan(0.002);
      expect(row.cpu, JSON.stringify(row)).toBeLessThan(0.002);
    }
  });
}

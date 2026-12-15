import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

const MAP_OPS = [
  "bumpMap",
  "BumpMapNode",
  "normalMap",
  "NormalMapNode",
  "NormalRGPacking",
  "NormalGAPacking",
] as const;

const FACING_OPS = [
  "faceDirection",
  "FrontFacingNode",
  "negateOnBackSide",
  "directionToFaceDirection",
] as const;

/** Compares bump, normal and front-facing TSL display nodes with r187 on both GPU backends. */
export function registerShaderBumpNormalTest(): void {
  test("bump, normal and front-facing nodes match r187", async ({
    page,
  }, testInfo) => {
    await loadProbe(
      page,
      "shader-bump-normal-page.mjs",
      "[data-shader-bump-normal=ready]",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            shaderBumpNormalProbe(g: boolean): Promise<
              {
                kind: string;
                op: string;
                side: string;
                max: number;
                centerActual: number;
                centerRef: number;
                covered: number;
                nearClear: number;
                spread: number;
              }[]
            >;
          }
        ).shaderBumpNormalProbe(gpu),
      testInfo.project.name === "webgpu",
    );
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      const tol = row.kind === "map" ? 0.03 : 0.008;
      const label = JSON.stringify(row);
      expect(row.max, label).toBeLessThanOrEqual(tol);
      expect(row.covered, label).toBe(24 * 24);
      expect(row.nearClear, label).toBe(0);
      expect(row.spread, label).toBeGreaterThan(
        row.kind === "map" ? 0.02 : 0.2,
      );
      expect(Math.abs(row.centerActual), label).toBeGreaterThan(0.05);
      expect(Math.abs(row.centerRef), label).toBeGreaterThan(0.05);
    }
    const ops = new Set(rows.map((row) => row.op));
    for (const name of [...MAP_OPS, ...FACING_OPS]) {
      expect(ops.has(name), name).toBe(true);
    }
  });
}

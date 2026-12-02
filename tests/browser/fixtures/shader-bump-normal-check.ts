import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

const MAP_OPS = [
  "bumpMap",
  "BumpMapNode",
  "normalMap",
  "NormalMapNode",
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
              }[]
            >;
          }
        ).shaderBumpNormalProbe(gpu),
      testInfo.project.name === "webgpu",
    );
    expect(rows.length).toBeGreaterThan(0);
    const ops = new Set(rows.map((row) => row.op));
    for (const name of [...MAP_OPS, ...FACING_OPS]) {
      expect(ops.has(name), name).toBe(true);
    }
    for (const row of rows) {
      const mapTol = row.kind === "map" ? 0.08 : 0.02;
      expect(row.max, JSON.stringify(row)).toBeLessThanOrEqual(mapTol);
      expect(
        Math.abs(row.centerActual - row.centerRef),
        JSON.stringify(row),
      ).toBeLessThanOrEqual(mapTol);
    }
  });
}

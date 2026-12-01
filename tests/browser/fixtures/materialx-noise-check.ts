import { expect, test, type Page } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

interface NoiseRow {
  name: string;
  dim: number;
  values: number[];
  actual: number[];
  additionalWebgl?: number[];
  reference: number[];
  expected: number[];
}

async function compareFields(
  page: Page,
  gpu: boolean,
  wideFractals = false,
): Promise<void> {
  const rows = await page.evaluate(
    ({ gpu, wideFractals }) =>
      (
        window as unknown as {
          materialXNoiseProbe(
            gpu: boolean,
            wideFractals: boolean,
          ): Promise<NoiseRow[]>;
        }
      ).materialXNoiseProbe(gpu, wideFractals),
    { gpu, wideFractals },
  );
  expect(new Set(rows.map((r) => r.name)).size).toBe(wideFractals ? 2 : 10);
  expect(rows.length).toBe(wideFractals ? 8 : 64);
  for (const row of rows) {
    for (const [index, expected] of row.expected.entries()) {
      const halfStep =
        2 ** Math.max(-24, Math.floor(Math.log2(Math.abs(expected))) - 10);
      const diagnostic = JSON.stringify(row);
      // Composed rotations use device f32 trigonometry before evaluating three octaves.
      const tolerance = row.name.startsWith("mx_unified") ? 2 : 0.55;
      for (const native of wideFractals
        ? [row.actual, row.additionalWebgl]
        : [row.actual]) {
        expect(native, diagnostic).toBeDefined();
        const value = native?.[index] ?? NaN;
        expect(
          Math.abs(value - row.reference[index]),
          diagnostic,
        ).toBeLessThanOrEqual(halfStep);
        expect(Math.abs(value - expected), diagnostic).toBeLessThanOrEqual(
          tolerance * halfStep + 0.000003,
        );
      }
      expect(
        Math.abs(row.reference[index] - expected),
        diagnostic,
      ).toBeLessThanOrEqual(tolerance * halfStep + 0.000003);
    }
  }
}

/** Compares live MaterialX fields to pinned r187 raster output and a separate numeric evaluator. */
export function registerMaterialXNoiseTest(): void {
  test("MaterialX Perlin, cell, fractal and unified fields match r187 and independent lattice values", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "materialx-noise-page.mjs",
      "[data-materialx-noise=ready]",
    );
    await compareFields(page, info.project.name === "webgpu");
  });
}

/** Uses r187's WebGPU reference for the wide fractals on both native renderers. */
export function registerMaterialXWideFractalTest(): void {
  test("RGB and RGBA MaterialX fractals on native WebGL2 and WebGPU match r187 WebGPU pixels", async ({
    page,
  }) => {
    await loadProbe(
      page,
      "materialx-noise-page.mjs",
      "[data-materialx-noise=ready]",
    );
    await compareFields(page, true, true);
  });
}

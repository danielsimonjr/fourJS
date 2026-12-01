import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

/** Compare live material factors, channel maps, transformed UVs and evaluated shading normals against r187. */
export function registerMaterialPropertiesTest(): void {
  test("all material shader accessors follow native and r187 inputs across map changes", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "shader-material-values-page.mjs",
      "[data-material-values='ready']",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            materialValues(gpu: boolean): Promise<
              {
                name: string;
                phase: number;
                actual: number[];
                expected: number[];
              }[]
            >;
          }
        ).materialValues(gpu),
      info.project.name === "webgpu",
    );
    expect(rows).toHaveLength(192);
    for (const row of rows) {
      expect(row.actual, row.name + " phase " + row.phase).toEqual(
        row.expected,
      );
      expect(row.expected[0]).toBeGreaterThan(0);
    }
    for (const name of [
      "color",
      "colorChannels",
      "emissiveChannels",
      "opacityChannels",
      "roughness",
      "metalness",
      "normal",
      "normalTangent",
      "normalObject",
      "normalBump",
      "clearcoatNormal",
      "ao",
      "lightMap",
    ]) {
      const phases = rows.filter((row) => row.name === name);
      expect(phases).toHaveLength(4);
      expect(phases[1].actual).not.toEqual(phases[2].actual);
      expect(phases[1].actual).not.toEqual(phases[0].actual);
    }
  });
}

import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

/** Compare live material factors, channel maps, transformed UVs and evaluated shading normals against r187. */
export function registerMaterialPropertiesTest(): void {
  test("physical shading terms match r187 after material setup and texture replacement", async ({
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
            materialValues(
              gpu: boolean,
              mode: "shading",
            ): Promise<
              {
                name: string;
                phase: number;
                actual: number[];
                expected: number[];
              }[]
            >;
          }
        ).materialValues(gpu, "shading"),
      info.project.name === "webgpu",
    );
    expect(rows).toHaveLength(88);
    for (const row of rows) {
      expect(row.actual, row.name + " phase " + row.phase).toEqual(
        row.expected,
      );
      expect(row.expected[0]).toBeGreaterThan(0);
    }
    for (const name of new Set(rows.map((row) => row.name))) {
      const values = rows
        .filter((row) => row.name === name)
        .map((row) => row.expected.join());
      expect(new Set(values).size, name).toBeGreaterThan(1);
    }
    for (const name of [
      "specularColorBlended",
      "diffuseContribution",
      "metalness",
    ]) {
      const mapped = rows.filter((r) => r.name === name && r.phase === 1);
      expect(mapped).toHaveLength(1);
      expect(mapped[0].expected.slice(0, 3)).not.toEqual(
        mapped[0].expected.slice(4, 7),
      );
    }
  });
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
  test("material environment shaders follow scene inputs and per-material overrides", async ({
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
            materialValues(
              gpu: boolean,
              environmentOnly: boolean,
            ): Promise<
              {
                name: string;
                column: number;
                actual: number[];
                expected: number[];
              }[]
            >;
          }
        ).materialValues(gpu, true),
      info.project.name === "webgpu",
    );
    expect(rows).toHaveLength(40);
    for (const { name, column, actual, expected } of rows) {
      expect(actual, name + " column " + column).toEqual(expected);
      expect(expected.some((channel) => channel > 0)).toBe(true);
    }
    const states = rows.filter((row) => row.column === -1);
    expect(
      new Set(states.map((row) => row.expected[0])).size,
    ).toBeGreaterThanOrEqual(5);
  });
}

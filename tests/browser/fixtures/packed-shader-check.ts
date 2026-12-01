import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

declare global {
  interface Window {
    packedWords(
      gpu: boolean,
      mode?: "packed" | "count" | "bitcast",
    ): Promise<
      {
        name: string;
        actual: number[];
        reference: number[];
        expected: number[];
      }[]
    >;
  }
}

export function registerPackedShaderTest() {
  for (const mode of ["packed", "count", "bitcast"] as const) {
    test(
      mode === "bitcast"
        ? "integer and floating bitcasts match r187 and exact 32-bit words"
        : mode === "count"
          ? "integer bit counts across eight scalar and vector types match r187 and CPU words"
          : "all 18 packed shader operations agree with r187 and exact byte words",
      async ({ page }, info) => {
        await loadProbe(
          page,
          "packed-shader-page.mjs",
          "[data-packed-shader='ready']",
        );
        const rows = await page.evaluate(
          ({ gpu, mode }) => window.packedWords(gpu, mode),
          { gpu: info.project.name === "webgpu", mode },
        );
        expect(rows).toHaveLength({ packed: 18, count: 24, bitcast: 13 }[mode]);
        for (const row of rows) {
          expect(row.reference, row.name + " r187").toEqual(row.expected);
          expect(row.actual, row.name + " native").toEqual(row.expected);
        }
      },
    );
  }
}

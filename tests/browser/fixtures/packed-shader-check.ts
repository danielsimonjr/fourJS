import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

declare global {
  interface Window {
    packedWords(
      gpu: boolean,
      bitcounts?: boolean | "operators",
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
  for (const bitcounts of [false, true, "operators"] as const) {
    test(
      bitcounts === "operators"
        ? "integer bitwise, shifts and PCG hash match r187 and CPU"
        : bitcounts
          ? "integer bit counts across eight scalar and vector types match r187 and CPU words"
          : "all 18 packed shader operations agree with r187 and exact byte words",
      async ({ page }, info) => {
        await loadProbe(
          page,
          "packed-shader-page.mjs",
          "[data-packed-shader='ready']",
        );
        const rows = await page.evaluate(
          ({ gpu, bitcounts }) => window.packedWords(gpu, bitcounts),
          { gpu: info.project.name === "webgpu", bitcounts },
        );
        expect(rows).toHaveLength(
          bitcounts === "operators" ? 13 : bitcounts ? 24 : 18,
        );
        for (const row of rows) {
          expect(row.reference, row.name + " r187").toEqual(row.expected);
          expect(row.actual, row.name + " native").toEqual(row.expected);
        }
      },
    );
  }
}

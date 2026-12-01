import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

declare global {
  interface Window {
    packedWords(
      gpu: boolean,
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
  test("all 18 packed shader operations agree with r187 and exact byte words", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "packed-shader-page.mjs",
      "[data-packed-shader='ready']",
    );
    const rows = await page.evaluate(
      (gpu) => window.packedWords(gpu),
      info.project.name === "webgpu",
    );
    expect(rows).toHaveLength(18);
    for (const row of rows) {
      expect(row.reference, row.name + " r187").toEqual(row.expected);
      expect(row.actual, row.name + " native").toEqual(row.expected);
    }
  });
}

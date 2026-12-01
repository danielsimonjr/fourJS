import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

declare global {
  interface Window {
    packedWords(
      gpu: boolean,
      mode?: "packed" | "count" | "bitcast" | "operators" | "variables",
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
  test("scoped texture coordinates and shader input overrides match five r187 context bindings", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "shader-input-context-page.mjs",
      "[data-shader-input-context='ready']",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            shaderInputContextProbe(gpu: boolean): Promise<
              {
                mode: string;
                pass: number;
                actual: number[];
                reference: number[];
                expected: number[];
              }[]
            >;
          }
        ).shaderInputContextProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(rows.map(({ mode, pass }) => [mode, pass])).toEqual(
      [
        "context",
        "ContextNode",
        "overrideNode",
        "overrideNodes",
        "OverrideContextNode",
      ].flatMap((mode) => [
        [mode, 0],
        [mode, 1],
      ]),
    );
    for (const row of rows) {
      expect(row.actual, JSON.stringify(row)).toEqual(row.expected);
      expect(row.reference, JSON.stringify(row)).toEqual(row.expected);
    }
  });
  for (const [mode, count, title] of [
    [
      "packed",
      18,
      "all 18 packed shader operations agree with r187 and exact byte words",
    ],
    [
      "count",
      24,
      "integer bit counts across eight scalar and vector types match r187 and CPU words",
    ],
    [
      "operators",
      13,
      "integer bitwise, shifts and PCG hash match r187 and CPU",
    ],
    [
      "bitcast",
      13,
      "integer and floating bitcasts match r187 and exact 32-bit words",
    ],
    [
      "variables",
      24,
      "prefix and postfix variable updates match r187 captured and final values",
    ],
  ] as const) {
    test(title, async ({ page }, info) => {
      await loadProbe(
        page,
        "packed-shader-page.mjs",
        "[data-packed-shader='ready']",
      );
      const rows = await page.evaluate(
        ({ gpu, mode }) => window.packedWords(gpu, mode),
        { gpu: info.project.name === "webgpu", mode },
      );
      expect(rows).toHaveLength(count);
      for (const row of rows) {
        expect(row.reference, row.name + " r187").toEqual(row.expected);
        expect(row.actual, row.name + " native").toEqual(row.expected);
      }
    });
  }
}

import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

declare global {
  interface Window {
    typedShaderInputs(
      gpu: boolean,
    ): Promise<{ actual: number[]; original: number[] }[]>;
    uniformFlowProbe(
      gpu: boolean,
    ): Promise<{ actual: number[]; original: number[] }[]>;
    packedWords(
      gpu: boolean,
      mode?:
        | "packed"
        | "count"
        | "bitcast"
        | "operators"
        | "variables"
        | "components",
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
  test("all nine r187 NodeType inputs render after a native graph JSON round trip", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "typed-shader-input-page.mjs",
      "[data-typed-shader-inputs='ready']",
    );
    const frames = await page.evaluate(
      (gpu) => window.typedShaderInputs(gpu),
      info.project.name === "webgpu",
    );
    expect(frames).toHaveLength(2);
    for (const [phase, frame] of frames.entries()) {
      const expected = [13, 29, 37, 41, 31, 43, 59, 47, 5, 7].flatMap(
        (value) => [value, value + phase, 0, 255],
      );
      expect(frame.original, "r187 offset " + phase).toEqual(expected);
      expect(frame.actual, "fourJS offset " + phase).toEqual(expected);
    }
  });
  test("uniformFlow preserves implicit mip gradients and integer choices on alternating fragments", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "uniform-flow-page.mjs",
      "[data-uniform-flow='ready']",
    );
    const frames = await page.evaluate(
      (gpu) => window.uniformFlowProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(frames).toHaveLength(2);
    for (const [offset, frame] of frames.entries()) {
      const expected = Array.from({ length: 16 }, (_, pixel) =>
        (pixel + offset) % 2 ? [96, 32, 17, 255] : [192, 160, 68, 255],
      ).flat();
      expect(frame.original, "r187 offset " + offset).toEqual(expected);
      expect(frame.actual, "fourJS offset " + offset).toEqual(expected);
    }
  });
  test("named shader arguments and layered overrides match r187 across live uniform updates", async ({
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
            shaderInputContextProbe(
              gpu: boolean,
              utilities: boolean,
            ): Promise<
              { actual: number[]; reference: number[]; expected: number[] }[]
            >;
          }
        ).shaderInputContextProbe(gpu, true),
      info.project.name === "webgpu",
    );
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.actual).toEqual(row.expected);
      expect(row.reference).toEqual(row.expected);
    }
  });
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
      "components",
      6,
      "vector component updates match r187 setters for all four lanes and self-swaps",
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

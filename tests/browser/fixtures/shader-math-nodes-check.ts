import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

declare global {
  interface Window {
    shaderMathNodesProbe(gpu: boolean): Promise<
      {
        binding: string;
        actual: number[];
        reference: number[];
        expected: number[];
      }[]
    >;
  }
}

export function registerShaderMathNodesTest(): void {
  test("r187 math node classes and numeric constants match native shader graphs", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "shader-math-nodes-page.mjs",
      "[data-shader-math-nodes=ready]",
    );
    const rows = await page.evaluate(
      (gpu) => window.shaderMathNodesProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(rows).toHaveLength(14);
    expect(new Set(rows.map((row) => row.binding)).size).toBe(14);
    for (const row of rows) {
      for (let i = 0; i < 4; i++) {
        const unit = [
          "MathNode",
          "UnpackFloatNode",
          "PackFloatNode",
          "Packed4x8IntegerNode",
          "EPSILON",
          "HALF_PI",
          "INFINITY",
          "PI",
          "PI2",
          "TWO_PI",
        ].includes(row.binding)
          ? row.binding === "MathNode" ||
            row.binding === "UnpackFloatNode" ||
            row.binding === "PackFloatNode" ||
            row.binding === "Packed4x8IntegerNode"
            ? 2
            : 24
          : 1;
        for (const label of ["actual", "reference"] as const) {
          expect(
            Math.abs(row[label][i] - row.expected[i]),
            `${row.binding}:${label}:${i}`,
          ).toBeLessThanOrEqual(unit);
        }
        expect(
          Math.abs(row.actual[i] - row.reference[i]),
          `${row.binding}:pair:${i}`,
        ).toBeLessThanOrEqual(unit);
      }
    }
  });
}

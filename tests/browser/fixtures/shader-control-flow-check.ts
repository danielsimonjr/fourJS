import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

declare global {
  interface Window {
    shaderControlFlowProbe(gpu: boolean): Promise<
      {
        binding: string;
        index: number;
        max: number;
        cpu: number;
        actual: number[];
        reference: number[];
      }[]
    >;
  }
}

export function registerShaderControlFlowTest(): void {
  test("r187 If, Switch and Stack match native shader authoring", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "shader-control-flow-page.mjs",
      "[data-shader-control-flow=ready]",
    );
    const rows = await page.evaluate(
      (gpu) => window.shaderControlFlowProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(rows).toHaveLength(12);
    expect(new Set(rows.map((row) => row.binding)).size).toBe(3);
    for (const row of rows) {
      expect(row.max, `${row.binding}:${row.index}:pair`).toBeLessThanOrEqual(
        1 / 255,
      );
      expect(row.cpu, `${row.binding}:${row.index}:cpu`).toBeLessThanOrEqual(
        row.binding === "Stack" ? 2 / 255 : 1 / 255,
      );
    }
  });
}

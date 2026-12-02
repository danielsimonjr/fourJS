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
    const clear = [0, 0, 0, 0];
    const opaqueClear = [0, 0, 0, 255];
    for (const binding of ["If", "Switch", "Stack"]) {
      const group = rows.filter((row) => row.binding === binding);
      expect(group).toHaveLength(4);
      const signature = (pixel: number[]) => pixel.join(",");
      expect(
        new Set(group.map((row) => signature(row.actual))).size,
      ).toBeGreaterThan(1);
      expect(
        new Set(group.map((row) => signature(row.reference))).size,
      ).toBeGreaterThan(1);
      for (const row of group) {
        expect(row.actual, `${binding}:actual-clear`).not.toEqual(clear);
        expect(row.actual, `${binding}:actual-black`).not.toEqual(opaqueClear);
        expect(row.reference, `${binding}:reference-clear`).not.toEqual(clear);
        expect(row.reference, `${binding}:reference-black`).not.toEqual(
          opaqueClear,
        );
      }
    }
    for (const row of rows) {
      expect(row.max, `${row.binding}:${row.index}:pair`).toBeLessThanOrEqual(
        1 / 255,
      );
      expect(row.cpu, `${row.binding}:${row.index}:cpu`).toBeLessThanOrEqual(
        1 / 255,
      );
    }
  });
}

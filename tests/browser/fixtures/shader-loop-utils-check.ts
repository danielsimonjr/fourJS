import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

const BINDINGS = [
  "addons/sepia",
  "addons/bayerDither",
  "LoopNode",
  "RotateNode",
  "MaxMipLevelNode",
  "SampleNode",
  "DebugNode",
  "FunctionOverloadingNode",
  "matcapUV",
];

interface Row {
  binding: string;
  index: number;
  expected: number[];
  actual: number[];
  reference: number[];
}

declare global {
  interface Window {
    shaderLoopUtilsProbe(gpu: boolean): Promise<{
      rows: Row[];
      reports: {
        native: { nodeId: number; type: string; stage: string }[];
        reference: string[];
      };
    }>;
  }
}

/**
 * Runs on whichever Playwright project loads it: `webgpu` passes `true`, so the
 * page renders with the WebGPU backend and the `chromium` project exercises
 * WebGL2.
 */
export function registerShaderLoopUtilsTest(): void {
  test("r187 loop, debug, sampling, rotation, mip and matcap nodes match native", async ({
    page,
  }, testInfo) => {
    await loadProbe(
      page,
      "shader-loop-utils-page.mjs",
      "[data-shader-loop-utils=ready]",
    );
    const { rows, reports } = await page.evaluate(
      (gpu) => window.shaderLoopUtilsProbe(gpu),
      testInfo.project.name === "webgpu",
    );
    expect(rows).toHaveLength(BINDINGS.length * 4);
    expect(new Set(rows.map((row) => row.binding))).toEqual(new Set(BINDINGS));
    for (const binding of BINDINGS) {
      const group = rows.filter((row) => row.binding === binding);
      expect(group, binding).toHaveLength(4);
      // Every row must change across the viewport on both sides: a constant row
      // could agree while the operation is wrong.
      for (const side of ["actual", "reference"] as const) {
        const pixels = group.map((row) => row[side].join(","));
        expect(new Set(pixels).size, `${binding}:${side}`).toBeGreaterThan(1);
        for (const pixel of pixels)
          expect(pixel, `${binding}:${side}:clear`).not.toBe("0,0,0,0");
      }
    }
    for (const row of rows) {
      for (let lane = 0; lane < 4; lane += 1) {
        const label = `${row.binding}:${String(row.index)}:${String(lane)}`;
        // A unit derived from the CPU magnitude, as #1374 does; half-float
        // storage quantizes to that grid, so the CPU check is the loose one.
        const unit =
          2 **
          Math.max(
            -24,
            Math.floor(Math.log2(Math.abs(row.expected[lane] || 1))) - 11,
          );
        for (const side of ["actual", "reference"] as const)
          expect(
            Math.abs(row[side][lane] - row.expected[lane]),
            `${label}:${side}`,
          ).toBeLessThanOrEqual(unit * 8);
        // Both sides matched the CPU value, so the renderers must agree.
        expect(row.actual[lane], `${label}:pair`).toBe(row.reference[lane]);
      }
    }
    // r187's DebugNode callback and the native report both describe the node.
    expect(reports.reference).toHaveLength(1);
    expect(reports.native.length).toBeGreaterThanOrEqual(1);
    for (const report of reports.native)
      expect([report.type, report.stage]).toEqual(["vec4", "fragment"]);
  });
}

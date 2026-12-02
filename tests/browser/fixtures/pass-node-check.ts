import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

interface ColorRow {
  op: string;
  kind: "color";
  mismatches: number;
  span: number;
  offPalette: number;
  anchors: { near: number; far: number; clear: number };
}

interface DepthRow {
  op: string;
  kind: "depth";
  mismatches: number;
  span: number;
  unmatched: number;
}

type PassRow = ColorRow | DepthRow;

/** Compares r187 PassNode colour and depth passes with the native passes on WebGL2 and WebGPU. */
export function registerPassNodeTest(): void {
  test("pass nodes match r187", async ({ page }, testInfo) => {
    await loadProbe(
      page,
      "shader-pass-node-page.mjs",
      "[data-pass-node=ready]",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            passNodeProbe(g: boolean): Promise<PassRow[]>;
          }
        ).passNodeProbe(gpu),
      testInfo.project.name === "webgpu",
    );
    expect(rows.length).toBe(4);
    for (const name of ["PassNode", "depthPass", "pass", "passTexture"]) {
      expect(
        rows.some((row) => row.op === name),
        name,
      ).toBe(true);
    }
    for (const row of rows) {
      expect(row.mismatches, JSON.stringify(row)).toBe(0);
      expect(row.span, JSON.stringify(row)).toBeGreaterThan(0);
      if (row.kind === "color") {
        expect(row.offPalette, JSON.stringify(row)).toBe(0);
        expect(row.anchors.near, JSON.stringify(row)).toBeGreaterThan(0);
        expect(row.anchors.far, JSON.stringify(row)).toBeGreaterThan(0);
        expect(row.anchors.clear, JSON.stringify(row)).toBeGreaterThan(0);
      } else {
        expect(row.unmatched, JSON.stringify(row)).toBe(0);
      }
    }
  });
}

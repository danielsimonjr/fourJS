import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";
import {
  CLEAR_COLOR,
  reflectorExpectedRows,
} from "./shader-reflector-expected.mjs";

/** The r187 `ReflectorNode` rows this fixture compares, one texel each. */
export const REFLECTOR_KINDS = ["reflection", "ground"] as const;

interface ReflectorRow {
  readonly kind: string;
  /** Output texel the row samples, [column, image row from the top]. */
  readonly texel: readonly [number, number];
  /** fourJS fragments, RGBA. */
  readonly actual: number[];
  /** The same texel as r187 draws it. */
  readonly reference: number[];
  /** The independent CPU value at the texel. */
  readonly expected: number[];
}

/** Three binary16 units at `value` — the plan's per-channel bound. */
function halfFloatBound(value: number): number {
  if (value === 0) return 3 * 2 ** -24;
  return 3 * 2 ** (Math.floor(Math.log2(Math.abs(value))) - 10);
}

/**
 * Compares the r187 `ReflectorNode` rows on whichever Playwright project loads
 * the probe. The `webgpu` project passes `true` so the page uses WebGPU.
 */
export function registerShaderReflectorTest(): void {
  test("reflector node matches r187", async ({ page }, testInfo) => {
    await loadProbe(
      page,
      "shader-reflector-page.mjs",
      "[data-shader-reflector=ready]",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            shaderReflectorProbe(g: boolean): Promise<ReflectorRow[]>;
          }
        ).shaderReflectorProbe(gpu),
      testInfo.project.name === "webgpu",
    );
    // Both rows must exist and name distinct texels, so neither row can hide
    // behind the other or behind the clear color both engines start with.
    expect(rows.map((row) => row.kind).sort()).toEqual(
      [...REFLECTOR_KINDS].sort(),
    );
    const oracle = reflectorExpectedRows();
    for (const row of rows) {
      const label = `${row.kind} texel ${JSON.stringify(row.texel)}`;
      expect(row.texel, label).toEqual(
        oracle[row.kind as keyof typeof oracle].texel,
      );
      for (const channel of [0, 1, 2]) {
        expect(
          row.expected[channel],
          `${label} channel ${channel} clear collision`,
        ).not.toEqual(CLEAR_COLOR[channel]);
      }
      for (let channel = 0; channel < 4; channel += 1) {
        const bound = halfFloatBound(row.expected[channel]);
        const where = `${label} channel ${channel}`;
        expect(
          Math.abs(row.actual[channel] - row.expected[channel]),
          `${where} fourJS`,
        ).toBeLessThanOrEqual(bound);
        expect(
          Math.abs(row.reference[channel] - row.expected[channel]),
          `${where} r187`,
        ).toBeLessThanOrEqual(bound);
        expect(
          Math.abs(row.actual[channel] - row.reference[channel]),
          `${where} engines agree`,
        ).toBeLessThanOrEqual(bound);
      }
    }
  });
}

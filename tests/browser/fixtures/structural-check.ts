import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";

/**
 * Compares the r187 structural utility node classes with r187 on whichever
 * Playwright project loads the probe. The `webgpu` project passes `true` so
 * the page uses WebGPU; the storage element row only compares pixels there
 * and asserts the recorded WebGL2 refusal otherwise.
 */
export function registerStructuralTest(): void {
  test("structural utility node classes match r187 pixels", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "shader-structural-page.mjs",
      "[data-shader-structural='ready']",
    );
    const gpu = info.project.name === "webgpu";
    const { rows, storage } = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            shaderStructuralProbe(gpu: boolean): Promise<{
              rows: {
                name: string;
                max: number;
                cpu: number;
                actual: number[];
                reference: number[];
              }[];
              storage:
                | {
                    rejected: false;
                    max: number;
                    cpu: number;
                    actual: number[];
                    reference: number[];
                  }
                | {
                    rejected: true;
                    nativeRefused: boolean;
                    sentinelPrimed: boolean;
                    referenceMatchesWords: boolean;
                    actual: number[];
                    reference: number[];
                    message?: string;
                  };
            }>;
          }
        ).shaderStructuralProbe(gpu),
      gpu,
    );
    const names = [
      "ArrayElementNode",
      "ConvertNode",
      "FlipNode",
      "JoinNode",
      "MemberNode",
      "SetNode",
      "SplitNode",
    ];
    expect(rows.map((row) => row.name)).toEqual(names);
    for (const row of rows) {
      const nativeRgb = row.actual[0] + row.actual[1] + row.actual[2];
      const referenceRgb =
        row.reference[0] + row.reference[1] + row.reference[2];
      expect(nativeRgb, JSON.stringify(row)).toBeGreaterThan(0);
      expect(referenceRgb, JSON.stringify(row)).toBeGreaterThan(0);
      expect(row.max, JSON.stringify(row)).toBeLessThan(0.002);
      expect(row.cpu, JSON.stringify(row)).toBeLessThan(0.002);
    }
    if (storage.rejected) {
      if (gpu)
        throw new Error(
          "WebGPU must compare StorageArrayElementNode pixels: " +
            ("message" in storage ? storage.message : ""),
        );
      // §61: the WebGL2 backend refuses the storage graph and skips the draw.
      expect(storage.sentinelPrimed, JSON.stringify(storage)).toBe(true);
      expect(storage.nativeRefused, JSON.stringify(storage)).toBe(true);
      // r187's WebGL fallback interpolates the attribute, not element access.
      expect(storage.referenceMatchesWords, JSON.stringify(storage)).toBe(
        false,
      );
    } else {
      if (!gpu)
        throw new Error(
          "WebGL2 must refuse the StorageArrayElementNode graph (§61).",
        );
      expect(storage.max).toBeLessThan(0.002);
      expect(storage.cpu).toBeLessThan(0.002);
    }
  });
}
